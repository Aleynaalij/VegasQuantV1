import { notFound } from "next/navigation";
import DesignPlayerProp from "@/components/player-prop-design-fixture";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

/** Design review only: the player prop page with synthetic players. Off unless VQ_DESIGN_FIXTURES=1. */
export default function DesignPreviewPlayerProp() {
  if (process.env.VQ_DESIGN_FIXTURES !== "1") notFound();
  return <DesignPlayerProp />;
}
