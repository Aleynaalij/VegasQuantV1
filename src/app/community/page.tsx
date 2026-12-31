import { burgundyPresentationEnabled } from "@/lib/burgundy-preview-policy";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import Zone2Experience from "@/components/zone2/zone2-experience";
import { consumerExperienceEnabled } from "@/lib/consumer-experience";
import CommunityFeed from "@/components/community-feed";
import { productionOwnerPreviewConfigured } from "@/lib/production-owner-server";
import { currentZoneLiveBroadcast, zoneLiveRuntimeEnabled } from "@/lib/zone-live-broadcast";
export const metadata = {
  title: "The Zone | Vegas Quant",
  description: "Member slips, game discussion and transparent results.",
};
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  if (Object.hasOwn(query, "build") || Object.hasOwn(query, "saved")) {
    const saved = typeof query.saved === "string" ? query.saved : "";
    redirect(
      saved
        ? `/parlays?saved=${encodeURIComponent(saved)}#my-parlay-${encodeURIComponent(saved)}`
        : "/parlays",
    );
  }
  const runtimeBroadcast = zoneLiveRuntimeEnabled(process.env);
  const broadcast = runtimeBroadcast ? null : currentZoneLiveBroadcast(process.env);
  return (
    <Suspense fallback={<p role="status">Loading Community…</p>}>
      {consumerExperienceEnabled(process.env) || burgundyPresentationEnabled() ? (
        <Zone2Experience basePath="/community" broadcast={broadcast} runtimeBroadcast={runtimeBroadcast} />
      ) : productionOwnerPreviewConfigured() ? (
        // Production: the new Zone for everyone, rendered by the server, so the classic feed never
        // flashes first (Mike, 2026-11-28). Unsetting HOME2_PRODUCTION restores the classic feed.
        <Zone2Experience basePath="/community" broadcast={broadcast} runtimeBroadcast={runtimeBroadcast} />
      ) : (
        <CommunityFeed />
      )}
    </Suspense>
  );
}
