/** Deep-link to the existing builder filters, without selecting a leg. */
export function burgundyPropHref(
  player: string,
  gameId: string,
  market: "player_points" | "player_rebounds",
) {
  const params = new URLSearchParams({
    q: player,
    game: gameId,
    stat: market === "player_rebounds" ? "reb" : "pts",
  });
  return `/parlays?${params}`;
}

/** A Home hero must not call a cached or unknown score current. This is retrieval, not play time. */
export function recentBurgundyScore(
  retrievedAt: number | undefined,
  now: number,
): boolean {
  return (
    typeof retrievedAt === "number" &&
    Number.isFinite(retrievedAt) &&
    retrievedAt <= now &&
    now - retrievedAt <= 150_000
  );
}
