import { getDesk } from "@/lib/data";
import { notFound } from "next/navigation";
import { Shell } from "@/components/ui";
import GameThread from "@/components/game-thread";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const desk = await getDesk();
  // Published-leg discussions already use a game ID. Older archive links carry a pick ID.
  const direct = desk.games.find((game) => game.id === id);
  const pick = direct ? undefined : desk.picks.find((pick) => pick.id === id);
  const game =
    direct ?? (pick && desk.games.find((game) => game.id === pick.game_id));
  if (!game) notFound();
  return (
    <Shell active="game" sport="nfl">
      <h1>
        {game.away_team} @ {game.home_team}
      </h1>
      {pick && (
        <p>
          Original published pick: <strong>{pick.selection}</strong>
        </p>
      )}
      {game.slug && (
        <Link href={`/matchups/${game.slug}`}>Matchup analysis →</Link>
      )}
      <GameThread gameId={game.id} />
    </Shell>
  );
}
