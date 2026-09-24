import { supabaseAdmin } from "@/lib/supabase";
import { getProjects } from "@/lib/feed";

// Route Handlers are not cached by default (this one is POST-only anyway), so every
// call hits the network. See node_modules/next/dist/docs/01-app/01-getting-started/15-route-handlers.md.

const EXITS = new Set(["next", "prev", "hidden"]);
const POLICIES = new Set(["fixed", "bandit"]);

function isFiniteNumber(v: unknown, min: number, max: number): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  if (typeof body !== "object" || body === null) {
    return new Response("Invalid body", { status: 400 });
  }
  const b = body as Record<string, unknown>;

  if (typeof b.sessionId !== "string" || b.sessionId.length < 8 || b.sessionId.length > 100) {
    return new Response("Invalid sessionId", { status: 400 });
  }
  if (typeof b.policy !== "string" || !POLICIES.has(b.policy)) {
    return new Response("Invalid policy", { status: 400 });
  }
  if (typeof b.projectId !== "string") {
    return new Response("Invalid projectId", { status: 400 });
  }
  const projects = await getProjects();
  if (!projects.some((p) => p.id === b.projectId)) {
    return new Response("Unknown projectId", { status: 400 });
  }
  if (!isFiniteNumber(b.position, 0, 100000) || !Number.isInteger(b.position)) {
    return new Response("Invalid position", { status: 400 });
  }
  if (typeof b.isHobby !== "boolean") {
    return new Response("Invalid isHobby", { status: 400 });
  }
  if (!isFiniteNumber(b.dwellMs, 0, 3_600_000)) {
    return new Response("Invalid dwellMs", { status: 400 });
  }
  if (!isFiniteNumber(b.watchS, 0, 3600)) {
    return new Response("Invalid watchS", { status: 400 });
  }
  if (b.durationS !== null && !isFiniteNumber(b.durationS, 0, 36000)) {
    return new Response("Invalid durationS", { status: 400 });
  }
  if (!isFiniteNumber(b.loops, 0, 1000) || !Number.isInteger(b.loops)) {
    return new Response("Invalid loops", { status: 400 });
  }
  if (typeof b.completed !== "boolean" || typeof b.skipped !== "boolean") {
    return new Response("Invalid completed/skipped", { status: 400 });
  }
  if (typeof b.unmuted !== "boolean" || typeof b.clickedLink !== "boolean") {
    return new Response("Invalid unmuted/clickedLink", { status: 400 });
  }
  if (typeof b.exit !== "string" || !EXITS.has(b.exit)) {
    return new Response("Invalid exit", { status: 400 });
  }

  const { error } = await supabaseAdmin.from("impressions").insert({
    session_id: b.sessionId,
    policy: b.policy,
    project_id: b.projectId,
    position: b.position,
    is_hobby: b.isHobby,
    dwell_ms: b.dwellMs,
    watch_s: b.watchS,
    duration_s: b.durationS,
    loops: b.loops,
    completed: b.completed,
    skipped: b.skipped,
    unmuted: b.unmuted,
    clicked_link: b.clickedLink,
    exit: b.exit,
  });

  if (error) {
    return new Response("Insert failed", { status: 500 });
  }
  return new Response(null, { status: 204 });
}
