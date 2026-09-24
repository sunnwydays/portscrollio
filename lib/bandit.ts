import { Project } from "@/lib/mock-data";

export interface VideoStat {
  impressions: number;
  completions: number;
}

/** projectId -> { impressions, completions }, as read from the video_stats view. */
export type VideoStats = Record<string, VideoStat>;

// Marsaglia-Tsang gamma sampler (shape >= 1). Beta(a, b) is drawn as X/(X+Y) for
// X ~ Gamma(a, 1), Y ~ Gamma(b, 1). No external dependency needed.
function sampleGamma(shape: number): number {
  if (shape < 1) {
    // Boost via Gamma(shape+1) and a uniform correction (Marsaglia-Tsang extension).
    const u = Math.random();
    return sampleGamma(shape + 1) * Math.pow(u, 1 / shape);
  }
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x: number;
    let v: number;
    do {
      x = gaussian();
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = Math.random();
    if (u < 1 - 0.0331 * x * x * x * x) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

function gaussian(): number {
  // Box-Muller
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Draws one sample from Beta(a, b). */
export function sampleBeta(a: number, b: number): number {
  const x = sampleGamma(a);
  const y = sampleGamma(b);
  return x / (x + y);
}

/**
 * Thompson-sampling reorder: each video is an arm with a Beta(1 + completions,
 * 1 + impressions - completions) posterior over its completion rate. A uniform
 * Beta(1,1) prior means an unseen video starts on equal footing (cold start).
 * One posterior sample per video, sorted, is this call's serving order. The
 * only fixed constraint kept from the old scheme is "no two hobby clips in a row" -
 * how often hobby clips actually appear is left for the data to decide.
 */
export function thompsonOrder(projects: Project[], stats: VideoStats): Project[] {
  const scored = projects.map((p) => {
    const s = stats[p.id];
    const completions = s?.completions ?? 0;
    const impressions = s?.impressions ?? 0;
    const misses = Math.max(0, impressions - completions);
    return { project: p, sample: sampleBeta(1 + completions, 1 + misses) };
  });
  scored.sort((a, b) => b.sample - a.sample);

  const ordered = scored.map((s) => s.project);
  const result: Project[] = [];
  const pending = [...ordered];
  while (pending.length > 0) {
    const prevWasHobby = result.length > 0 && result[result.length - 1].is_hobby;
    let pickIdx = 0;
    if (prevWasHobby) {
      const nextPrimary = pending.findIndex((p) => !p.is_hobby);
      if (nextPrimary !== -1) pickIdx = nextPrimary;
    }
    result.push(pending[pickIdx]);
    pending.splice(pickIdx, 1);
  }
  return result;
}
