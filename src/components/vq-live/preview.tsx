"use client";
import { useState } from "react";
import LiveDirectoryView from "./live-directory";
import LiveShowView from "./live-show";
import { fixtureServer, type Scenario } from "./fixtures";

/** Local design preview only: the guide or a show page fed by the synthetic fixture server. */
export default function LivePreview({ scenario, slug }: { scenario: Scenario; slug: string }) {
  const [server] = useState(() => fixtureServer(scenario));
  const guide = `/design-preview/live?scenario=${scenario}`;
  return slug
    ? <LiveShowView load={server.load} slug={slug} guideHref={guide} leaseSource={server.leaseSource} refreshMs={server.refreshMs} />
    : <LiveDirectoryView load={server.load} showHref={`${guide}&show={slug}`} refreshMs={server.refreshMs} />;
}
