import { burgundyPreviewEnabled } from "@/lib/burgundy-preview-policy";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import Zone2Experience from "@/components/zone2/zone2-experience";
import { consumerExperienceEnabled } from "@/lib/consumer-experience";
import CommunityFeed from "@/components/community-feed";
import { BurgundyOwnerVariant } from "@/components/burgundy-owner-boundary";
import { burgundyOwnerConfigured } from "@/lib/burgundy-owner-policy";
import {
  productionOwnerEnvironment,
  productionOwnerPreviewConfigured,
} from "@/lib/production-owner-server";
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
  return (
    <Suspense fallback={<p role="status">Loading Community…</p>}>
      {consumerExperienceEnabled(process.env) || burgundyPreviewEnabled() ? (
        <Zone2Experience basePath="/community" />
      ) : productionOwnerPreviewConfigured() ? (
        // Production: the new Zone for everyone, rendered by the server, so the classic feed never
        // flashes first (Mike, 2026-11-28). Unsetting HOME2_PRODUCTION restores the classic feed.
        <Zone2Experience basePath="/community" />
      ) : burgundyOwnerConfigured(productionOwnerEnvironment()) ? (
        <BurgundyOwnerVariant
          ordinary={<CommunityFeed />}
          preview={<Zone2Experience basePath="/community" />}
        />
      ) : (
        <CommunityFeed />
      )}
    </Suspense>
  );
}
