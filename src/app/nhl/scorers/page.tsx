import { redirect } from "next/navigation";
import { Shell } from "@/components/ui";
import NhlScorers from "@/components/sport/nhl-scorers";
import { burgundyPresentationEnabled } from "@/lib/burgundy-preview-policy";

export const metadata = {
  title: "NHL goal scorers | Vegas Quant",
  description:
    "FanDuel anytime goal prices beside each skater's recorded season.",
  robots: { index: false, follow: false },
};
export default function Page() {
  // Where the NHL desk has tabs, its Goal scorers tab is the one entry (audit, Dec 12: this older
  // page errored intermittently). Without tabs the desk has no scorer board, so this page stays.
  if (burgundyPresentationEnabled()) redirect("/nhl?tab=scorers");
  return (
    <Shell active="props" sport="nhl">
      <NhlScorers />
    </Shell>
  );
}
