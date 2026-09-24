import { VideoFeed } from "@/components/for-you/VideoFeed";
import { buildPlaylist } from "@/lib/playlist";
import { getProjects, getVideoStats } from "@/lib/feed";

interface FeedPageProps {
  leadSlug?: string;
}

export async function FeedPage({ leadSlug }: FeedPageProps) {
  // Stats feed the client-side Thompson sampling reorder for "bandit" A/B sessions.
  // The playlist itself is always built with the fixed order below; VideoFeed only
  // reorders after mount, once it knows which policy this session was assigned.
  const [projects, stats] = await Promise.all([getProjects(), getVideoStats()]);

  return (
    <>
      <h1 className="sr-only">Sunny&apos;s projects and demos</h1>
      <VideoFeed projects={projects} initialPlaylist={buildPlaylist(projects, leadSlug)} stats={stats} />
    </>
  );
}
