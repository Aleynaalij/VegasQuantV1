import "../../../simulator.css";
import "../../../nba-replay.css";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Shell } from "@/components/ui";
import NbaReplayScreen from "@/components/game-sim/nba-replay-screen";
import { BACK } from "@/lib/replay-links";

export const metadata: Metadata = {
  title: "NBA game replay",
  robots: { index: false, follow: false },
};

export default async function NbaReplayPage({
  params,
  searchParams,
}: {
  params: Promise<{ gameId: string }>;
  searchParams: Promise<{ play?: string; from?: string; start?: string }>;
}) {
  const { gameId } = await params;
  if (!/^\d{6,12}$/.test(gameId)) notFound();
  const { play, from, start } = await searchParams;
  return (
    <Shell active="nba">
      <NbaReplayScreen
        gameId={gameId}
        start={start && start.length <= 40 && !Number.isNaN(Date.parse(start)) ? start : null}
        play={play && /^\d{1,4}$/.test(play) ? Number(play) - 1 : null}
        back={from && BACK.test(from) ? from : null}
      />
    </Shell>
  );
}
