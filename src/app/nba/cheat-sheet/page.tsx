import NbaCheatSheet from "@/components/nba-cheat-sheet";
import { Shell } from "@/components/ui";

export const metadata = { title: "Build My Cheat Sheet | Vegas Quant" };

export default function Page() {
  return (
    <Shell active="props" sport="nba">
      <NbaCheatSheet />
    </Shell>
  );
}
