/**
 * Boxing from PropLine (Mike, Dec 12: "add live lines to boxing too"). ESPN has no boxing feed, so
 * the fights themselves come from PropLine's boxing events: each event is one bout, its two
 * fighters are PropLine's away and home names, and its id is the bout id everywhere we store it
 * (boxing_bouts, fight_quotes, live_quotes). An event is skipped, never guessed, when its id,
 * names or start time are unusable, or when two events name the same two fighters.
 */
import type { Bout, FightCard, Fighter } from "../../../src/lib/ufc-card.ts";
import type { EspnLive } from "../live-sync/propline-live.ts";

export const BOXING_KEY = "boxing";
/** Fight moneyline, total rounds and goes the distance: the markets the US books post on boxing. */
export const BOXING_MARKETS = ["h2h", "total_rounds", "fight_distance"];
/** Pregame prices are stored up to this far ahead (fight_quotes accepts 30 days). */
export const AHEAD = 30 * 86400000;
/** A bout stays on the list this long after its listed start (a card runs hours). */
export const BEHIND = 12 * 3600000;

type Row = Record<string, unknown>;
const rows = (v: unknown): Row[] =>
  Array.isArray(v)
    ? (v.filter(
        (x) => x && typeof x === "object" && !Array.isArray(x),
      ) as Row[])
    : [];
const str = (v: unknown) =>
  typeof v === "string" && v.trim() ? v.trim() : null;
const time = (v: unknown) =>
  typeof v === "string" && /(Z|[+-]\d\d:?\d\d)$/.test(v) ? Date.parse(v) : NaN;
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export type BoxingBout = {
  id: string;
  away: string;
  home: string;
  starts_at: string;
  live: boolean;
};

/** The bouts in a PropLine boxing odds (or events) response. */
export function boxingBouts(data: unknown, now: number): BoxingBout[] {
  if (!Array.isArray(data) || rows(data).length !== data.length)
    throw Error("Invalid PropLine response");
  const out: BoxingBout[] = [];
  const pairs = new Map<string, number>();
  const ids = new Set<string>();
  for (const e of rows(data)) {
    const id = str(e.id);
    const away = str(e.away_team);
    const home = str(e.home_team);
    const at = time(e.commence_time);
    if (
      e.is_outright === true ||
      !id ||
      !/^[0-9]{1,12}$/.test(id) ||
      !away ||
      !home ||
      away.length > 120 ||
      home.length > 120 ||
      !fold(away) ||
      fold(away) === fold(home) ||
      !Number.isFinite(at) ||
      at < now - BEHIND ||
      at > now + AHEAD ||
      ids.has(id)
    )
      continue;
    ids.add(id);
    const pair = [fold(away), fold(home)].sort().join("|");
    pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
    out.push({
      id,
      away,
      home,
      starts_at: new Date(at).toISOString(),
      live: e.live === true,
    });
  }
  // Two events for the same two fighters: keep neither.
  return out.filter(
    (b) => pairs.get([fold(b.away), fold(b.home)].sort().join("|")) === 1,
  );
}

const fighter = (name: string): Fighter => ({
  id: "",
  name,
  short: name,
  record: "",
  country: null,
  flag: null,
  headshot: null,
  nickname: null,
  height: null,
  weight: null,
  reach: null,
  reachIn: null,
  stance: null,
  age: null,
  team: null,
  history: [],
  finish: null,
});

/**
 * One bout as a one-fight card, so fight-sync's fightSnapshots stores its pregame lines unchanged
 * (event_id and bout_id are both the PropLine event id). Only upcoming, not-live bouts.
 */
export function boxingCard(b: BoxingBout): FightCard {
  const bout: Bout = {
    id: b.id,
    weightClass: "",
    rounds: 12,
    start: b.starts_at,
    segment: "main",
    mainEvent: true,
    state: b.live ? "in" : "pre",
    status: "",
    winner: null,
    result: null,
    fighters: [fighter(b.away), fighter(b.home)],
  };
  return {
    id: b.id,
    name: `${b.away} vs ${b.home}`,
    date: b.starts_at,
    venue: null,
    city: null,
    broadcast: null,
    bouts: [bout],
  };
}

/** Live bouts in the shape live-sync's liveSnapshots matches against (PropLine away/home). */
export function boxingLive(bouts: BoxingBout[]): EspnLive[] {
  return bouts
    .filter((b) => b.live)
    .map((b) => ({
      id: b.id,
      start: Date.parse(b.starts_at),
      away: { id: null, name: b.away },
      home: { id: null, name: b.home },
    }));
}

/**
 * Whether this minute should ask PropLine at all: always on the pregame refresh minutes, otherwise
 * only while a stored bout is due or under way (listed start within the last 12 hours or the next
 * 10 minutes) and PropLine still listed it at the last read (seen in the last 25 minutes).
 */
export function boxingDue(
  stored: { starts_at: string; seen_at: string }[],
  now: number,
  refresh: boolean,
): boolean {
  if (refresh) return true;
  return stored.some((b) => {
    const s = Date.parse(b.starts_at);
    const seen = Date.parse(b.seen_at);
    return (
      s <= now + 10 * 60000 && s >= now - BEHIND && now - seen <= 25 * 60000
    );
  });
}
