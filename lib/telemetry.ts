// Client-side helpers for feed telemetry: session identity, A/B policy assignment,
// and beaconing impression events to /api/impression. No PII, sessionStorage only.

export type FeedPolicy = "fixed" | "bandit";

export interface ImpressionPayload {
  sessionId: string;
  policy: FeedPolicy;
  projectId: string;
  position: number;
  isHobby: boolean;
  dwellMs: number;
  watchS: number;
  durationS: number | null;
  loops: number;
  completed: boolean;
  skipped: boolean;
  unmuted: boolean;
  clickedLink: boolean;
  exit: "next" | "prev" | "hidden";
}

const SESSION_KEY = "psc_session_id";
const POLICY_KEY = "psc_policy";

let memSessionId: string | null = null;
let memPolicy: FeedPolicy | null = null;

export function getSessionId(): string {
  if (memSessionId) return memSessionId;
  try {
    const existing = sessionStorage.getItem(SESSION_KEY);
    if (existing) {
      memSessionId = existing;
      return existing;
    }
    const id = crypto.randomUUID();
    sessionStorage.setItem(SESSION_KEY, id);
    memSessionId = id;
    return id;
  } catch {
    if (!memSessionId) memSessionId = crypto.randomUUID();
    return memSessionId;
  }
}

export function getPolicy(): FeedPolicy {
  if (memPolicy) return memPolicy;
  try {
    const existing = sessionStorage.getItem(POLICY_KEY);
    if (existing === "fixed" || existing === "bandit") {
      memPolicy = existing;
      return existing;
    }
    const assigned: FeedPolicy = Math.random() < 0.5 ? "fixed" : "bandit";
    sessionStorage.setItem(POLICY_KEY, assigned);
    memPolicy = assigned;
    return assigned;
  } catch {
    if (!memPolicy) memPolicy = Math.random() < 0.5 ? "fixed" : "bandit";
    return memPolicy;
  }
}

export function sendImpression(payload: ImpressionPayload): void {
  try {
    const body = JSON.stringify(payload);
    const sent =
      "sendBeacon" in navigator &&
      navigator.sendBeacon("/api/impression", new Blob([body], { type: "application/json" }));
    if (!sent) {
      fetch("/api/impression", { method: "POST", body, keepalive: true, headers: { "Content-Type": "application/json" } }).catch(() => {});
    }
  } catch {
    // Telemetry is best-effort; never let a beacon failure affect the feed.
  }
}
