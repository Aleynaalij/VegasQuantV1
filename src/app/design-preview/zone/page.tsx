import { notFound } from "next/navigation";
import { localBurgundyPreviewEnabled } from "@/lib/burgundy-preview-policy";
import ZoneDesignFixture from "@/components/zone2/zone-design-fixture";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

export default function DesignPreviewZone() {
  if (!localBurgundyPreviewEnabled() || process.env.VQ_DESIGN_FIXTURES !== "1") notFound();
  return <ZoneDesignFixture />;
}
