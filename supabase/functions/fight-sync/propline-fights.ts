/**
 * PropLine fight odds -> fight_quotes snapshots. Every pregame, full-fight market a supported book
 * posts is kept (moneyline, method, rounds, distance, round betting and whatever else is listed),
 * so a new market shows up on the desk without a code change. A PropLine event is tied to an ESPN
 * bout only when both fighters match one bout on the card and nothing else; otherwise it is
 * skipped rather than guessed.
 */
import {
  observeQuota,
  PropLineLimited,
  retryAfterMs,
} from "../live-sync/propline-gate.ts";
import type { FightCard } from "../../../src/lib/ufc-card.ts";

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

export const BOOKS: Record<string, string> = {
  draftkings: "DraftKings",
  fanduel: "FanDuel",
  betmgm: "BetMGM",
  williamhill_us: "Caesars",
  caesars: "Caesars",
  betrivers: "BetRivers",
  fanatics: "Fanatics",
  espnbet: "ESPN BET",
  bet365: "bet365",
  bet365_us: "bet365",
  hardrockbet: "Hard Rock Bet",
  hardrock: "Hard Rock Bet",
};
/**
 * The UFC markets PropLine's sportsbooks post (checked against its /events/{id}/markets list).
 * fight_time_minutes, player_finish, player_knockout_win, player_submission_win and
 * player_significant_strikes are also listed, but only pick'em apps and exchanges post them,
 * and those books are not stored, so asking for them would spend credits on nothing.
 */
export const MMA_MARKETS = [
  "h2h",
  "method_and_round",
  "total_rounds",
  "fight_distance",
  "round_betting",
  "fight_outcome",
];
/** A quote this old (or older) is not stored. */
export const MAX_AGE = 30 * 60000;

export const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** The MMA sport keys PropLine lists (UFC or general MMA), from /v1/sports. */
export function mmaKeys(sports: unknown): string[] {
  return rows(sports)
    .filter((s) => {
      const k = str(s.key) ?? "";
      const t = `${str(s.title) ?? ""} ${str(s.group) ?? ""} ${str(s.description) ?? ""}`;
      return (
        /^[a-z0-9_]{1,64}$/.test(k) &&
        (/^mma/.test(k) || /\bufc\b|mixed martial/i.test(t)) &&
        s.active !== false &&
        s.has_outrights !== true &&
        !/winner|outright|futures/i.test(k)
      );
    })
    .map((s) => str(s.key)!);
}

/** The ESPN bout for a PropLine event: both fighters, by ESPN id when given, else by name. */
export function boutFor(e: Row, card: FightCard) {
  const ids = [str(e.home_team_id), str(e.away_team_id)].map(
    (x) => x?.match(/(\d{1,12})$/)?.[1] ?? null,
  );
  const names = [str(e.home_team), str(e.away_team)].map((x) =>
    x ? fold(x) : null,
  );
  const at = time(e.commence_time);
  const hits = card.bouts.filter((b) => {
    const fid = b.fighters
      .map((f) => f.id)
      .sort()
      .join();
    const fn = b.fighters
      .map((f) => fold(f.name))
      .sort()
      .join();
    const byId = ids[0] && ids[1] && [ids[0], ids[1]].sort().join() === fid;
    const byName =
      names[0] && names[1] && [names[0], names[1]].sort().join() === fn;
    // A card runs about eight hours; PropLine may stamp the card start rather than the bout's.
    const near =
      Number.isFinite(at) && Math.abs(at - Date.parse(b.start)) <= 12 * 3600000;
    return near && (byId || byName);
  });
  return hits.length === 1 ? hits[0] : null;
}

export type FightSnapshot = {
  event_id: string;
  bout_id: string;
  starts_at: string;
  book: string;
  market: string;
  observed_at: string;
  outcomes: {
    name: string;
    description: string | null;
    point: number | null;
    price: number;
  }[];
};

export function fightSnapshots(
  data: unknown,
  card: FightCard,
  now: number,
  /**
   * Boxing: PropLine's listed start is often the card start, so a bout past it that PropLine still
   * shows as pregame (not live) keeps its prices. UFC bouts carry ESPN's own start and state.
   */
  pastListedStart = false,
): FightSnapshot[] {
  if (!Array.isArray(data) || rows(data).length !== data.length)
    throw Error("Invalid PropLine response");
  const out: FightSnapshot[] = [];
  const taken = new Set<string>();
  for (const e of rows(data)) {
    if (e.live === true || e.is_outright === true) continue;
    const b = boutFor(e, card);
    if (
      !b ||
      b.state !== "pre" ||
      (!pastListedStart && Date.parse(b.start) <= now)
    )
      continue;
    // Two PropLine events for one bout: keep neither.
    if (taken.has(b.id)) {
      for (let i = out.length - 1; i >= 0; i--)
        if (out[i].bout_id === b.id) out.splice(i, 1);
      continue;
    }
    taken.add(b.id);
    for (const bk of rows(e.bookmakers)) {
      const book = BOOKS[str(bk.key) ?? ""];
      if (!book) continue;
      const seen = new Set<string>();
      for (const m of rows(bk.markets)) {
        const market = str(m.key);
        if (!market || !/^[a-z0-9_]{1,64}$/.test(market) || seen.has(market))
          continue;
        const period = m.period;
        if (period != null && !/^(full|fight|ft|match)$/i.test(String(period)))
          continue;
        if (
          m.suspended_at != null ||
          (m.line_type != null &&
            m.line_type !== "main" &&
            m.line_type !== "alternate")
        )
          continue;
        const updated = time(m.last_update);
        if (
          !Number.isFinite(updated) ||
          updated > now + 300000 ||
          now - updated > MAX_AGE
        )
          continue;
        const keys = new Set<string>();
        const outcomes = rows(m.outcomes).flatMap((o) => {
          const name = str(o.name);
          const desc = str(o.description);
          const point =
            typeof o.point === "number" && Number.isFinite(o.point)
              ? o.point
              : null;
          const price = o.price;
          if (
            !name ||
            name.length > 120 ||
            (desc && desc.length > 120) ||
            o.suspended_at != null
          )
            return [];
          if (
            typeof price !== "number" ||
            !Number.isInteger(price) ||
            Math.abs(price) < 100 ||
            Math.abs(price) > 100000
          )
            return [];
          const k = `${fold(name)}|${fold(desc ?? "")}|${point ?? ""}`;
          if (keys.has(k)) return [];
          keys.add(k);
          return [{ name, description: desc, point, price }];
        });
        if (!outcomes.length || outcomes.length > 200) continue;
        seen.add(market);
        out.push({
          event_id: card.id,
          bout_id: b.id,
          starts_at: new Date(Date.parse(b.start)).toISOString(),
          book,
          market,
          observed_at: new Date(Math.min(now, updated)).toISOString(),
          outcomes,
        });
      }
    }
  }
  return out;
}

export async function readPropLine(
  path: string,
  key: string,
  request = fetch,
): Promise<unknown> {
  if (!key.trim()) throw Error("PropLine secret missing");
  // Only the numeric HTTP status leaves this function: never a body, header or the key.
  let status = 0;
  let retryAfter: number | null = null;
  try {
    const r = await request(`https://api.prop-line.com/v1/${path}`, {
      headers: { "X-API-Key": key, Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    observeQuota(r.headers);
    if (!r.ok) {
      status = r.status;
      // Only the parsed wait is kept from a refusal: a number, never header text.
      if (status === 429)
        retryAfter = retryAfterMs(r.headers.get("retry-after"), Date.now());
    } else return await r.json();
  } catch {
    // Never forward a response body, request or upstream exception into logs.
    throw Error("PropLine request failed");
  }
  if (status === 429) throw new PropLineLimited(retryAfter);
  throw Error(`PropLine request failed (HTTP ${status})`);
}
