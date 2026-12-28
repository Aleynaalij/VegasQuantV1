import { designFixturesEnabled } from "@/lib/burgundy-preview-policy";
import { localBurgundyPreviewEnabled } from "@/lib/burgundy-preview-policy";
import { notFound } from "next/navigation";
import DesignHome from "@/components/home3/design-fixture";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

/**
 * Design review only: Home rendered with synthetic fixtures, so the layout can be judged full.
 * Off everywhere unless the server sets VQ_DESIGN_FIXTURES=1 (never set in production).
 */
export default async function DesignPreviewHome({ searchParams }: { searchParams: Promise<{ clip?: string | string[] }> }) {
  if (!designFixturesEnabled()) notFound();
  return <DesignHome burgundyPreview={localBurgundyPreviewEnabled()} initialClip={(await searchParams).clip === "synthetic"} />;
}

