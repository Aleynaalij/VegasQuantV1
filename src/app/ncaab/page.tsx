import BurgundyDeskIndex from "@/components/burgundy-desk-index";
import { burgundyPresentationEnabled } from "@/lib/burgundy-preview-policy";
import SportDesk from "@/components/sport/sport-desk";
import { Shell } from "@/components/ui";
export const metadata = {
  title: "College basketball | Vegas Quant",
  description:
    "College basketball games, FanDuel lines and Vegas Quant research.",
};
export default function Page() {
  return (
    <Shell active="home" sport="ncaab">
      {burgundyPresentationEnabled() && <BurgundyDeskIndex desk="ncaab" />}
      <SportDesk sport="ncaab" />
    </Shell>
  );
}
