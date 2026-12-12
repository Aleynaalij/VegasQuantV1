import { Shell } from "@/components/ui";
import BoxingDesk from "@/components/sport/boxing-desk";

export const metadata = {
  title: "Boxing | Vegas Quant",
  description:
    "Upcoming boxing with every sportsbook's moneyline, total rounds and goes-the-distance prices, plus live in-fight odds for members.",
};
export default function Page() {
  return (
    <Shell active="home" boxing>
      <BoxingDesk />
    </Shell>
  );
}
