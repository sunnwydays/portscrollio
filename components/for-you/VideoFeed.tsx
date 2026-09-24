"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { Project } from "@/lib/mock-data";
import { VideoCard } from "./VideoCard";
import { buildPlaylist } from "@/lib/playlist";
import { thompsonOrder, type VideoStats } from "@/lib/bandit";
import { getSessionId, getPolicy, sendImpression, type FeedPolicy } from "@/lib/telemetry";

interface VideoFeedProps {
  projects: Project[];
  initialPlaylist: Project[];
  /** Per-video impression/completion counts for the Thompson sampling ranker. */
  stats: VideoStats;
}

interface ActiveImpression {
  project: Project;
  position: number;
  policy: FeedPolicy;
  sessionId: string;
  startedAt: number;
  watchS: number;
  lastT: number;
  durationS: number | null;
  loops: number;
  unmuted: boolean;
  clickedLink: boolean;
}

export function VideoFeed({ projects, initialPlaylist, stats }: VideoFeedProps) {
  const [playlist, setPlaylist] = useState(initialPlaylist);
  const [index, setIndex] = useState(0);
  const [muted, setMuted] = useState(true);
  const [desktopStackOpen, setDesktopStackOpen] = useState(false);
  const handleDesktopToggleStack = useCallback(() => setDesktopStackOpen((s) => !s), []);
  const indexRef = useRef(0);
  const lockRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const touchStartY = useRef(0);
  const wheelTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingDir = useRef(0);
  const syncedRef = useRef(false);
  const count = playlist.length;

  // Impression telemetry: session/policy assigned once per tab, active impression tracked in a
  // ref (no re-renders needed) and beaconed to /api/impression whenever it ends.
  const mutedRef = useRef(muted);
  const sessionIdRef = useRef("");
  const policyRef = useRef<FeedPolicy>("fixed");
  const impRef = useRef<ActiveImpression | null>(null);

  const handleToggleMute = useCallback(() => setMuted((m) => !m), []);

  useEffect(() => {
    mutedRef.current = muted;
    if (!muted && impRef.current) impRef.current.unmuted = true;
  }, [muted]);

  const flushImpression = useCallback((exit: "next" | "prev" | "hidden") => {
    const imp = impRef.current;
    impRef.current = null;
    if (!imp || !imp.sessionId) return;
    const dwellMs = Date.now() - imp.startedAt;
    const completed = imp.loops > 0 || (imp.durationS != null && imp.durationS > 0 && imp.watchS >= 0.9 * imp.durationS);
    const skipped = dwellMs < 3000;
    sendImpression({
      sessionId: imp.sessionId,
      policy: imp.policy,
      projectId: imp.project.id,
      position: imp.position,
      isHobby: imp.project.is_hobby,
      dwellMs,
      watchS: imp.watchS,
      durationS: imp.durationS,
      loops: imp.loops,
      completed,
      skipped,
      unmuted: imp.unmuted,
      clickedLink: imp.clickedLink,
      exit,
    });
  }, []);

  const startImpression = useCallback((position: number, project: Project | undefined) => {
    if (!project || !sessionIdRef.current) return;
    impRef.current = {
      project,
      position,
      policy: policyRef.current,
      sessionId: sessionIdRef.current,
      startedAt: Date.now(),
      watchS: 0,
      lastT: 0,
      durationS: null,
      loops: 0,
      unmuted: !mutedRef.current,
      clickedLink: false,
    };
  }, []);

  // Fed to the active card's onPlayback: accumulates watch time from consecutive
  // infoDelivery ticks and detects loop-backs (the embed runs with loop=1).
  const handlePlayback = useCallback((t: number, duration: number | null) => {
    const imp = impRef.current;
    if (!imp) return;
    if (duration != null && duration > 0) imp.durationS = duration;
    if (imp.lastT > 0 && t > imp.lastT && t - imp.lastT < 2) {
      imp.watchS += t - imp.lastT;
    }
    if (imp.durationS && imp.lastT > imp.durationS - 1.5 && t < 1.5) {
      imp.loops += 1;
    }
    imp.lastT = t;
  }, []);

  const go = useCallback(
    (next: number) => {
      if (lockRef.current) return;
      if (next >= count) {
        flushImpression("next");
        setPlaylist((prev) => {
          const newBatch = policyRef.current === "bandit" ? thompsonOrder(projects, stats) : buildPlaylist(projects);
          const lastVideo = prev[prev.length - 1];
          if (newBatch.length >= 2 && lastVideo && newBatch[0].id === lastVideo.id) {
            [newBatch[0], newBatch[1]] = [newBatch[1], newBatch[0]];
          }
          return [...prev, ...newBatch];
        });
        indexRef.current = count;
        setIndex(count);
        lockRef.current = true;
        setTimeout(() => { lockRef.current = false; }, 420);
        return;
      }
      const clamped = Math.max(0, Math.min(count - 1, next));
      if (clamped === indexRef.current) return;
      flushImpression(clamped > indexRef.current ? "next" : "prev");
      indexRef.current = clamped;
      setIndex(clamped);
      lockRef.current = true;
      setTimeout(() => { lockRef.current = false; }, 420);
    },
    [count, projects, stats, flushImpression]
  );

  // Assign session id + A/B policy once, client-side only (sessionStorage/crypto unavailable
  // during SSR). The server always renders the "fixed" buildPlaylist order (see FeedPage); a
  // "bandit" session reorders everything after the first slot right after mount, keeping the
  // leadSlug pin (used by /watch/[slug]) and hydration both intact.
  useEffect(() => {
    sessionIdRef.current = getSessionId();
    policyRef.current = getPolicy();
    if (policyRef.current === "bandit") {
      setPlaylist((prev) => {
        if (prev.length <= 1) return prev;
        const [head, ...rest] = prev;
        return [head, ...thompsonOrder(rest, stats)];
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Start a fresh impression whenever the active slot's video changes (covers swipes, the
  // initial mount, and the batch-append path, since playlist/index have already settled here).
  useEffect(() => {
    startImpression(index, playlist[index]);
  }, [index, playlist, startImpression]);

  // Flush the in-progress impression on tab switch / navigation away, and start a new one
  // covering the same video when the tab comes back into view.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        flushImpression("hidden");
      } else {
        startImpression(indexRef.current, playlist[indexRef.current]);
      }
    };
    const onPageHide = () => flushImpression("hidden");
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [playlist, flushImpression, startImpression]);

  // Marks the active impression as having driven an outbound click (GitHub/site/blog/YouTube links).
  const handleContainerClick = useCallback((e: React.MouseEvent) => {
    if (impRef.current && (e.target as HTMLElement).closest("a")) {
      impRef.current.clickedLink = true;
    }
  }, []);

  useEffect(() => {
    if (!syncedRef.current) {
      syncedRef.current = true;
      if (window.location.pathname === "/") return;
    }
    const current = playlist[index];
    if (!current) return;
    const target = `/watch/${current.slug ?? current.id}`;
    if (window.location.pathname !== target) {
      window.history.replaceState(null, "", target);
    }
  }, [index, playlist]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      pendingDir.current = e.deltaY > 0 ? 1 : -1;
      if (wheelTimer.current) clearTimeout(wheelTimer.current);
      wheelTimer.current = setTimeout(() => {
        go(indexRef.current + pendingDir.current);
        wheelTimer.current = null;
      }, 100);
    };
    const onTouchStart = (e: TouchEvent) => {
      touchStartY.current = e.touches[0].clientY;
    };
    const onTouchEnd = (e: TouchEvent) => {
      const dy = touchStartY.current - e.changedTouches[0].clientY;
      if (Math.abs(dy) < 40) return;
      go(indexRef.current + (dy > 0 ? 1 : -1));
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown" || e.key === "j") {
        e.preventDefault();
        go(indexRef.current + 1);
      } else if (e.key === "ArrowUp" || e.key === "k") {
        e.preventDefault();
        go(indexRef.current - 1);
      }
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("keydown", onKeyDown);

    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("keydown", onKeyDown);
      if (wheelTimer.current) clearTimeout(wheelTimer.current);
    };
  }, [go]);

  return (
    <div ref={containerRef} className="h-dvh overflow-hidden" onClick={handleContainerClick}>
      <div
        className="will-change-transform"
        style={{
          transform: `translateY(calc(${index} * -100dvh))`,
          transition: "transform 350ms cubic-bezier(0.4, 0, 0.2, 1)",
        }}
      >
        {playlist.map((project, i) => (
          <VideoCard
            key={i}
            project={project}
            muted={muted}
            onToggleMute={handleToggleMute}
            isFirst={i === 0}
            desktopStackOpen={desktopStackOpen}
            onDesktopToggleStack={handleDesktopToggleStack}
            onPlayback={i === index ? handlePlayback : undefined}
          />
        ))}
      </div>
    </div>
  );
}
