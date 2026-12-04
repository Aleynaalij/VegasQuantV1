import "../../simulator.css";
import type { Metadata } from "next";
import { Shell } from "@/components/ui";
import HistoricalReplay from "@/components/game-sim/historical-replay";

export const metadata: Metadata = {
  title: "Game replay · internal preview",
  robots: { index: false, follow: false },
};

export default async function ReplayPage({
  params,
  searchParams,
}: {
  params: Promise<{ gameId: string }>;
  searchParams: Promise<{
    play?: string;
    from?: string;
    away?: string;
    home?: string;
    start?: string;
  }>;
}) {
  const { gameId } = await params;
  const { play, from, away, home, start } = await searchParams;
  const team = (t?: string) => (t && /^[A-Za-z0-9 .'-]{2,40}$/.test(t) ? t : null);
  const game =
    team(away) && team(home) && start && !Number.isNaN(Date.parse(start)) && start.length <= 40
      ? { away: away!, home: home!, start }
      : null;
  return (
    <Shell active="simulator">
      <HistoricalReplay
        gameId={gameId}
        game={game}
        play={play && /^\d{1,4}$/.test(play) ? Number(play) - 1 : null}
        back={from && /^\/matchups\/[a-z0-9-]{1,80}$/.test(from) ? from : null}
      />
    </Shell>
  );
}
