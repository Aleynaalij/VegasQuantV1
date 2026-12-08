import { designFixturesEnabled } from "@/lib/burgundy-preview-policy";
import { notFound } from "next/navigation";
import DesignLays from "@/components/lay-design-fixture";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

/** Design review only: Build a Lay with synthetic rows. Off unless VQ_DESIGN_FIXTURES=1. */
export default function DesignPreviewLays() {
  if (!designFixturesEnabled()) notFound();
  return <DesignLays />;
}
