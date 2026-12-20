import {
  isPublicationCard,
  watcherRows,
  zoneSleeperReleaseId,
  type PublicationPost,
} from "./zone-publication-card";
import {
  sleeperMarkets,
  slipFull,
  slipFamily,
  legClosed,
  layLineCurrent,
  type SlipLeg,
} from "./lay-slip";
import { nbaPhase } from "./nba-board";
import {
  nbaEditorialMarket,
  nbaEditorialOpen,
  type NbaEditorialPick,
} from "./nba-editorial";

type History = {
  game_id: string;
  athlete_id: string;
  player: string;
  tipoff: string;
  team: string;
  position?: string;
  points: number;
  rebounds: number;
  minutes: number;
};
export type Editorial = Pick<
  NbaEditorialPick,
  | "id"
  | "game_id"
  | "player"
  | "market"
  | "direction"
  | "line"
  | "odds"
  | "book"
  | "game"
  | "published_at"
  | "quote_observed_at"
  | "expires_at"
  | "supersedes_id"
> & { history?: History[] };
type Identity = { playerName: string; teamPosition?: string };
type Update = Identity & {
  variant: "pick_update";
  status: "MISSED" | "HIT_CLEARED" | "PUSH";
  score: string;
  final: boolean;
  market: string;
  note: string;
  progress?: {
    actual: number;
    line: number;
    unit: string;
    delta: number;
    under: boolean;
  };
};
type Single = Identity & {
  variant: "single_play";
  market: string;
  price?: string;
  observed?: string;
  matchup?: string;
  slipLeg?: SlipLeg;
  form?: number[];
  formNote?: string;
  competition?: string;
  projection?: string;
  winProbability?: string;
  modelEdge?: string;
};
export type TicketItem = {
  playerName: string;
  market: string;
  team?: string;
  slipLeg?: SlipLeg;
};
type Ticket = {
  variant: "ticket";
  releaseId?: string;
  items: TicketItem[];
  estimatedOdds?: string;
  recommendedUnit?: string;
  convergenceNote?: string;
};
export type DealerPostCardProps = Update | Single | Ticket;
export type DealerPost = PublicationPost & {
  user_id: string;
  author_name: string;
  kind: string;
};
export function dealerTime(s: string) {
  return (
    new Date(s).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: "America/New_York",
    }) + " ET"
  );
}
// Publication evidence stores PostgreSQL timestamps as well as ISO strings.
function historyTime(h: History) {
  return Date.parse(
    h.tipoff.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00"),
  );
}
function identity(p: Editorial) {
  const h = p.history?.[0],
    g = p.game;
  const team =
    g && h?.player === p.player
      ? h.team === g.home_team
        ? g.home_abbreviation
        : h.team === g.away_team
          ? g.away_abbreviation
          : null
      : null;
  return {
    playerName: p.player,
    teamPosition: team
      ? [team, h?.position].filter(Boolean).join(" · ")
      : undefined,
  };
}
function update(post: DealerPost, picks: Editorial[]): Update | null {
  const end =
    /^Final \(([^)]+)\): our (.+) (hit|missed|pushed), (.+)\. Official result after grading\.$/.exec(
      post.body,
    );
  const live = /^(.+) cleared \(([^)]+)\): (.+)\.$/.exec(post.body);
  if (!end && !live) return null;
  const score = end?.[1] ?? live![2],
    label = end?.[2] ?? live![1],
    detail = end?.[4] ?? live![3];
  const parts = /^(.+) ([OU]) (\d+(?:\.\d+)?) (PTS|REB|goals|pts)$/.exec(label);
  const status =
    end?.[3] === "missed"
      ? "MISSED"
      : end?.[3] === "pushed"
        ? "PUSH"
        : "HIT_CLEARED";
  const base: Update = {
    variant: "pick_update",
    status,
    final: !!end,
    score: score.replace(", ", " – "),
    playerName: label,
    market: "",
    note: detail,
  };
  if (!parts) return base;
  const [, name, side, num, unit] = parts,
    under = side === "U",
    line = Number(num);
  const count = /^(\d+) (PTS|REB|goals|pts), /.exec(detail);
  if (!count || count[2] !== unit) return base;
  const actual = Number(count[1]),
    delta = (actual - line) * (under ? -1 : 1);
  if ((delta === 0 ? "PUSH" : delta > 0 ? "HIT_CLEARED" : "MISSED") !== status)
    return null;
  const matched =
    post.sport === "nba"
      ? picks.filter((p) => {
          const g = p.game,
            elapsed = Date.parse(post.created_at) - Date.parse(g?.tipoff ?? "");
          return (
            g &&
            elapsed >= 0 &&
            elapsed < 86400000 &&
            score.startsWith(g.away_abbreviation + " ") &&
            score.includes(", " + g.home_abbreviation + " ") &&
            p.player.split(" ").at(-1) === name &&
            p.direction[0] === side &&
            Number(p.line) === line &&
            p.market ===
              (unit === "REB" ? "player_rebounds" : "player_points") &&
            Date.parse(p.published_at) < Date.parse(g.tipoff)
          );
        })
      : [];
  return {
    ...base,
    ...(matched.length === 1 ? identity(matched[0]) : { playerName: name }),
    market:
      (under ? "Under " : "Over ") +
      num +
      " " +
      (unit === "REB" ? "rebounds" : unit === "goals" ? "goals" : "points"),
    progress: { actual, line, unit: unit.toUpperCase(), delta, under },
  };
}
function single(post: DealerPost, picks: Editorial[], now: number): Single {
  const raw = post.legs[0] || post.body.split("\n")[0];
  const quote = /^(.+) \(([+-]\d+ at [^,]+), (?:observed )?(.+ ET)\)$/.exec(
    raw,
  );
  const label = quote?.[1] ?? raw;
  const pair = /^(.+) (Over|Under) (\d+(?:\.\d+)?) (.+)$/i.exec(label);
  const card: Single = {
    variant: "single_play",
    playerName: pair?.[1] ?? post.title.split(": ")[0],
    market: pair ? pair.slice(2).join(" ") : label,
    price: quote?.[2],
    observed: quote?.[3],
  };
  const exact = picks.filter(
    (p) =>
      post.sport === "nba" &&
      p.player + " " + nbaEditorialMarket(p) === post.title &&
      label === post.title &&
      p.published_at === post.created_at &&
      p.book === "FanDuel" &&
      quote?.[2] === (p.odds > 0 ? "+" : "") + p.odds + " at FanDuel",
  );
  if (exact.length !== 1) return card;
  const p = exact[0],
    g = p.game;
  if (!g || g.id !== p.game_id) return card;
  Object.assign(card, identity(p));
  const game =
    (g.away_abbreviation || g.away_team) +
    " @ " +
    (g.home_abbreviation || g.home_team);
  if ([1, 2, 3].includes(g.season_type ?? 0))
    card.competition = "NBA " + nbaPhase(g.season_type);
  card.matchup = game + (g.tipoff_tbd ? "" : " · " + dealerTime(g.tipoff));
  const stat = p.market === "player_points" ? "PTS" : "REB",
    k = stat === "PTS" ? "points" : "rebounds",
    over = p.direction === "Over";
  const rows =
    Array.isArray(p.history) &&
    p.history.every((h) => h && typeof h.tipoff === "string")
      ? p.history
          .slice()
          .sort((a, b) => historyTime(b) - historyTime(a))
          .slice(0, 10)
      : [];
  const athlete = rows[0]?.athlete_id;
  if (!athlete || rows[0].player !== p.player || !/^\d+$/.test(athlete))
    return card;
  if (
    rows.length === 10 &&
    new Set(rows.map((h) => h.game_id).filter(Boolean)).size === 10 &&
    rows.every(
      (h) =>
        h.athlete_id === athlete &&
        h.player === p.player &&
        h.minutes > 0 &&
        Number.isFinite(h[k]) &&
        historyTime(h) < Date.parse(p.published_at),
    )
  ) {
    card.form = rows.map((h) => Math.sign((h[k] - p.line) * (over ? 1 : -1)));
    card.formNote =
      "Last 10 · " +
      (rows.reduce((sum, h) => sum + h[k], 0) / 10).toFixed(1) +
      " " +
      stat +
      " per game · newest first";
  }
  if (
    nbaEditorialOpen(
      p,
      now,
      picks.some((x) => x.supersedes_id === p.id),
    )
  )
    card.slipLeg = {
      key: [p.game_id, p.market, athlete, p.line].join("|"),
      athleteId: athlete,
      game,
      player: p.player,
      stat,
      line: Number(p.line),
      over: over ? p.odds : null,
      under: over ? null : p.odds,
      side: over ? "over" : "under",
      tipoff: g.tipoff,
      observedAt: p.quote_observed_at,
      expiresAt: p.expires_at,
      addedAt: post.created_at,
    };
  return card;
}
export function dealerCard(
  post: DealerPost,
  publisher: string | undefined,
  picks: Editorial[] = [],
  now = Date.now(),
): DealerPostCardProps | null {
  if (!publisher || publisher !== post.user_id || post.kind !== "talk")
    return null;
  if (post.title === "Live pick update") return update(post, picks);
  if (
    !isPublicationCard(post) ||
    /watchlist|early watchers/i.test(post.title) ||
    watcherRows(post)
  )
    return null;
  const releaseId = zoneSleeperReleaseId(post);
  if (releaseId) return { variant: "ticket", releaseId, items: [] };
  if (post.legs.length > 1)
    return {
      variant: "ticket",
      items: post.legs.map((text) => {
        const part = /^(.+?) ((?:Over |Under )?\d+(?:\.\d+)?\+? .+)$/i.exec(
          text,
        );
        return { playerName: part?.[1] ?? text, market: part?.[2] ?? "" };
      }),
    };
  if (
    post.legs.length === 1 ||
    (post.body.startsWith(post.title + " (") &&
      post.body.includes("Qualitative editorial, not a validated model edge."))
  )
    return single(post, picks, now);
  return null;
}

// Only called after verifiedZoneSleeper has checked the release, ordered keys and exact text.
export function ticketItems(
  leaves: Record<string, unknown>[],
  expiry: string,
): TicketItem[] {
  return leaves.map((l) => {
    const playerName = String(l.name),
      market = String(l.market).replace(/^Full game · /, "");
    const item: TicketItem = {
      playerName,
      market,
      team: typeof l.team === "string" ? l.team : undefined,
    };
    const entry = Object.entries(sleeperMarkets).find(([, v]) =>
      market.endsWith("+ " + v[1]),
    );
    if (
      !entry ||
      !Number.isFinite(Date.parse(expiry)) ||
      typeof l.game_id !== "string" ||
      !/^[-a-f0-9]{36}$/.test(l.game_id) ||
      typeof l.kickoff !== "string" ||
      typeof l.matchup !== "string" ||
      !l.matchup ||
      !Number.isFinite(Date.parse(l.kickoff)) ||
      Date.parse(l.kickoff) < Date.parse(expiry)
    )
      return item;
    item.slipLeg = {
      key: [l.game_id, entry[0], l.parlay_group, playerName].join("|"),
      sport: "nfl",
      inclusive: true,
      athleteId: "",
      game: l.matchup,
      player: playerName,
      stat: entry[1][0],
      line: parseInt(market, 10),
      over: null,
      under: null,
      side: "over",
      tipoff: l.kickoff,
      expiresAt: expiry,
      addedAt: expiry,
    };
    return item;
  });
}
export const queued = (slip: SlipLeg[], leg?: SlipLeg) =>
  !!leg && slip.some((x) => x.key === leg.key && x.side === leg.side);
export function planAddition(
  current: SlipLeg[],
  items: TicketItem[],
  now: number,
) {
  // The drawer counts open legs; expired entries must not reserve a spot or a player.
  const legs = current.filter((l) => !legClosed(l, now));
  const initial = legs.length;
  let duplicate = 0,
    unavailable = 0,
    conflict = 0,
    full = 0;
  for (const { slipLeg: l } of items) {
    if (
      !l ||
      legClosed(l, now) ||
      (!l.inclusive && !layLineCurrent(l.observedAt, l.tipoff, now))
    )
      unavailable++;
    else if (queued(legs, l)) duplicate++;
    else if (legs.some((x) => slipFamily(x) === slipFamily(l))) conflict++;
    else if (slipFull(legs, !!l.inclusive)) full++;
    else legs.push({ ...l, addedAt: new Date(now).toISOString() });
  }
  return {
    legs,
    added: legs.length - initial,
    duplicate,
    unavailable,
    conflict,
    full,
  };
}
