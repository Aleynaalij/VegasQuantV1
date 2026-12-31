import { notFound } from "next/navigation";
import { Suspense } from "react";
import { localBurgundyPreviewEnabled } from "@/lib/burgundy-preview-policy";
import CommunityFeed from "@/components/community-feed";
import { currentZoneLiveBroadcast } from "@/lib/zone-live-broadcast";
import { ZONE_DAILY_FIXTURE } from "@/components/zone2/zone-daily-fixture-data";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

/**
 * Local side-by-side review only: the real Zone page (composer, feed, header) with fictional
 * daily cards, compared against the owner's mockup. Not reachable on any hosted deployment.
 */
export default async function DesignPreviewZoneLive({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  if (!localBurgundyPreviewEnabled() || process.env.VQ_DESIGN_FIXTURES !== "1") notFound();
  const query = await searchParams;
  // Synthetic exact ID; this route is blocked on hosted deployments. The smoke test intercepts the embed.
  const broadcast = query.broadcast === "fixture" ? currentZoneLiveBroadcast({
    VQ_ZONE_LIVE_ENABLED: "1", VQ_ZONE_YOUTUBE_VIDEO_ID: "VQTEST00001",
    VQ_ZONE_LIVE_START_AT: "2026-12-31T01:15:00Z", VQ_ZONE_LIVE_END_AT: "2026-12-31T03:15:00Z",
  }, Date.parse("2026-12-31T01:10:00Z")) : null;
  return (
    <Suspense fallback={null}>
      <CommunityFeed experience="zone2" basePath="/design-preview/zone-live" fixtureDaily={ZONE_DAILY_FIXTURE} broadcast={broadcast} />
    </Suspense>
  );
}
