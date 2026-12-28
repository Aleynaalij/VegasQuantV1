import { notFound } from "next/navigation";
import { Suspense } from "react";
import { localBurgundyPreviewEnabled } from "@/lib/burgundy-preview-policy";
import CommunityFeed from "@/components/community-feed";
import { ZONE_DAILY_FIXTURE } from "@/components/zone2/zone-daily-fixture-data";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

/**
 * Local side-by-side review only: the real Zone page (composer, feed, header) with fictional
 * daily cards, compared against the owner's mockup. Not reachable on any hosted deployment.
 */
export default function DesignPreviewZoneLive() {
  if (!localBurgundyPreviewEnabled() || process.env.VQ_DESIGN_FIXTURES !== "1") notFound();
  return (
    <Suspense fallback={null}>
      <CommunityFeed experience="zone2" basePath="/design-preview/zone-live" fixtureDaily={ZONE_DAILY_FIXTURE} />
    </Suspense>
  );
}
