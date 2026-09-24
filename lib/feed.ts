import { cache } from "react";
import { supabase, supabaseAdmin } from "@/lib/supabase";
import { Project } from "@/lib/mock-data";
import type { VideoStats } from "@/lib/bandit";

export const getProjects = cache(async (): Promise<Project[]> => {
  const { data } = await supabase.from("projects").select("*");
  return (data as Project[]) ?? [];
});

// Reads the impressions -> video_stats rollup for the Thompson sampling ranker.
// Uses supabaseAdmin since the impressions table has no public RLS policies.
// Only React's request-scoped cache() dedupes this; a failed/empty read just
// means every video falls back to the Beta(1,1) prior for that request.
export const getVideoStats = cache(async (): Promise<VideoStats> => {
  const { data, error } = await supabaseAdmin.from("video_stats").select("*");
  if (error || !data) return {};
  const stats: VideoStats = {};
  for (const row of data as { project_id: string; impressions: number; completions: number }[]) {
    stats[row.project_id] = { impressions: row.impressions, completions: row.completions };
  }
  return stats;
});
