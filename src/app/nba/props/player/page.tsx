import { Suspense } from "react";
import type { Metadata } from "next";
import NbaPlayerProp from "@/components/nba-player-prop";
import { Shell } from "@/components/ui";

export const metadata: Metadata = {
  title: "Player props · internal preview | Vegas Quant",
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <Shell active="props" sport="nba">
      <Suspense fallback={null}>
        <NbaPlayerProp />
      </Suspense>
    </Shell>
  );
}
