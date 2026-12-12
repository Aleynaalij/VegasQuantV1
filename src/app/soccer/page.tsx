import { burgundyPresentationEnabled } from "@/lib/burgundy-preview-policy";
import { Shell } from "@/components/ui";
import SoccerDesk from "@/components/sport/soccer-desk";

export const metadata = {
  title: "Soccer | Vegas Quant",
  description:
    "Soccer fixtures and results across 15 competitions, with Premier League odds and research.",
};
export default function Page() {
  return (
    <Shell active="home" soccer>
      <SoccerDesk framed={burgundyPresentationEnabled()} />
    </Shell>
  );
}
