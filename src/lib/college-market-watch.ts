import type { SportGame, SportMarket, SportPage } from "./sport-contract";

type Market = "h2h" | "spreads";
type Pair = {
  home: SportMarket;
  away: SportMarket;
  observedAt: string;
  current: boolean;
};
type Total = {
  over: SportMarket;
  under: SportMarket;
  observedAt: string;
  current: boolean;
};
type WatchGame = {
  game: SportGame;
  moneyline: Pair | null;
  spread: Pair | null;
  total: Total | null;
};

/** Never backfill an incomplete latest snapshot with an older side. */
function latestPair(
  rows: SportMarket[],
  market: Market,
  now: number,
): Pair | null {
  const marketRows = rows.filter((row) => row.market === market);
  if (!marketRows.length) return null;
  const observed = Math.max(
    ...marketRows.map((row) => Date.parse(row.observed_at)),
  );
  // The latest snapshot stands until tip-off (eligible games have not started); no age cutoff.
  if (!Number.isFinite(observed) || observed > now)
    return null;
  const currentRows = marketRows.filter(
    (row) => Date.parse(row.observed_at) === observed,
  );
  const home = currentRows.filter((row) => row.side === "home");
  const away = currentRows.filter((row) => row.side === "away");
  if (home.length !== 1 || away.length !== 1) return null;
  const pair = [home[0], away[0]];
  if (
    pair.some(
      (row) =>
        !Number.isInteger(row.odds) ||
        Math.abs(row.odds) < 100 ||
        !Number.isFinite(Date.parse(row.expires_at)),
    )
  )
    return null;
  if (
    market === "spreads" &&
    (!pair.every(
      (row) => typeof row.line === "number" && Number.isFinite(row.line),
    ) ||
      home[0].line! + away[0].line! !== 0)
  )
    return null;
  return {
    home: home[0],
    away: away[0],
    observedAt: new Date(observed).toISOString(),
    current: pair.every((row) => Date.parse(row.expires_at) > now),
  };
}

/** The latest Over and Under for the game total, quoted together at one line; never mixed snapshots. */
function latestTotal(rows: SportMarket[], now: number): Total | null {
  const marketRows = rows.filter((row) => row.market === "totals");
  if (!marketRows.length) return null;
  const observed = Math.max(
    ...marketRows.map((row) => Date.parse(row.observed_at)),
  );
  // The latest snapshot stands until tip-off (eligible games have not started); no age cutoff.
  if (!Number.isFinite(observed) || observed > now)
    return null;
  const current = marketRows.filter(
    (row) => Date.parse(row.observed_at) === observed,
  );
  const over = current.filter((row) => row.direction === "Over");
  const under = current.filter((row) => row.direction === "Under");
  if (over.length !== 1 || under.length !== 1) return null;
  const pair = [over[0], under[0]];
  if (
    pair.some(
      (row) =>
        !Number.isInteger(row.odds) ||
        Math.abs(row.odds) < 100 ||
        typeof row.line !== "number" ||
        !Number.isFinite(row.line) ||
        row.line <= 0 ||
        !Number.isFinite(Date.parse(row.expires_at)),
    ) ||
    over[0].line !== under[0].line
  )
    return null;
  return {
    over: over[0],
    under: under[0],
    observedAt: new Date(observed).toISOString(),
    current: pair.every((row) => Date.parse(row.expires_at) > now),
  };
}

type CollegePage = Pick<SportPage, "sport" | "access" | "games" | "markets">;

function eligibleGames(page: CollegePage, now: number) {
  if (page.sport !== "ncaab" || page.access !== true || !Number.isFinite(now))
    return [];
  // Count each stored fixture, not its individual quote rows.
  return [...new Map(page.games.filter((game) =>
    game.sport === "ncaab" &&
    !game.completed &&
    !game.start_time_tbd &&
    Date.parse(game.start_time) > now &&
    /^[a-z0-9][a-z0-9-]{0,119}$/.test(game.slug) &&
    !/FINAL|CANCEL|POSTPON|SUSPEND|IN_PROGRESS|HALFTIME|END_PERIOD|LIVE/i.test(game.status),
  ).map(game => [game.id, game])).values()];
}

export function collegeMarketWatch(
  page: CollegePage,
  now: number,
): WatchGame[] {
  if (page.sport !== "ncaab" || page.access !== true || !Number.isFinite(now))
    return [];
  const byGame = new Map<string, SportMarket[]>();
  for (const row of page.markets) {
    if (
      row.sport !== "ncaab" ||
      row.book !== "FanDuel" ||
      row.period !== "full_game" ||
      (row.market !== "h2h" &&
        row.market !== "spreads" &&
        row.market !== "totals")
    )
      continue;
    const group = byGame.get(row.game_id) ?? [];
    group.push(row);
    byGame.set(row.game_id, group);
  }
  return eligibleGames(page, now)
    .flatMap((game) => {
      const rows = byGame.get(game.id) ?? [];
      const moneyline = latestPair(rows, "h2h", now);
      const spread = latestPair(rows, "spreads", now);
      const total = latestTotal(rows, now);
      return moneyline || spread || total
        ? [{ game, moneyline, spread, total }]
        : [];
    })
    .sort(
      (a, b) =>
        Number(
          Boolean(
            b.moneyline?.current || b.spread?.current || b.total?.current,
          ),
        ) -
          Number(
            Boolean(
              a.moneyline?.current || a.spread?.current || a.total?.current,
            ),
          ) ||
        Date.parse(a.game.start_time) - Date.parse(b.game.start_time) ||
        a.game.slug.localeCompare(b.game.slug),
    );
}



/** Denominator is the eligible fixtures in the loaded schedule, not all NCAA games
 * or the number of individual sportsbook quote rows. */
export function collegeMarketCoverage(page: CollegePage, now: number) {
  if (page.sport !== "ncaab" || page.access !== true || !Number.isFinite(now)) return null;
  const games = collegeMarketWatch(page, now);
  const current = games.filter(g => g.moneyline?.current || g.spread?.current || g.total?.current);
  return {
    eligible: eligibleGames(page, now).length,
    current: current.length,
    olderOnly: games.length - current.length,
    moneyline: current.filter(g => g.moneyline?.current).length,
    spread: current.filter(g => g.spread?.current).length,
    total: current.filter(g => g.total?.current).length,
  };
}
