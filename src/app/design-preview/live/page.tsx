import { notFound } from "next/navigation";
import { Shell } from "@/components/ui";
import { localBurgundyPreviewEnabled } from "@/lib/burgundy-preview-policy";
import LiveDirectoryView from "@/components/vq-live/live-directory";
import LiveShowView from "@/components/vq-live/live-show";
import { fixtureDirectory } from "@/components/vq-live/fixtures";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

/**
 * Local review of Vegas Quant Live with fictional shows: ?scenario=guide|upnext|stale|unavailable|empty
 * and &show=<slug> for a show page. Not reachable on any hosted deployment.
 */
export default async function DesignPreviewLive({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!localBurgundyPreviewEnabled() || process.env.VQ_DESIGN_FIXTURES !== "1") notFound();
  const query = await searchParams;
  const scenario = typeof query.scenario === "string" ? query.scenario : "guide";
  const directory = fixtureDirectory(scenario);
  const guide = `/design-preview/live?scenario=${encodeURIComponent(scenario)}`;
  const slug = typeof query.show === "string" ? query.show : "";
  const show = slug ? directory.shows.find((s) => s.slug === slug) : undefined;
  if (slug && !show) notFound();
  return (
    <Shell active="live">
      {show ? (
        <LiveShowView show={show} checkedAt={directory.checkedAt} guideHref={guide} />
      ) : (
        <LiveDirectoryView directory={directory} showHref={`${guide}&show={slug}`} />
      )}
    </Shell>
  );
}
