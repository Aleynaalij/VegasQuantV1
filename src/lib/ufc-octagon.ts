/**
 * The UFC desk's Octagon Quant panels (Mike, Dec 30 mockup), derived only from data the desk
 * already reads: ESPN's records, career finish splits and measurements, and the members' stored
 * sportsbook moneylines (fight_quotes). Nothing here is a forecast or a pick; a panel with no
 * backing data returns null and the desk shows it as pending.
 */
import type { Fighter } from "./ufc-card";
import type { FightOutcome, FightQuoteRow } from "./ufc-odds";

/**
 * How the two fighters have finished opponents, pooled: knockout wins against submission wins.
 * Decisions are left out. Null when neither has a career finish on record.
 */
export function styleClash(a: Fighter, b: Fighter) {
  if (!a.finish || !b.finish) return null;
  const ko = a.finish.winBy.ko + b.finish.winBy.ko;
  const sub = a.finish.winBy.sub + b.finish.winBy.sub;
  if (ko + sub === 0) return null;
  return { striking: ko / (ko + sub), grappling: sub / (ko + sub), ko, sub };
}

export type CompareRow = {
  key: string;
  label: string;
  a: number;
  b: number;
  /** How the value reads, e.g. "88%" or "74 in". */
  text: (v: number) => string;
};

const percent = (v: number) => `${Math.round(v * 100)}%`;

/** Side-by-side numbers both fighters have on record; a row either fighter lacks is left out. */
export function compareRows(a: Fighter, b: Fighter): CompareRow[] {
  const rows: CompareRow[] = [];
  const fa = a.finish, fb = b.finish;
  if (fa && fb && fa.wins + fa.losses > 0 && fb.wins + fb.losses > 0) {
    rows.push({ key: "win", label: "Win rate", a: fa.wins / (fa.wins + fa.losses), b: fb.wins / (fb.wins + fb.losses), text: percent });
    if (fa.wins > 0 && fb.wins > 0)
      rows.push({
        key: "finish",
        label: "Finish rate (of wins)",
        a: (fa.winBy.ko + fa.winBy.sub) / fa.wins,
        b: (fb.winBy.ko + fb.winBy.sub) / fb.wins,
        text: percent,
      });
    rows.push({ key: "ko", label: "KO/TKO wins", a: fa.winBy.ko, b: fb.winBy.ko, text: String });
    rows.push({ key: "sub", label: "Submission wins", a: fa.winBy.sub, b: fb.winBy.sub, text: String });
  }
  if (a.reachIn != null && b.reachIn != null)
    rows.push({ key: "reach", label: "Reach", a: a.reachIn, b: b.reachIn, text: (v) => `${v} in` });
  return rows;
}

/** Filled segments per side (out of `of`), scaled to the larger of the two values. */
export function segments(a: number, b: number, of = 10) {
  const top = Math.max(a, b);
  if (!(top > 0)) return [0, 0] as const;
  return [Math.round((a / top) * of), Math.round((b / top) * of)] as const;
}

/** A fighter's career wins split by method, as shares of their wins. Null with no wins. */
export function methodSplit(f: Fighter) {
  const p = f.finish;
  if (!p || p.wins <= 0) return null;
  return [
    { id: "sub" as const, label: "Submission", share: p.winBy.sub / p.wins },
    { id: "dec" as const, label: "Decision", share: p.winBy.dec / p.wins },
    { id: "ko" as const, label: "KO/TKO", share: p.winBy.ko / p.wins },
  ];
}

const fold = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]+/g, " ").trim();

/** The outcome for one fighter: the full name, else a last name only one outcome carries. */
function outcomeFor(outcomes: FightOutcome[], name: string) {
  const full = fold(name);
  const exact = outcomes.find((o) => fold(o.name) === full);
  if (exact) return exact;
  const last = full.split(" ").at(-1) ?? full;
  const byLast = outcomes.filter((o) => fold(o.name).split(" ").at(-1) === last);
  return byLast.length === 1 ? byLast[0] : null;
}

const prob = (price: number) => (price > 0 ? 100 / (price + 100) : -price / (-price + 100));
/** The American price for a probability, rounded as books quote it. */
export const priceOf = (p: number) =>
  p >= 0.5 ? -Math.round((100 * p) / (1 - p)) : Math.round((100 * (1 - p)) / p);
const median = (xs: number[]) => {
  const s = [...xs].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export type DriftPoint = { at: number; a: number; b: number };

/**
 * Moneyline movement for one bout from the stored snapshots: per hour, each book's latest
 * two-sided price, then the books' median implied chance for each fighter (with the vig, as
 * posted). `first` is the earliest hour Vegas Quant tracked, not necessarily the opening line;
 * `current` is the latest stored hour, observed at `latestAt`, which may be stale. Null with no
 * complete two-sided snapshot.
 */
export function marketDrift(rows: FightQuoteRow[], boutId: string, a: string, b: string) {
  const hours = new Map<number, Map<string, { at: number; a: number; b: number }>>();
  let latestAt = -Infinity;
  for (const r of rows) {
    if (r.bout_id !== boutId || r.market !== "h2h") continue;
    const at = Date.parse(r.observed_at);
    const outs = r.payload?.outcomes ?? [];
    const oa = outcomeFor(outs, a), ob = outcomeFor(outs, b);
    if (!Number.isFinite(at) || !oa || !ob || oa === ob) continue;
    if (![oa.price, ob.price].every((p) => Number.isInteger(p) && Math.abs(p) >= 100 && Math.abs(p) <= 100000)) continue;
    latestAt = Math.max(latestAt, at);
    const hour = Math.floor(at / 3600000) * 3600000;
    const books = hours.get(hour) ?? new Map();
    const prev = books.get(r.book);
    if (!prev || prev.at < at) books.set(r.book, { at, a: prob(oa.price), b: prob(ob.price) });
    hours.set(hour, books);
  }
  const points: DriftPoint[] = [...hours.entries()]
    .sort(([x], [y]) => x - y)
    .map(([at, books]) => {
      const v = [...books.values()];
      return { at, a: median(v.map((x) => x.a)), b: median(v.map((x) => x.b)) };
    });
  if (!points.length) return null;
  const first = points[0], last = points[points.length - 1];
  return {
    points,
    first: { at: first.at, a: priceOf(first.a), b: priceOf(first.b) },
    current: { at: last.at, a: priceOf(last.a), b: priceOf(last.b) },
    /** When the newest snapshot behind `current` was observed. */
    latestAt,
  };
}

/** The fight's day as the banner says it, in Eastern time: "SATURDAY". */
export function fightDay(start: string) {
  const t = Date.parse(start);
  if (!Number.isFinite(t)) return null;
  return new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "long" })
    .format(new Date(t))
    .toUpperCase();
}

/** The event's series from its name: "UFC Fight Night: A vs. B" → "UFC FIGHT NIGHT", "UFC 312: …" → "UFC 312". */
export function eventSeries(name: string) {
  const head = name.split(/[:–—-]/)[0].trim();
  return (head || "UFC").toUpperCase();
}
