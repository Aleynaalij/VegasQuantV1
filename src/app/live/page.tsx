import { notFound } from "next/navigation";
import { Shell } from "@/components/ui";
import LiveDirectoryView from "@/components/vq-live/live-directory";
import { vqLiveDirectoryEnabled } from "@/components/vq-live/flag";
import type { LiveDirectory } from "@/components/vq-live/view-model";

export const dynamic = "force-dynamic";
export const metadata = { title: "Vegas Quant Live | Vegas Quant", description: "Live sports shows from creators Vegas Quant works with." };

/**
 * Vegas Quant Live programming guide (#669). Off unless VQ_LIVE_DIRECTORY_ENABLED=1. The reviewed
 * read contract (VQL-001) is not wired yet, so an enabled page shows the honest empty guide.
 */
export default function LivePage() {
  if (!vqLiveDirectoryEnabled(process.env)) notFound();
  const directory: LiveDirectory = { checkedAt: Date.now(), shows: [] };
  return (
    <Shell active="live">
      <LiveDirectoryView directory={directory} />
    </Shell>
  );
}
