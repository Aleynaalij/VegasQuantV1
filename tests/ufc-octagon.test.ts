import test from "node:test";
import assert from "node:assert/strict";
import type { Fighter } from "../src/lib/ufc-card";
import type { FightQuoteRow } from "../src/lib/ufc-odds";
import {
  compareRows,
  eventSeries,
  fightDay,
  marketDrift,
  methodSplit,
  priceOf,
  segments,
  styleClash,
} from "../src/lib/ufc-octagon";

// Synthetic fighters: no real people or records.
const fighter = (over: Partial<Fighter>): Fighter => ({
  id: "1",
  name: "Sample Alpha",
  short: "S. Alpha",
  record: "10-2-0",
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
  ...over,
});
const a = fighter({
  name: "Sample Alpha",
  reachIn: 72,
  finish: { wins: 10, losses: 2, winBy: { ko: 6, sub: 1, dec: 3, other: 0 }, lossBy: { ko: 1, sub: 0, dec: 1, other: 0 } },
});
const b = fighter({
  id: "2",
  name: "Sample Beta",
  reachIn: 70,
  finish: { wins: 8, losses: 4, winBy: { ko: 0, sub: 3, dec: 5, other: 0 }, lossBy: { ko: 2, sub: 1, dec: 1, other: 0 } },
});

test("style clash pools both fighters' knockout and submission wins", () => {
  const s = styleClash(a, b)!;
  assert.equal(s.ko, 6);
  assert.equal(s.sub, 4);
  assert.equal(s.striking, 0.6);
  assert.equal(s.grappling, 0.4);
});

test("style clash is pending without finishes on record", () => {
  assert.equal(styleClash(a, fighter({ finish: null })), null);
  const none = { wins: 3, losses: 0, winBy: { ko: 0, sub: 0, dec: 3, other: 0 }, lossBy: { ko: 0, sub: 0, dec: 0, other: 0 } };
  assert.equal(styleClash(fighter({ finish: none }), fighter({ finish: none })), null);
});

test("comparison rows come only from fields both fighters have", () => {
  const rows = compareRows(a, b);
  assert.deepEqual(rows.map((r) => r.key), ["win", "finish", "ko", "sub", "reach"]);
  const win = rows.find((r) => r.key === "win")!;
  assert.equal(win.text(win.a), "83%");
  assert.equal(rows.find((r) => r.key === "reach")!.text(72), "72 in");
  // No reach for one fighter: no reach row; no finish profile: no record rows.
  assert.deepEqual(compareRows(a, fighter({ reachIn: null })).map((r) => r.key), []);
  assert.deepEqual(compareRows({ ...a, finish: null }, { ...b, finish: null }).map((r) => r.key), ["reach"]);
});

test("segments scale to the larger value", () => {
  assert.deepEqual(segments(6, 3, 10), [10, 5]);
  assert.deepEqual(segments(0, 0, 10), [0, 0]);
});

test("method split is shares of career wins", () => {
  const m = methodSplit(a)!;
  assert.deepEqual(m.map((x) => [x.id, x.share]), [["sub", 0.1], ["dec", 0.3], ["ko", 0.6]]);
  assert.equal(methodSplit(fighter({ finish: null })), null);
});

const row = (at: string, book: string, pa: number, pb: number, over: Partial<FightQuoteRow> = {}): FightQuoteRow => ({
  bout_id: "b1",
  book,
  market: "h2h",
  observed_at: at,
  payload: { outcomes: [{ name: "Sample Alpha", price: pa }, { name: "Sample Beta", price: pb }] },
  ...over,
});

test("market drift takes the books' median each hour, first and current", () => {
  const d = marketDrift(
    [
      row("2026-01-01T10:05:00Z", "x", -150, 130),
      row("2026-01-01T10:40:00Z", "x", -160, 140), // later in the same hour wins for book x
      row("2026-01-01T10:20:00Z", "y", -160, 140),
      row("2026-01-01T12:10:00Z", "x", -200, 170),
      row("2026-01-01T12:15:00Z", "y", -200, 170),
      row("2026-01-01T12:15:00Z", "z", -900, 600, { bout_id: "other" }),
      row("2026-01-01T12:15:00Z", "z", -900, 600, { market: "totals" }),
    ],
    "b1",
    "Sample Alpha",
    "Sample Beta",
  )!;
  assert.equal(d.points.length, 2);
  assert.deepEqual([d.first.a, d.first.b], [-160, 140]);
  assert.deepEqual([d.current.a, d.current.b], [-200, 170]);
  assert.equal(d.first.at, Date.parse("2026-01-01T10:00:00Z"));
  // The newest observation behind "current", so a stale endpoint can be labelled as such.
  assert.equal(d.latestAt, Date.parse("2026-01-01T12:15:00Z"));
});

test("market drift ignores snapshots missing a side or with bad prices", () => {
  assert.equal(marketDrift([], "b1", "Sample Alpha", "Sample Beta"), null);
  const oneSide: FightQuoteRow = {
    bout_id: "b1",
    book: "x",
    market: "h2h",
    observed_at: "2026-01-01T10:00:00Z",
    payload: { outcomes: [{ name: "Sample Alpha", price: -150 }] },
  };
  assert.equal(marketDrift([oneSide, row("2026-01-01T10:00:00Z", "y", 50, 130)], "b1", "Sample Alpha", "Sample Beta"), null);
});

test("price conversion round-trips American odds", () => {
  for (const p of [-220, -110, 100, 180, 450]) {
    const q = p > 0 ? 100 / (p + 100) : -p / (-p + 100);
    assert.equal(priceOf(q), p === 100 ? -100 : p);
  }
});

test("banner series and day", () => {
  assert.equal(eventSeries("UFC Fight Night: Alpha vs. Beta"), "UFC FIGHT NIGHT");
  assert.equal(eventSeries("UFC 999: Alpha vs. Beta"), "UFC 999");
  assert.equal(fightDay("2027-01-17T03:00Z"), "SATURDAY"); // 10 PM Saturday in New York
  assert.equal(fightDay("not a date"), null);
});
