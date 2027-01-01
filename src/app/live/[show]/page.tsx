import { notFound } from "next/navigation";
import { vqLiveDirectoryEnabled } from "@/components/vq-live/flag";

export const dynamic = "force-dynamic";

/**
 * One Vegas Quant Live show (#669). Every slug is unknown until the reviewed read contract
 * (VQL-001) supplies shows, so this is a 404 with the flag on or off. Synchronous on purpose: an
 * awaited value before notFound() would stream a 200 status first.
 */
export default function LiveShowPage() {
  if (!vqLiveDirectoryEnabled(process.env)) notFound();
  notFound();
}
