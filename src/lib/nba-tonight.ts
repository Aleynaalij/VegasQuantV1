/** Tonight's NBA slate for the research tab and the Prop Finder: season lines, injuries, FanDuel prop trends, every book's quotes. Browser-side reads only. */
import { defenseHistory, type DefenseGame, type DefenseHistory, type PointSample } from "./check-points";
import { possessions } from "./nba-court";
import { confirmedPace, type PlayedBox } from "./nba-desk-view";
import { supabase } from "@/lib/supabase";
import { lineMoves, type LineMove } from "./nba-line-moves";
import { lateScratches, type LateScratch } from "./nba-late-news";
import { nbaWhen } from "@/lib/nba-home";
import {
  lineHistory,
  onOffSplit,
  teamPace,
  type OnOffRow,
  type ShotRow,
  type TeamBoxRow,
} from "./nba-court";
import {
  allBookQuotes,
  EXTRA_MARKETS,
  latestInjuries,
  propQuotes,
  propTrends,
  seasonLines,
  type BookMarket,
  type BookQuote,
  type BoxRow,
  type DefenseRow,
  type Injury,
  type PlayerLine,
  type PropTrend,
} from "@/lib/nba-research-tab";

export type SlateGame = {
  status?: string | null;
  id: string;
  away_team: string;
  home_team: string;
  away_abbreviation: string | null;
  home_abbreviation: string | null;
  tipoff_tbd: boolean;
  tipoff: string;
  season: number | null;
};
type Observation = {
  game_id: string;
  kind: string;
  recorded_at: string;
  observed_at: string | null;
  payload: Record<string, unknown>;
};
export type Slate = {
  check?: { history: DefenseHistory; samples: Map<string, PointSample[]> };
  pace?: ReturnType<typeof teamPace>;
  games: SlateGame[];
  lines: PlayerLine[];
  injuries: Map<string, Injury[]>;
  trends: Map<string, PropTrend[]>;
  propsAt: string | null;
  /** Defense vs position this season; empty until loaded or for visitors. */
  defense: DefenseRow[];
  /** Every book's latest points/rebounds quotes per game, for line shopping; members only. */
  quotes: Map<string, BookQuote[]>;
  /** Every book's latest assists, threes and PRA quotes per game, for the player page; members only. */
  extraQuotes: Map<string, BookQuote<BookMarket>[]>;
  /** Every stored prop snapshot per game, every book, for line history; members only. */
  propRows?: Map<
    string,
    {
      recorded_at: string;
      observed_at: string | null;
      payload: PropSnapshotPayload;
    }[]
  >;
  /** FanDuel line movement per game: `${market}|${player}` → open, now and each change. Members only. */
  moves: Map<string, Map<string, LineMove>>;
  /** Per game: rotation players FanDuel pulled while the injury report still lists them available. */
  scratches: Map<string, LateScratch[]>;
};
const HOUR = 3600000;
const etDay = (iso: string) =>
  nbaWhen(iso, { year: "numeric", month: "2-digit", day: "2-digit" });

/** Every row of a query, 1,000 at a time (the API's page size). */
async function all<T>(
  page: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: unknown }>,
) {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const r = await page(from, from + 999);
    if (r.error) throw r.error;
    rows.push(...(r.data || []));
    if ((r.data || []).length < 1000) return rows;
  }
}

export function nextUpcomingGame<
  T extends { tipoff: string; tipoff_tbd?: boolean | null },
>(ordered: readonly T[], asOf: number): T | undefined {
  return ordered.find((g) => !g.tipoff_tbd && Date.parse(g.tipoff) > asOf);
}

/** Tonight's NBA slate with season lines, injuries, FanDuel prop trends and every book's quotes. */
export async function loadSlate(
  /** Whether the reader is a member. A pending answer lets the public reads start before it settles. */
  member: boolean | PromiseLike<boolean>,
  /** An nba_games id to load that game's Eastern day instead of tonight's (per-game links). */
  forGame?: string,
  client = supabase,
  withPace = false,
  upcomingOnlyAsOf?: number,
  /**
   * Home only: skip other books' snapshots that are already too old to quote (allBookQuotes keeps an
   * hour), keeping FanDuel's full history for line moves, trends and late scratches. propRows then
   * holds only those rows, so line-history callers must leave this off.
   */
  latestBooksOnly = false,
  checkPoints = false,
): Promise<Slate> {
  const now = upcomingOnlyAsOf ?? Date.now();
  const membership = Promise.resolve(member);
  // Settled below on every path that uses it; this only keeps an early return from leaving it unhandled.
  membership.catch(() => undefined);
  // Preserve the existing stage bridge and non-checker projection exactly.
  const scheduleColumns = checkPoints
    ? "id,away_team,home_team,away_abbreviation,home_abbreviation,tipoff,tipoff_tbd,season,status"
    : "id,away_team,home_team,away_abbreviation,home_abbreviation,tipoff,tipoff_tbd,season";
  const upcoming = await client
    .from("nba_games")
    .select(
      scheduleColumns,
    )
    .eq("season_type", 2)
    .gte("tipoff", new Date(now - 4 * HOUR).toISOString())
    .lte("tipoff", new Date(now + 36 * HOUR).toISOString())
    .order("tipoff").overrideTypes<SlateGame[], { merge: false }>();
  if (upcoming.error) throw upcoming.error;
  // Tonight's slate: every game on the Eastern date of the next game that has not finished. A
  // per-game link to a later day loads that game's day instead.
  let pool = upcoming.data || [];
  if (forGame && !pool.some((g) => g.id === forGame)) {
    const one = await client
      .from("nba_games")
      .select("tipoff")
      .eq("id", forGame)
      .maybeSingle();
    if (!one.error && one.data) {
      const day = await client
        .from("nba_games")
        .select(
          scheduleColumns,
        )
        .eq("season_type", 2)
        .gte(
          "tipoff",
          new Date(Date.parse(one.data.tipoff) - 24 * HOUR).toISOString(),
        )
        .lte(
          "tipoff",
          new Date(Date.parse(one.data.tipoff) + 24 * HOUR).toISOString(),
        )
        .order("tipoff").overrideTypes<SlateGame[], { merge: false }>();
      if (day.error) throw day.error;
      pool = day.data || [];
    }
  }
  // The cheat sheet only displays unstarted games. Pick its next eligible
  // East Coast date before grouping, without changing any existing slate caller.
  const anchor =
    upcomingOnlyAsOf === undefined
      ? pool.find((g) => g.id === forGame) || pool[0]
      : nextUpcomingGame(pool, upcomingOnlyAsOf);
  const games = anchor
    ? pool.filter((g) => etDay(g.tipoff) === etDay(anchor.tipoff))
    : [];
  const first = games[0];
  // Pace needs the member answer up front; every other public read starts without waiting on it.
  const paceMember = withPace ? await membership : false;
  if (!games.length)
    return {
      games,
      lines: [],
      injuries: new Map(),
      trends: new Map(),
      propsAt: null,
      defense: [],
      quotes: new Map(),
      extraQuotes: new Map(),
      propRows: new Map(),
      moves: new Map(),
      scratches: new Map(),
    };
  const teams = [...new Set(games.flatMap((g) => [g.away_team, g.home_team]))];
  // This season's finished games only, so "season" numbers reset at the season boundary.
  const checking = checkPoints && paceMember && first.season != null;
  type Played = Omit<PlayedBox, "nba_game_results"> & {
    nba_game_results?: { recorded_at:string; away_score:number; home_score:number; nba_team_box:(TeamBoxRow & { recorded_at:string })[] } | null;
    id: string;
    tipoff: string;
    away_team: string;
    home_team: string;
    away_abbreviation: string | null;
    home_abbreviation: string | null;
  };
  // Independent after the slate is known. Keep pagination sequential within each read.
  const [season, finals, onTeams] = await Promise.all([
    all<Played>((from, to) => {
      const q = client
        .from("nba_games")
        .select(
          checking
            ? "id,tipoff,away_team,home_team,away_abbreviation,home_abbreviation,nba_game_results(recorded_at,away_score,home_score,nba_team_box(game_id,side,periods,fga,fta,oreb,tov,recorded_at))"
            : paceMember && first.season != null
            ? "id,tipoff,away_team,home_team,away_abbreviation,home_abbreviation,nba_game_results(nba_team_box(game_id,side,periods,fga,fta,oreb,tov))"
            : "id,tipoff,away_team,home_team,away_abbreviation,home_abbreviation",
        )
        .eq("season_type", 2)
        .lt("tipoff", new Date(now).toISOString());
      return (first.season == null ? q : q.eq("season", first.season))
        .order("id")
        .range(from, to)
        .overrideTypes<Played[], { merge: false }>();
    }),
    // Confirmed results only, as recorded form counts them. Minor ESPN revisions keep a game FINAL
    // (20261118010000); a game still in CONFLICT has a larger dispute and does not count.
    all<{ game_id: string }>((from, to) =>
      client
        .from("nba_result_progress")
        .select("game_id")
        .eq("status", "FINAL")
        .order("game_id")
        .range(from, to),
    ),
    all<{ athlete_id: string | number }>((from, to) =>
      client
        .from("nba_player_results")
        .select("athlete_id")
        .in("team", teams)
        .eq("played", true)
        .order("game_id")
        .order("athlete_id")
        .range(from, to),
    ),
  ]);
  const confirmed = new Set(finals.map((p) => p.game_id));
  const played = new Map(
    season.filter((g) => confirmed.has(g.id)).map((g) => [g.id, g]),
  );
  type Row = Omit<BoxRow, "tipoff"> & { game_id: string };
  const columns =
    "game_id,athlete_id,player,team,played,minutes,points,rebounds,assists,threes,position";
  // Everyone who has played for tonight's teams, then each of those players' full history (traded
  // players keep the games they played elsewhere); a player's team is the one in his latest game.
  const athletes = [...new Set(onTeams.map((r) => String(r.athlete_id)))];
  const box: Row[] = [];
  const attempts = new Map<string, number>();
  for (let i = 0; i < athletes.length; i += 150) {
    const ids = athletes.slice(i, i + 150);
    const [shots, results] = await Promise.all([
      all<{
        game_id: string;
        athlete_id: string;
        attempts: number;
      }>((from, to) =>
        client
          .from("nba_player_three_attempts")
          .select("game_id,athlete_id,attempts")
          .in("athlete_id", ids)
          .order("game_id")
          .order("athlete_id")
          .range(from, to),
      ),
      all<Row>((from, to) =>
        client
          .from("nba_player_results")
          .select(columns)
          .in("athlete_id", ids)
          .eq("played", true)
          .order("game_id")
          .order("athlete_id")
          .range(from, to),
      ),
    ]);
    for (const a of shots)
      attempts.set(`${a.game_id}:${a.athlete_id}`, a.attempts);
    box.push(...results);
  }
  // Usage per player game, and defense vs position, for members only (props are members-only too).
  const isMember = await membership;
  const usage = new Map<string, number>();
  let defense: DefenseRow[] = [];
  if (isMember) {
    type Usage = {
      game_id: string;
      athlete_id: string;
      usage: number | string;
    };
    const [u, d] = await Promise.all([
      all<Usage>((from, to) =>
        client
          .rpc("nba_player_usage", { p_athletes: athletes })
          .order("game_id")
          .order("athlete_id")
          .range(from, to),
      ).catch(() => [] as Usage[]),
      first.season == null
        ? Promise.resolve({ data: [], error: null })
        : client.rpc("nba_defense_vs_position", { p_season: first.season }),
    ]);
    // Both are extras for the prop card: a failure leaves the card without them, not the tab broken.
    for (const r of u)
      usage.set(`${r.game_id}:${r.athlete_id}`, Number(r.usage));
    defense = ((d.error ? [] : d.data || []) as DefenseRow[]).map((r) => ({
      ...r,
      points: Number(r.points),
      rebounds: Number(r.rebounds),
    }));
  }
  let check: Slate["check"];
  if (checking) {
    const history: DefenseGame[] = [];
    const samples = new Map<string, PointSample[]>();
    for (const g of played.values()) {
      const r = g.nba_game_results;
      const pair = r?.nba_team_box;
      if (!r || pair?.length !== 2 || pair[0].side === pair[1].side ||
          pair[0].periods !== pair[1].periods || !pair.every(b =>
            b.game_id === g.id && [b.fga,b.fta,b.oreb,b.tov,b.periods].every(Number.isFinite))) continue;
      const at = Math.max(...[r.recorded_at, ...pair.map(b => b.recorded_at)].map(t=>Date.parse(t)));
      if (!(at <= now)) continue;
      history.push({ id:g.id, tipoff:g.tipoff, away:g.away_team, home:g.home_team,
        awayPoints:r.away_score, homePoints:r.home_score, available:new Date(at).toISOString(),
        possessions:(possessions(pair[0])+possessions(pair[1]))/2 });
    }
    for (const b of box) {
      const g = played.get(b.game_id);
      const available = g?.nba_game_results?.recorded_at;
      if (!b.played || !g || !available || !(Date.parse(available)<=now) ||
          (b.team!==g.home_team && b.team!==g.away_team)) continue;
      const id = String(b.athlete_id);
      const list = samples.get(id) ?? [];
      list.push({at:g.tipoff, available, pts:b.points, min:b.minutes,
        opponentTeam:b.team===g.home_team ? g.away_team : g.home_team});
      samples.set(id,list);
    }
    check = { samples, history:defenseHistory(history,games.map(g=>g.tipoff)) };
  }
  const lines = seasonLines(
    box
      .filter((r) => played.has(r.game_id))
      .map((r) => {
        const g = played.get(r.game_id)!;
        const home = r.team === g.home_team;
        return {
          ...r,
          athlete_id: String(r.athlete_id),
          three_attempts:
            attempts.get(`${r.game_id}:${String(r.athlete_id)}`) ?? null,
          tipoff: g.tipoff,
          home,
          opponent: home ? g.away_team : g.home_team,
          opponent_abbr: home ? g.away_abbreviation : g.home_abbreviation,
          usage: usage.get(`${r.game_id}:${String(r.athlete_id)}`) ?? null,
        };
      }),
  ).filter((l) => teams.includes(l.team));
  const injuries = new Map<string, Injury[]>();
  const trends = new Map<string, PropTrend[]>();
  let propsAt: string | null = null;
  const quotes = new Map<string, BookQuote[]>();
  const extraQuotes = new Map<string, BookQuote<BookMarket>[]>();
  const propRows: NonNullable<Slate["propRows"]> = new Map();
  const moves = new Map<string, Map<string, LineMove>>();
  const scratches = new Map<string, LateScratch[]>();
  if (isMember) {
    // Injury reports and every book's props, each read in full (paged), so no book crowds out another.
    const observations = (kind: "injury" | "prop") =>
      all<Observation>((from, to) => {
        const q = client
          .from("nba_observations")
          .select("game_id,kind,recorded_at,observed_at,payload")
          .in(
            "game_id",
            games.map((g) => g.id),
          )
          .eq("kind", kind);
        return (
          latestBooksOnly && kind === "prop"
            ? q.or(
                `payload->>book.eq.FanDuel,observed_at.gte.${new Date(Date.now() - 65 * 60000).toISOString()}`,
              )
            : q
        )
          .order("recorded_at", { ascending: false })
          .order("id")
          .range(from, to);
      });
    const [injuryRows, propRowsForSlate] = await Promise.all([
      observations("injury"),
      observations("prop"),
    ]);
    const rows = [...injuryRows, ...propRowsForSlate];
    for (const injury of latestInjuries(
      rows.filter((r) => r.kind === "injury"),
    ))
      injuries.set(injury.team, [...(injuries.get(injury.team) || []), injury]);
    for (const g of games) {
      const props = rows.filter(
        (r) =>
          r.kind === "prop" &&
          r.game_id === g.id &&
          r.payload?.book === "FanDuel",
      );
      if (props[0] && (!propsAt || props[0].recorded_at > propsAt))
        propsAt = props[0].recorded_at;
      const gameLines = lines.filter(
        (l) => l.team === g.away_team || l.team === g.home_team,
      );
      quotes.set(
        g.id,
        allBookQuotes(
          rows.filter((r) => r.kind === "prop" && r.game_id === g.id) as {
            recorded_at: string;
            observed_at: string | null;
            payload: Parameters<typeof propQuotes>[0][number]["payload"];
          }[],
          Date.now(),
        ),
      );
      propRows.set(
        g.id,
        rows.filter((r) => r.kind === "prop" && r.game_id === g.id) as never,
      );
      extraQuotes.set(
        g.id,
        allBookQuotes<BookMarket>(
          rows.filter((r) => r.kind === "prop" && r.game_id === g.id) as {
            recorded_at: string;
            observed_at: string | null;
            payload: Parameters<typeof propQuotes>[0][number]["payload"];
          }[],
          Date.now(),
          60 * 60000,
          EXTRA_MARKETS,
        ),
      );
      moves.set(g.id, lineMoves(props as Parameters<typeof lineMoves>[0]));
      scratches.set(
        g.id,
        lateScratches(
          props as Parameters<typeof lateScratches>[0],
          gameLines,
          [
            ...(injuries.get(g.away_team) || []),
            ...(injuries.get(g.home_team) || []),
          ],
          Date.now(),
        ),
      );
      trends.set(
        g.id,
        propTrends(
          propQuotes(
            props as {
              recorded_at: string;
              payload: Parameters<typeof propQuotes>[0][number]["payload"];
            }[],
          ),
          gameLines,
        ),
      );
    }
  }
  return {
    games,
    check,
    pace: paceMember ? confirmedPace(played) : undefined,
    lines,
    injuries,
    trends,
    propsAt,
    defense,
    quotes,
    extraQuotes,
    propRows,
    moves,
    scratches,
  };
}

/** NBA research tab: tonight's slate, injuries, double-double rates and prop trends. Never picks. */

/**
 * One player's recorded first quarters (nba_player_periods, period 1), for the player page's 1Q
 * tab. Read like the box score; empty until the nightly job has recorded his games.
 */
export async function loadFirstQuarters(athlete: string, client = supabase) {
  const r = await client
    .from("nba_player_periods")
    .select("game_id,period,points,rebounds,assists")
    .eq("athlete_id", athlete)
    .eq("period", 1)
    .limit(200);
  if (r.error) throw r.error;
  return (r.data || []) as {
    game_id: string;
    period: number;
    points: number;
    rebounds: number;
    assists: number;
  }[];
}

/**
 * His shot chart, on/off rows with each game's final and length, and every team's recorded box for
 * pace this season. Members only (RLS on the tables is the same as the box score).
 */
type PropSnapshotPayload = Parameters<typeof lineHistory>[0][number]["payload"];

export async function loadCourt(
  athlete: string,
  season: number | null,
  client = supabase,
) {
  // Shots and on/off are kept to the selected game's season, like pace below.
  const shots = await all<ShotRow>((from, to) => {
    let q = client
      .from("nba_shots")
      .select(
        "game_id,x,y,made,three,nba_player_results!inner(nba_game_results!inner(nba_games!inner(season)))",
      )
      .eq("athlete_id", athlete);
    if (season != null)
      q = q.eq("nba_player_results.nba_game_results.nba_games.season", season);
    return q
      .order("game_id")
      .order("seq")
      .range(from, to) as unknown as PromiseLike<{
      data: ShotRow[] | null;
      error: unknown;
    }>;
  });
  let onoffQuery = client
    .from("nba_player_onoff")
    .select(
      "game_id,seconds,team_pts,opp_pts,nba_player_results!inner(side,nba_game_results!inner(away_score,home_score,nba_games!inner(season)))",
    )
    .eq("athlete_id", athlete);
  if (season != null)
    onoffQuery = onoffQuery.eq(
      "nba_player_results.nba_game_results.nba_games.season",
      season,
    );
  const onoff = await onoffQuery.limit(200);
  if (onoff.error) throw onoff.error;
  type BoxWithGame = TeamBoxRow & {
    nba_game_results: {
      nba_games: { away_team: string; home_team: string; season: number };
    };
  };
  const boxes = await all<BoxWithGame>((from, to) => {
    let q = client
      .from("nba_team_box")
      .select(
        "game_id,side,periods,fga,fta,oreb,tov,nba_game_results!inner(nba_games!inner(away_team,home_team,season))",
      );
    if (season != null) q = q.eq("nba_game_results.nba_games.season", season);
    return q
      .order("game_id")
      .order("side")
      .range(from, to) as unknown as PromiseLike<{
      data: BoxWithGame[] | null;
      error: unknown;
    }>;
  });
  const periods = new Map(boxes.map((b) => [b.game_id, b.periods]));
  const finals = new Map<
    string,
    { team: number; opp: number; periods: number }
  >();
  const rows: OnOffRow[] = [];
  for (const r of (onoff.data || []) as unknown as (OnOffRow & {
    nba_player_results: {
      side: "away" | "home";
      nba_game_results: { away_score: number; home_score: number };
    };
  })[]) {
    const p = periods.get(r.game_id);
    const res = r.nba_player_results?.nba_game_results;
    if (!p || !res) continue;
    const away = r.nba_player_results.side === "away";
    finals.set(r.game_id, {
      team: away ? res.away_score : res.home_score,
      opp: away ? res.home_score : res.away_score,
      periods: p,
    });
    rows.push({
      game_id: r.game_id,
      seconds: r.seconds,
      team_pts: r.team_pts,
      opp_pts: r.opp_pts,
    });
  }
  const games = new Map(
    boxes.map((b) => [b.game_id, b.nba_game_results.nba_games]),
  );
  return {
    shots,
    onoff: onOffSplit(rows, finals),
    pace: teamPace(boxes, games),
  };
}
export type Court = Awaited<ReturnType<typeof loadCourt>>;
