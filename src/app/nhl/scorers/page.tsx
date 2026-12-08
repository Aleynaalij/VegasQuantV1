import { Shell } from "@/components/ui";
import NhlScorers from "@/components/sport/nhl-scorers";

export const metadata = {
  title: "NHL goal scorers | Vegas Quant",
  description:
    "FanDuel anytime goal prices beside each skater's recorded season.",
  robots: { index: false, follow: false },
};
export default function Page() {
  return (
    <Shell active="props" sport="nhl">
      <NhlScorers />
    </Shell>
  );
}
