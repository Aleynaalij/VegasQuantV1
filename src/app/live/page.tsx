import { notFound } from "next/navigation";
import { Shell } from "@/components/ui";
import { vqLiveDirectoryEnabled } from "@/components/vq-live/flag";
import LiveGuide from "@/components/vq-live/live-guide";

export const dynamic = "force-dynamic";
export const metadata = { title: "Vegas Quant Live | Vegas Quant", description: "Live sports shows from creators Vegas Quant works with." };

/**
 * Vegas Quant Live programming guide (#669). Off unless VQ_LIVE_DIRECTORY_ENABLED=1. No public
 * directory source exists yet (Codex's reviewed adapter is separate), so an enabled page reads the
 * directory as unavailable and says so; it never shows invented shows and offers no player.
 */
export default function LivePage() {
  if (!vqLiveDirectoryEnabled(process.env)) notFound();
  return (
    <Shell active="live">
      <LiveGuide />
    </Shell>
  );
}
