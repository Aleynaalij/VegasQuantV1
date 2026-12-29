/**
 * Home 3 (the production owner-preview Home): pure helpers for the arena layout. The component does
 * the reads; everything here is deterministic so it can be tested without a network.
 */
import { recentBurgundyScore } from "./burgundy-preview";
import type { LiveGame, LiveSport } from "./live-scores";
import { sameGame } from "./live-scores";
import { startLabel, statusLabel } from "./vq-tonight";
import { lean, type PropRow } from "./nba-props";
import type { Sport } from "./sports";
import type { TonightGame } from "./vq-tonight";

/** "Good morning/afternoon/evening/late night", Eastern time (the product day). */
export function greeting(now: number) {
  const h = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      hour: "numeric",
      hourCycle: "h23",
    }).format(new Date(now)),
  );
  if (h < 5) return "Late night";
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

/** The side a row leans to, with the numbers a card shows for that side. */
export function leanSide(r: PropRow) {
  const over = (lean(r) || "over") === "over";
  return {
    over,
    price: over ? r.trend.over : r.trend.under,
    best: over ? r.bestOver : r.bestUnder,
    projection: r.estimate?.projection ?? null,
    /** How far the projection sits from the line on the side shown, in points/rebounds (never negative). */
    gap: r.projGap == null ? null : Math.abs(r.projGap),
    hits: r.l10 ? (over ? r.l10.hits : r.l10.n - r.l10.hits) : null,
    n: r.l10?.n ?? 0,
  };
}

/**
 * Styling weight for a projection gap, relative to the line: 3 at a quarter of the line or more,
 * 2 at an eighth, 1 for any gap. Display only: a bigger gap is not a likelier hit.
 */
export function heat(gap: number | null, line: number) {
  if (gap == null || gap <= 0 || line <= 0) return 0;
  if (gap / line >= 0.25) return 3;
  if (gap / line >= 0.125) return 2;
  return 1;
}

/**
 * Tonight's biggest gaps between our projection and the line, for the rail: fresh lines only, games
 * not yet started, one card per player (the bigger of their markets), biggest first, in the stat's
 * own units. Stale rows and rows without a projection never lead.
 */
export function topGaps(rows: PropRow[], now: number, limit = 8) {
  const best = new Map<string, { r: PropRow; gap: number }>();
  for (const r of rows) {
    if (r.stale || Date.parse(r.game.tipoff) <= now) continue;
    const gap = leanSide(r).gap;
    if (gap == null || gap <= 0) continue;
    const id = r.player.athlete_id;
    const prev = best.get(id);
    if (!prev || gap > prev.gap) best.set(id, { r, gap });
  }
  return [...best.values()]
    .sort(
      (a, b) =>
        b.gap - a.gap || a.r.trend.player.localeCompare(b.r.trend.player),
    )
    .slice(0, limit)
    .map((x) => x.r);
}

/** Longest active streaks (3+ in a row), one per player, for the "On fire" rail. */
export function hotStreaks(rows: PropRow[], now: number, limit = 6) {
  const best = new Map<string, PropRow>();
  for (const r of rows) {
    if (Date.parse(r.game.tipoff) <= now || Math.abs(r.streak) < 3) continue;
    const prev = best.get(r.player.athlete_id);
    if (!prev || Math.abs(r.streak) > Math.abs(prev.streak))
      best.set(r.player.athlete_id, r);
  }
  return [...best.values()]
    .sort(
      (a, b) =>
        Math.abs(b.streak) - Math.abs(a.streak) ||
        a.trend.player.localeCompare(b.trend.player),
    )
    .slice(0, limit);
}

export type BoardRow = TonightGame & {
  live: LiveGame | null;
  /** "off": the schedule reports it postponed, cancelled or suspended. */
  phase: "live" | "upcoming" | "final" | "off";
  scoreSource?: "live" | "schedule";
  scoreObservedAt?: number;
};

const nameKey = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
/** "Golden Knights" (our NHL/college short name) is the end of "Vegas Golden Knights" (ESPN's). */
const sameTeam = (full: string, ours: string) => {
  const a = nameKey(full),
    b = nameKey(ours);
  return !!b && (a === b || a.endsWith(b) || b.endsWith(a));
};

/** The same provider event can still carry contradictory directional team metadata.
 * Prefer exact full-name or abbreviation identity; a short-name alias is allowed if
 * there is no known contradictory side. Missing labels alone never invent a conflict.
 */
function directionMatches(g: TonightGame, l: LiveGame, side: "away" | "home") {
  const other = side === "away" ? "home" : "away";
  const full = side === "away" ? g.awayName : g.homeName;
  const otherFull = other === "away" ? g.awayName : g.homeName;
  const abbr = side === "away" ? g.awayAbbr : g.homeAbbr;
  const otherAbbr = other === "away" ? g.awayAbbr : g.homeAbbr;
  const name = nameKey(l[side].name || ""), code = nameKey(l[side].abbreviation || "");
  const ownName = nameKey(full || g[side] || ""), oppositeName = nameKey(otherFull || g[other] || "");
  const ownCode = nameKey(abbr || ""), oppositeCode = nameKey(otherAbbr || "");
  if ((name && oppositeName && name === oppositeName && name !== ownName) ||
      (code && oppositeCode && code === oppositeCode && code !== ownCode)) return false;
  if (name && ownName && name === ownName) return true;
  if (code && ownCode && code === ownCode) return true;
  // When both full labels are available from ESPN, do not guess by shared nicknames.
  if (full && name && ownName) return false;
  if (name && ownName) return sameTeam(l[side].name, g[side]);
  return !(code && ownCode && code !== ownCode);
}

/**
 * A live game for one of ours, always within six hours of our start: the same provider id, else
 * the exact team pair, else team names where one is the end of the other.
 */
export function liveMatch(g: TonightGame, live: LiveGame[]) {
  const near = live.filter(
    (l) => Math.abs(Date.parse(l.start) - Date.parse(g.start)) <= 6 * 3600000,
  );
  if (g.providerIdInvalid) return null;
  if (g.providerId) return near.find(l => l.id === g.providerId && directionMatches(g,l,"away") && directionMatches(g,l,"home")) ?? null;
  return (
    near.find((l) => l.id === g.id) ||
    near.find((l) => sameGame(l, g)) ||
    near.find(
      (l) => sameTeam(l.away.name, g.away) && sameTeam(l.home.name, g.home),
    ) ||
    null
  );
}

/** Tonight's games with any matching live score, live first, then upcoming by start, then finals. */
export function board(
  games: TonightGame[],
  live: Partial<Record<LiveSport, LiveGame[]>>,
  clock?: { now: number; retrievedAt: Partial<Record<LiveSport, number>> },
): BoardRow[] {
  const rank = { live: 0, upcoming: 1, final: 2, off: 3 } as const;
  return games
    .map((g) => {
      const matched = liveMatch(g, live[g.sport as LiveSport] || []);
      const observedAt = clock?.retrievedAt[g.sport as LiveSport];
      const fresh = !clock || recentBurgundyScore(observedAt, clock.now);
      // A stale scoreboard must not override an authoritative final or scheduled status.
      const match = fresh ? matched : null;
      const label = statusLabel(g.status);
      const phase: BoardRow["phase"] =
        label === "Postponed" || label === "Cancelled" || label === "Suspended" || label === "Delayed" ? "off"
        : label === "Final" || match?.state === "post" ? "final"
        : match?.state === "in" || label === "In progress" ? "live"
        : "upcoming";
      const usable = !!match && ((phase === "live" && match.state === "in") || (phase === "final" && match.state === "post"));
      const snapshot = g.scheduleScore;
      const stored = !g.providerIdInvalid && !!snapshot && (!clock || snapshot.observedAt <= clock.now) && snapshot.observedAt >= Date.parse(g.start) &&
        ((phase === "live" && label === "In progress") || (phase === "final" && label === "Final"));
      return { ...g, live: usable ? match : null, phase,
        ...(usable && { scoreSource: "live" as const, scoreObservedAt: observedAt }),
        ...(!usable && stored && { scoreSource: "schedule" as const, scoreObservedAt: snapshot!.observedAt }),
      };
    })
    .sort(
      (a, b) =>
        rank[a.phase] - rank[b.phase] ||
        Date.parse(a.start) - Date.parse(b.start) ||
        a.away.localeCompare(b.away),
    );
}

/** Stored scores are explicitly last-reported, never a synthetic live feed. */
export function boardScore(g: BoardRow, side: "away" | "home") {
  if (g.phase !== "live" && g.phase !== "final") return null;
  const value = g.live?.[side].score ?? (g.scoreSource === "schedule" ? g.scheduleScore?.[side] : null);
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}
export function boardStatus(g: BoardRow, now: number) {
  if (g.phase === "off") return statusLabel(g.status) || "Unavailable";
  if (g.phase === "final") return g.live?.detail || "Final";
  if (g.phase === "live") {
    if (g.live?.detail) return g.live.detail;
    if (g.scoreSource === "schedule" && g.scoreObservedAt != null)
      return `${/HALFTIME/i.test(g.status || "") ? "Halftime" : "In progress"} · Last reported ${new Date(g.scoreObservedAt).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })} ET`;
    return "Score update pending";
  }
  return !g.tbd && (Date.parse(g.start) <= now || (g.status !== "STATUS_SCHEDULED" && !(g.sport === "nfl" && g.status === null))) ? "Status update pending" : startLabel(g);
}
/**
 * The period for a live row's LIVE pill, read only from what the feed reports: ESPN's short
 * detail ("Q3 4:12", "12:34 - 2nd Half", "2nd Period", "Halftime") or a halftime status.
 * Null when the feed gives no period, so the pill then reads just LIVE (nothing is guessed).
 */
export function livePeriod(g: BoardRow): string | null {
  if (g.phase !== "live") return null;
  const d = (g.live?.detail || "").trim();
  if (/halftime/i.test(d) || (!d && /HALFTIME/i.test(g.status || ""))) return "HT";
  if (/intermission/i.test(d)) return "INT";
  if (/\b(\d?)OT\b/i.test(d)) return d.match(/\b(\d?OT)\b/i)![1].toUpperCase();
  let m = d.match(/\bQ([1-4])\b/i);
  if (m) return `Q${m[1]}`;
  m = d.match(/\b([1-4])(?:st|nd|rd|th)\s*(half|quarter|qtr|period|per)?\b/i);
  if (m) {
    const unit = (m[2] || "").toLowerCase();
    if (unit === "half") return `${m[1]}H`;
    if (unit === "quarter" || unit === "qtr") return `Q${m[1]}`;
    if (unit === "period" || unit === "per") return `P${m[1]}`;
    if (g.sport === "nhl") return `P${m[1]}`;
    if (g.sport === "ncaab") return `${m[1]}H`;
    return `Q${m[1]}`;
  }
  return null;
}

export function boardPregame(g: BoardRow, now: number) {
  return g.phase === "upcoming" && !g.providerIdInvalid && !g.tbd && Date.parse(g.start) > now &&
    (g.status === "STATUS_SCHEDULED" || (g.sport === "nfl" && g.status === null));
}


/** Compact Eastern source timestamp: a retained observation is not a new offer. */
export function boardPriceLastSeen(observed: number, now: number) {
  const day = new Intl.DateTimeFormat("en-US", {timeZone:"America/New_York",month:"numeric",day:"numeric",year:"numeric"});
  const clock = new Intl.DateTimeFormat("en-US", {timeZone:"America/New_York",hour:"numeric",minute:"2-digit"});
  const date = new Intl.DateTimeFormat("en-US", {timeZone:"America/New_York",month:"numeric",day:"numeric"});
  return `FD · Last seen ${day.format(observed)===day.format(now) ? "" : date.format(observed)+" "}${clock.format(observed)} ET`;
}
export function boardPriceCurrent(g: BoardRow, price: { observed: number; expiresAt: number }, now: number) {
  return boardPregame(g, now) && Number.isFinite(price.observed) && Number.isFinite(price.expiresAt) &&
    price.observed <= now && price.expiresAt > now && price.expiresAt > price.observed;
}

/** Dated pregame observations only: these are not projections, current odds, or Add candidates. */
export function playerLineSnapshots(rows: PropRow[], now: number, limit = 8) {
  const recent = rows.flatMap((row) => {
    const observed = Date.parse(row.trend.observedAt ?? "");
    const tipoff = Date.parse(row.game.tipoff);
    if (
      !row.trend.player ||
      !row.player.athlete_id ||
      !Number.isFinite(row.trend.line) ||
      row.trend.line < 0 ||
      !Number.isFinite(observed) ||
      observed > now ||
      now - observed > 24 * 3600000 ||
      !Number.isFinite(tipoff) ||
      tipoff <= now
    )
      return [];
    return [{ row, observed }];
  });
  recent.sort(
    (a, b) => b.observed - a.observed || a.row.key.localeCompare(b.row.key),
  );
  const players = new Set<string>();
  return recent
    .filter(({ row }) => {
      const id = String(row.player.athlete_id);
      if (players.has(id)) return false;
      players.add(id);
      return true;
    })
    .slice(0, limit);
}

/** Pick the next truthful Home hero without removing the slot between data refreshes. */
export function selectHeadliner(
  props: PropRow[],
  games: BoardRow[],
  now: number,
  scoreTimes?: Partial<Record<Sport, number>>,
) {
  for (const row of topGaps(props, now, props.length)) {
    const story = headline(row);
    if (story) return { kind: "prop", row, story } as const;
  }
  const snapshot = playerLineSnapshots(props, now, 1)[0];
  if (snapshot) return { kind: "snapshot", ...snapshot } as const;
  // College matchups stay on the board and sport desk, never in the lead slot.
  const heroGames = games.filter((game) => game.sport !== "ncaab");
  if (scoreTimes) {
    const hasScores = (game: BoardRow, state: "in" | "post") =>
      game.live?.state === state &&
      Number.isFinite(game.live.away.score) &&
      Number.isFinite(game.live.home.score);
    const scored =
      heroGames.find(
        (game) =>
          game.phase === "live" &&
          recentBurgundyScore(scoreTimes[game.sport], now) &&
          hasScores(game, "in"),
      ) ??
      (!heroGames.some((game) => game.phase === "upcoming" || game.phase === "live")
        ? [...heroGames]
            .sort((a, b) => Date.parse(b.start) - Date.parse(a.start))
            .find((game) => game.phase === "final" && hasScores(game, "post"))
        : undefined);
    if (scored) return { kind: "score", matchup: scored } as const;
  }
  const matchup =
    heroGames.find((game) => game.phase === "live") ??
    heroGames.find(
      (game) =>
        game.phase === "upcoming" && (game.tbd || Date.parse(game.start) > now),
    );
  return matchup
    ? ({ kind: "game", matchup } as const)
    : ({ kind: "research" } as const);
}

/**
 * The board's collapsed view: the first `min` games, widened so every live game always shows (they
 * sort first). Expanded, everything.
 */
export function boardPreview<T extends { phase: BoardRow["phase"] }>(
  rows: T[],
  expanded: boolean,
  min = 5,
) {
  if (expanded) return rows;
  const live = rows.filter((r) => r.phase === "live").length;
  return rows.slice(0, Math.max(min, live));
}

/** Counts for the greeting line and sport chips. */
export function tally(rows: BoardRow[]) {
  const bySport: Partial<Record<Sport, number>> = {};
  for (const r of rows) bySport[r.sport] = (bySport[r.sport] || 0) + 1;
  return {
    games: rows.length,
    live: rows.filter((r) => r.phase === "live").length,
    bySport,
  };
}

/** Score-strip chips: live games across sports first, then the next few starts. */
export function tickerItems(rows: BoardRow[], limit = 14) {
  const live = rows.filter((r) => r.phase === "live");
  const next = rows.filter((r) => r.phase === "upcoming");
  return [...live, ...next].slice(0, limit);
}

export const odds = (p: number | null | undefined) =>
  p == null ? "—" : p > 0 ? `+${p}` : `${p}`;

/**
 * The top projection gap as a sentence: how often the player cleared the line, and where our
 * projection sits against it. Null when the numbers to tell it are missing.
 */
export function headline(r: PropRow) {
  const s = leanSide(r);
  if (s.projection == null || s.gap == null) return null;
  const stat = r.trend.market === "player_points" ? "points" : "rebounds";
  const form =
    s.hits != null && s.n
      ? `${r.trend.player} has gone ${s.over ? "over" : "under"} ${r.trend.line} ${stat} in ${s.hits} of his last ${s.n}.`
      : `${r.trend.player} faces a ${r.trend.line}-${stat} line tonight.`;
  return {
    form,
    case: `We project ${s.projection} ${stat}, ${s.gap} ${s.over ? "over" : "under"} the line.`,
    gap: s.gap,
  };
}
