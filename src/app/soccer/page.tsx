import BurgundyDeskIndex from "@/components/burgundy-desk-index";
import { burgundyPreviewEnabled } from "@/lib/burgundy-preview-policy";
import { Shell } from "@/components/ui";
import SoccerDesk from "@/components/sport/soccer-desk";

export const metadata = {
  title: "Premier League | Vegas Quant",
  description:
    "Premier League fixtures with FanDuel's match result and goals line.",
};
export default function Page() {
  return (
    <Shell active="home">
      {burgundyPreviewEnabled() && <BurgundyDeskIndex desk="soccer" />}
      <SoccerDesk />
    </Shell>
  );
}
