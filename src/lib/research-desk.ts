import type { SlipLeg, PropSport } from "./lay-slip";
import type { SportGame } from "./sport-contract";
import type { Market } from "./epl-player-form";

export const desks = ["nfl", "nba", "soccer", "nhl"] as const;
export const title = (s: PropSport) =>
  s === "soccer" ? "Soccer" : s.toUpperCase();
export type Sample = {
  date: string;
  opponent?: string | null;
  value: number;
  minutes?: number | null;
};
export type Metric = [string, string | number | null | undefined];
export type Term = {
  player: string;
  team: string;
  label: string;
  value: number;
  target: number;
  note: string;
};
export type Row = {
  room?: string | null;
  sourceTime?: string | null;
  key: string;
  player: string;
  team?: string | null;
  teams: string[];
  game: string;
  time: string;
  stat: string;
  market: string;
  line: number;
  over: number | null;
  under: number | null;
  book: string;
  leg?: SlipLeg;
  venue?: string;
  position?: string | null;
  photo?: string | null;
  /** Canonical ESPN club identity, only supplied by verified soccer player-card matching. */
  soccerClub?: { id: string; abbr: string } | null;
  pace?: number;
  projection?: number | null;
  gap?: number | null;
  metrics?: Metric[];
  history?: Sample[];
  term?: Term;
  movement?: Sample[];
  books?: { book: string; over: number | null; under: number | null }[];
  hockey?: { id: string; athlete?: string; opponent?: string };
  soccer?: { game: SportGame; field: Market };
};
export type Board = { rows: Row[]; terms?: Term[]; note?: string };
export type Query = Pick<URLSearchParams, "get">;
export const filters = [
  "q",
  "market",
  "split",
  "team",
  "sort",
  "book",
  "venue",
  "pace",
  "preset",
  "position",
  "player",
  "order",
  "log",
] as const;
export function deskQuery(
  current: string,
  sport: PropSport,
  patch: Record<string, string>,
  prefix = "",
) {
  const p = new URLSearchParams(current);
  if (!prefix) p.set("sport", sport);
  for (const [k, v] of Object.entries(patch))
    if (v) p.set(prefix + k, v);
    else p.delete(prefix + k);
  return p;
}
/**
 * Research embedded beside another board on the same page keeps its own
 * query keys ("r.sort", "r.q") so neither rewrites the other's. NBA's Prop
 * Finder board syncs q, sort, stat and game to the URL.
 */
export const researchPrefix = (sport: PropSport, embedded: boolean) =>
  embedded && sport === "nba" ? "r." : "";
/** The research view of a query: only its own keys, without the prefix. */
export function researchParams(current: string, prefix: string) {
  const all = new URLSearchParams(current);
  if (!prefix) return all;
  const own = new URLSearchParams();
  for (const [k, v] of all)
    if (k.startsWith(prefix)) own.append(k.slice(prefix.length), v);
  return own;
}
export const windowSize = (params: Query) =>
  ({ l5: 5, l20: 20 })[params.get("split")?.toLowerCase() ?? ""] ?? 10;
export function summary(samples: Sample[], line: number) {
  if (!samples.length || samples.some((g) => !Number.isFinite(g.value)))
    return null;
  const numbers = samples.map((g) => g.value).sort((a, b) => a - b);
  const n = numbers.length;
  const mean = numbers.reduce((sum, x) => sum + x, 0) / n;
  return {
    n,
    mean,
    median: (numbers[Math.floor((n - 1) / 2)] + numbers[Math.floor(n / 2)]) / 2,
    deviation: Math.sqrt(numbers.reduce((s, x) => s + (x - mean) ** 2, 0) / n),
    hits: numbers.filter((v) => v > line).length,
  };
}
export const sorts = {
  time: "Start time",
  player: "Player",
  line: "Line",
  over: "Over odds",
  under: "Under odds",
  projection: "Projection",
  gap: "Absolute gap",
  book: "Book",
  market: "Market",
};
export function displayed(rows: Row[], p: Query) {
  const q = p.get("q")?.trim().toLowerCase() ?? "";
  const is = (key: string, ...values: (string | null | undefined)[]) =>
    !p.get(key) ||
    values.some((v) => v?.toLowerCase() === p.get(key)?.toLowerCase());
  const list = rows.filter(
    (r) =>
      [
        r.player,
        r.game,
        ...r.teams,
        r.market,
        r.stat,
        r.team,
        r.position,
        r.book,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q) &&
      is("team", ...r.teams, r.team) &&
      is("market", r.stat, r.market) &&
      is("book", r.book) &&
      is("position", r.position) &&
      is("venue", r.venue) &&
      (!p.get("pace") ||
        (r.pace != null &&
          (p.get("pace") === "fast" ? r.pace > 101.5 : r.pace <= 101.5))) &&
      (p.get("preset") !== "incentive" || r.term) &&
      (p.get("preset") !== "moves" || r.movement?.length),
  );
  const sort = p.get("sort") ?? "time";
  const field = Object.hasOwn(sorts, sort)
    ? (sort as keyof typeof sorts)
    : "time";
  const factor = p.get("order") === "desc" ? -1 : 1;
  const value = (r: Row) =>
    field === "gap" && r.gap != null
      ? Math.abs(r.gap)
      : field === "time"
        ? Date.parse(r.time)
        : r[field];
  return list.sort((a, b) => {
    const x = value(a),
      y = value(b);
    if (x == null || y == null) return Number(x == null) - Number(y == null);
    return (
      factor *
      (typeof x === "number" && typeof y === "number"
        ? x - y
        : String(x).localeCompare(String(y)))
    );
  });
}
