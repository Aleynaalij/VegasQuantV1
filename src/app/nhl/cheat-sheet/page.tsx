import NbaCheatSheet from "@/components/nba-cheat-sheet";
import { Shell } from "@/components/ui";

export const metadata = { title: "Build My NHL Cheat Sheet | Vegas Quant" };

export default function Page() {
  return (
    <Shell active="props" sport="nhl">
      <NbaCheatSheet sport="nhl" />
    </Shell>
  );
}
