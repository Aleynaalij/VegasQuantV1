import { Shell } from "@/components/ui";
import BoxingDesk from "@/components/sport/boxing-desk";

export const metadata = {
  title: "Boxing | Vegas Quant",
  description:
    "Upcoming boxing and fighter profiles, with available pre-fight and live sportsbook prices for members.",
};
export default function Page() {
  return (
    <Shell active="home" boxing>
      <BoxingDesk />
    </Shell>
  );
}
