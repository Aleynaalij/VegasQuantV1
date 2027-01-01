import { notFound } from "next/navigation";
import { Shell } from "@/components/ui";
import { localBurgundyPreviewEnabled } from "@/lib/burgundy-preview-policy";
import LivePreview from "@/components/vq-live/preview";
import { SCENARIOS, type Scenario } from "@/components/vq-live/fixtures";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

/**
 * Local review of Vegas Quant Live with fictional shows on a synthetic server:
 * ?scenario=guide|upnext|stale|unavailable|empty|error|malformed|expire|late|stop|lapse and
 * &show=<slug> for a show page. Not reachable on any hosted deployment.
 */
export default async function DesignPreviewLive({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!localBurgundyPreviewEnabled() || process.env.VQ_DESIGN_FIXTURES !== "1") notFound();
  const query = await searchParams;
  const scenario = (SCENARIOS as readonly string[]).includes(String(query.scenario)) ? (query.scenario as Scenario) : "guide";
  const slug = typeof query.show === "string" && /^[a-z0-9-]{1,80}$/.test(query.show) ? query.show : "";
  return (
    <Shell active="live">
      <LivePreview key={`${scenario}/${slug}`} scenario={scenario} slug={slug} />
    </Shell>
  );
}
