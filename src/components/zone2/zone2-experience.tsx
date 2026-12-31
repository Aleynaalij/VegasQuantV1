"use client";
import CommunityFeed from "@/components/community-feed";
import type { ZoneLiveBroadcast } from "@/lib/zone-live-broadcast";
/** Caller provides an isolated route; all social authorization stays in the existing feed. */
export default function Zone2Experience({
  basePath = "/community",
  broadcast,
  runtimeBroadcast = false,
}: {
  basePath?: string;
  broadcast?: ZoneLiveBroadcast | null;
  runtimeBroadcast?: boolean;
}) {
  return <CommunityFeed experience="zone2" basePath={basePath} broadcast={broadcast} runtimeBroadcast={runtimeBroadcast} />;
}
