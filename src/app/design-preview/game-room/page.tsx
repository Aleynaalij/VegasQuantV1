import { notFound } from "next/navigation";
import { localBurgundyPreviewEnabled } from "@/lib/burgundy-preview-policy";
import GameRoomDesignFixture from "@/components/game-hub/game-room-design-fixture";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

export default function DesignPreviewGameRoom() {
  if (!localBurgundyPreviewEnabled() || process.env.VQ_DESIGN_FIXTURES !== "1") notFound();
  return <GameRoomDesignFixture />;
}
