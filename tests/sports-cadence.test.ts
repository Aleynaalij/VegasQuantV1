import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  COST,
  MARKETS,
  DAILY_CAP,
  etDayEnd,
  latestPriced,
  linesInterval,
  pricedForPacing,
  MAX_INTERVAL,
  MIN_INTERVAL,
  nhlPropsDue,
  reservedToday,
} from "../supabase/functions/sports-sync/cadence";

const H = 3600000;
const at = (iso: string) => Date.parse(iso);
const game = (id: string, start: number) => ({ id, start_time: new Date(start).toISOString() });

test("ET day end follows New York midnight in both DST seasons", () => {
  assert.equal(new Date(etDayEnd(at("2026-11-02T10:00:00Z"))).toISOString(), "2026-11-03T05:00:00.000Z"); // EST
  assert.equal(new Date(etDayEnd(at("2026-07-01T10:00:00Z"))).toISOString(), "2026-07-02T04:00:00.000Z"); // EDT
  assert.equal(new Date(etDayEnd(at("2026-11-03T04:30:00Z"))).toISOString(), "2026-11-03T05:00:00.000Z"); // 11:30 PM ET
});

test("reserved credits reset with the ET day", () => {
  const now = at("2026-11-02T15:00:00Z"); // 10 AM ET Nov 2
  assert.equal(reservedToday({ credit_day: "2026-11-02", daily_reserved: 30 }, now), 30);
  assert.equal(reservedToday({ credit_day: "2026-11-01", daily_reserved: 50 }, now), 0);
  assert.equal(reservedToday({ credit_day: null, daily_reserved: null }, now), 0);
});

test("unpriced games never speed refreshes up; no priced game today keeps discovery cadence", () => {
  const now = at("2026-11-02T05:00:00Z");
  const games = [game("a", now + H), game("b", now + 2 * H)];
  assert.equal(linesInterval({ now, games, priced: new Set(), cap: 50, reserved: 0 }), MAX_INTERVAL);
  // Priced, but tomorrow: still discovery cadence.
  assert.equal(linesInterval({ now, games: [game("c", now + 30 * H)], priced: new Set(["c"]), cap: 50, reserved: 0 }), MAX_INTERVAL);
});

test("remaining refreshes spread to the last priced tip, clamped to 25 min .. 3 h", () => {
  const now = at("2026-11-02T15:00:00Z"); // 10 AM ET
  const last = at("2026-11-03T03:00:00Z"); // 10 PM ET
  const games = [game("x", last)];
  // 50 credits, cost 2 -> 25 refreshes, keep one in hand -> 24 over 12 h = 30 min.
  assert.equal(linesInterval({ now, games, priced: new Set(["x"]), cap: 50, reserved: 0 }), 30 * 60000);
  // Plenty left (NHL budget) -> floor of 25 min.
  assert.equal(linesInterval({ now, games, priced: new Set(["x"]), cap: 150, reserved: 0 }), MIN_INTERVAL);
  // Nearly spent -> slows to the 3 h ceiling instead of exhausting.
  assert.equal(linesInterval({ now, games, priced: new Set(["x"]), cap: 50, reserved: 44 }), MAX_INTERVAL);
  assert.equal(linesInterval({ now, games, priced: new Set(["x"]), cap: 50, reserved: 50 }), MAX_INTERVAL);
});

// Replay Nov 2's real college slate through the sync's 2-minute ticks, old rule versus new.
const { rows } = JSON.parse(readFileSync("tests/fixtures/sports/ncaab/2026-11-02-tips.json", "utf8")) as { rows: [string, number, number][] };
const slate: { id: string; start_time: string }[] = [];
const priced = new Set<string>();
rows.forEach(([t, p, u], i) => {
  for (let k = 0; k < p + u; k++) {
    const id = `${i}-${k}`;
    slate.push({ id, start_time: t });
    if (k < p) priced.add(id);
  }
});
function replay(rule: "old" | "new") {
  const dayStart = at("2026-11-02T05:00:00Z"); // 00:00 ET (EST)
  let reserved = 0, last: number | null = null;
  const refreshes: number[] = [];
  for (let now = dayStart; now < dayStart + 24 * H; now += 2 * 60000) {
    const upcoming = slate.filter((g) => Date.parse(g.start_time) > now);
    if (!upcoming.length) continue;
    const interval = rule === "old"
      ? (upcoming.some((g) => Date.parse(g.start_time) <= now + 6 * H) ? 25 * 60000 : 3 * H)
      : linesInterval({ now, games: upcoming, priced, cap: DAILY_CAP.ncaab, reserved });
    if (last !== null && now - last < interval) continue;
    if (reserved + 2 > DAILY_CAP.ncaab) continue; // sports_reserve_credits refuses
    reserved += 2; last = now; refreshes.push(now);
  }
  return { reserved, refreshes };
}

test("Nov 2 replay: the old rule ran dry by early afternoon; the new one prices the evening slate", () => {
  const old = replay("old");
  assert.equal(old.reserved, 50);
  assert.ok(old.refreshes.at(-1)! < at("2026-11-02T18:00:00Z"), "old rule's last refresh is before 1 PM ET");

  const fresh = replay("new");
  assert.ok(fresh.reserved <= 50);
  // A refresh inside the hour before the 7 PM ET wave (53 games at 00:00Z) and before 10 PM ET.
  assert.ok(fresh.refreshes.some((t) => t >= at("2026-11-02T23:00:00Z") && t < at("2026-11-03T00:00:00Z")), "refresh in the hour before 7 PM ET");
  assert.ok(fresh.refreshes.some((t) => t >= at("2026-11-03T02:00:00Z") && t < at("2026-11-03T03:00:00Z")), "refresh in the hour before 10 PM ET");
  // No refresh is ever closer than 25 minutes to the previous one.
  for (let i = 1; i < fresh.refreshes.length; i++) assert.ok(fresh.refreshes[i] - fresh.refreshes[i - 1] >= MIN_INTERVAL);
});

test("latest priced game: probes tip slots from the last one back, one row each, and stops at the first hit", async () => {
  const t = (h: number) => new Date(at("2026-11-02T20:00:00Z") + h * H).toISOString();
  // 250 unpriced games at the latest slot (split into 3 probes), then one priced game, then earlier ones.
  const late = Array.from({ length: 250 }, (_, i) => ({ id: `late-${i}`, start_time: t(4) }));
  const games = [{ id: "early", start_time: t(0) }, { id: "mid-priced", start_time: t(2) }, ...late, { id: "mid-other", start_time: t(2) }];
  const marketed = new Set(["early", "mid-priced"]);
  const calls: string[][] = [];
  const probe = async (ids: string[]) => { calls.push(ids); return ids.find((id) => marketed.has(id)) ?? null; };
  const hit = await latestPriced(games, probe);
  assert.deepEqual([...hit], ["mid-priced"]);
  assert.deepEqual(calls.map((c) => c.length), [100, 100, 50, 2]); // latest slot in chunks, then the 2-game slot; never the early slot
  assert.ok(calls.every((c) => c.length <= 100));
});

test("latest priced game: none priced today gives an empty set (discovery cadence)", async () => {
  const games = [game("a", at("2026-11-02T20:00:00Z")), game("b", at("2026-11-02T22:00:00Z"))];
  const hit = await latestPriced(games, async () => null);
  assert.equal(hit.size, 0);
  assert.equal(linesInterval({ now: at("2026-11-02T15:00:00Z"), games, priced: hit, cap: 50, reserved: 0 }), MAX_INTERVAL);
});

// ---- C-B acceptance cases ----

test("caps mirror sports_reserve_credits exactly (300 NHL, 50 college, 40 soccer)", () => {
  const sql = readFileSync("supabase/migrations/20261031145407_multisport_backend.sql", "utf8");
  const m = /p_sport='nhl' then (\d+) else (\d+) end/.exec(sql);
  assert.ok(m, "reservation cap expression found");
  // The soccer migration rewrites the same expression with its own branch.
  const soccer = readFileSync("supabase/migrations/20261208110000_soccer_premier_league.sql", "utf8");
  const s = /p_sport='nhl' then (\d+) when p_sport='soccer' then (\d+) else (\d+) end/.exec(soccer);
  assert.ok(s, "soccer cap expression found");
  assert.deepEqual([s![1], s![3]], [m![1], m![2]], "NHL and college caps unchanged");
  // Player props (Dec 8) raise soccer from 20 to 40; the patch must find the 20 it replaces.
  assert.equal(Number(s![2]), 20);
  const props = readFileSync("supabase/migrations/20261208140000_soccer_player_props.sql", "utf8");
  const p = /\$q\$when p_sport='soccer' then 20\$q\$,\s*\$q\$when p_sport='soccer' then (\d+)\$q\$/.exec(props);
  assert.ok(p, "soccer props cap patch found");
  // Dec 11: NHL doubles from 150 to 300; the patch must find the 150 it replaces.
  assert.equal(Number(m![1]), 150);
  const nhl = readFileSync("supabase/migrations/20261211120000_nhl_credit_day.sql", "utf8");
  const n = /\$q\$when p_sport='nhl' then 150\$q\$,\s*\$q\$when p_sport='nhl' then (\d+)\$q\$/.exec(nhl);
  assert.ok(n, "NHL credit day patch found");
  const back = readFileSync("supabase/rollback/20261211120000_nhl_credit_day.sql", "utf8");
  assert.match(back, new RegExp(`when p_sport='nhl' then ${n![1]}\\$q\\$,\\s*\\$q\\$when p_sport='nhl' then 150`));
  assert.deepEqual({ nhl: Number(n![1]), ncaab: Number(m![2]), soccer: Number(p![1]) }, DAILY_CAP);
});

test("empty or stale market reads give discovery cadence, never a fast one", async () => {
  const now = at("2026-11-02T15:00:00Z");
  const games = [game("a", now + 4 * H), game("b", now + 8 * H)];
  // Empty read (no markets at all) and stale read (the probe's 36 h window excludes old rows) both return null.
  const { priced, error } = await pricedForPacing(games, async () => null);
  assert.equal(error, null);
  assert.equal(linesInterval({ now, games, priced, cap: 50, reserved: 0 }), MAX_INTERVAL);
});

test("a failed market read never blocks lines: pacing falls back to every game today, inside the budget", async () => {
  const now = at("2026-11-02T15:00:00Z");
  const games = [game("a", now + 2 * H), game("b", now + 12 * H)];
  const { priced, error } = await pricedForPacing(games, async () => { throw new Error("statement timeout"); });
  assert.match(error!, /statement timeout/);
  assert.equal(priced.size, 2);
  // 50 credits, 24 usable refreshes over 12 h = 30 min: paced, not 25-min burn, not blocked.
  assert.equal(linesInterval({ now, games, priced, cap: 50, reserved: 0 }), 30 * 60000);
});

test("zero or one refresh left: slow to the ceiling rather than spend the last credits early", () => {
  const now = at("2026-11-02T15:00:00Z");
  const games = [game("x", now + 10 * H)];
  const priced = new Set(["x"]);
  // 4 credits left -> 2 refreshes -> 1 after the one kept in hand: 10 h / 1, clamped to 3 h.
  assert.equal(linesInterval({ now, games, priced, cap: 50, reserved: 46 }), MAX_INTERVAL);
  // 2 credits left -> 1 refresh -> 0 usable (kept in hand) -> ceiling.
  assert.equal(linesInterval({ now, games, priced, cap: 50, reserved: 48 }), MAX_INTERVAL);
  // Over-reserved (failed paid requests still consume reservations) never goes negative.
  assert.equal(linesInterval({ now, games, priced, cap: 50, reserved: 60 }), MAX_INTERVAL);
});

test("ET reset and DST: day end and reservation day follow New York on both switch days", () => {
  // DST ends Sun 2026-11-01 (25-hour day); begins Sun 2026-03-08 (23-hour day).
  assert.equal(new Date(etDayEnd(at("2026-11-01T12:00:00Z"))).toISOString(), "2026-11-02T05:00:00.000Z");
  assert.equal(new Date(etDayEnd(at("2026-03-08T12:00:00Z"))).toISOString(), "2026-03-09T04:00:00.000Z");
  // 11:30 PM ET on Nov 2 is still Nov 2's budget; 12:30 AM ET Nov 3 starts fresh.
  assert.equal(reservedToday({ credit_day: "2026-11-02", daily_reserved: 40 }, at("2026-11-03T04:30:00Z")), 40);
  assert.equal(reservedToday({ credit_day: "2026-11-02", daily_reserved: 40 }, at("2026-11-03T05:30:00Z")), 0);
});

test("a game priced later in the day pulls the pace in as soon as it is seen", async () => {
  const now = at("2026-11-02T15:00:00Z");
  const games = [game("early", now + 2 * H), game("late", now + 12 * H)];
  let marketed = new Set(["early"]);
  const probe = async (ids: string[]) => ids.find((id) => marketed.has(id)) ?? null;
  const before = linesInterval({ now, games, priced: (await pricedForPacing(games, probe)).priced, cap: 50, reserved: 0 });
  assert.equal(before, MIN_INTERVAL); // only a near game priced: 2 h / 24 -> floor
  marketed = new Set(["early", "late"]);
  const after = linesInterval({ now, games, priced: (await pricedForPacing(games, probe)).priced, cap: 50, reserved: 0 });
  assert.equal(after, 30 * 60000); // now paced to the 12 h horizon
});

test("refreshes never exceed the cap however the clock runs", () => {
  const start = at("2026-11-02T05:00:00Z");
  const games = Array.from({ length: 40 }, (_, i) => game(String(i), start + (i + 1) * 0.5 * H));
  const priced = new Set(games.map((g) => g.id));
  let reserved = 0, last: number | null = null, refreshes = 0;
  for (let now = start; now < start + 24 * H; now += 60000) {
    const iv = linesInterval({ now, games, priced, cap: 50, reserved });
    if (last !== null && now - last < iv) continue;
    if (reserved + 2 > 50) continue;
    reserved += 2; last = now; refreshes++;
  }
  assert.ok(refreshes <= 25 && reserved <= 50);
});

test("next ET midnight before a DST switch uses the offset at that midnight (Elo/Codex regressions)", () => {
  // Before spring-forward: 1:30 AM EST on Mar 8; the next midnight is in EDT.
  assert.equal(new Date(etDayEnd(at("2026-03-08T06:30:00Z"))).toISOString(), "2026-03-09T04:00:00.000Z");
  // Before fall-back: 12:30 AM EDT on Nov 1; the next midnight is in EST.
  assert.equal(new Date(etDayEnd(at("2026-11-01T04:30:00Z"))).toISOString(), "2026-11-02T05:00:00.000Z");
});

test("every half hour of 2026: the result is 00:00 New York time on the next ET date", () => {
  const et = (t: number) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(t));
  const nextDate = (t: number) => {
    const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(t)).split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  };
  for (let t = at("2026-01-01T00:00:00Z"); t < at("2027-01-01T00:00:00Z"); t += 30 * 60000) {
    const end = etDayEnd(t);
    assert.ok(end > t && end - t <= 25 * H, `range at ${new Date(t).toISOString()}`);
    assert.equal(et(end), `${nextDate(t)}, 00:00`, `midnight at ${new Date(t).toISOString()}`);
  }
});

test("NCAAB totals spend refreshes, not credits: three markets per refresh inside the same 50-credit day", () => {
  assert.equal(MARKETS.ncaab, "h2h,spreads,totals");
  assert.equal(COST.ncaab, MARKETS.ncaab.split(",").length);
  assert.equal(COST.nhl, MARKETS.nhl.split(",").length);
  assert.equal(DAILY_CAP.ncaab, 50);
  const now = Date.parse("2026-12-08T17:00:00Z");
  const games = [game("x", now + 8 * H)];
  const two = linesInterval({ now, games, priced: new Set(["x"]), cap: 50, reserved: 0, cost: 2 });
  const three = linesInterval({ now, games, priced: new Set(["x"]), cap: 50, reserved: 0, cost: COST.ncaab });
  assert.ok(three > two);
});

// Mike, Dec 9: at 6 am ET the NHL goal scorer board was empty because props only loaded from six
// hours before puck drop. One morning pull now lands inside 14 hours; the evening cadence is unchanged.
test("NHL props get one morning pull, then the pre-game cadence", () => {
  const H = 3600000;
  const start = Date.parse("2026-12-10T00:00:00Z"); // 7 pm ET
  assert.equal(nhlPropsDue(start, start - 15 * H, null), false, "too early");
  assert.equal(nhlPropsDue(start, start - 13 * H, null), true, "morning pull");
  const morning = start - 13 * H;
  assert.equal(nhlPropsDue(start, start - 10 * H, morning), false, "one morning pull only");
  assert.equal(nhlPropsDue(start, start - 9 * H, morning), true, "midday pull at 9 hours");
  const midday = start - 9 * H;
  assert.equal(nhlPropsDue(start, start - 8 * H, midday), false, "one midday pull only");
  assert.equal(nhlPropsDue(start, start - 7 * H, start - 8 * H), false, "first pulled inside 9 hours: no extra midday pull");
  assert.equal(nhlPropsDue(start, start - 6 * H + 1, midday), true, "6-hour window opens");
  assert.equal(nhlPropsDue(start, start - 5 * H, start - 6 * H), false, "2 hours apart");
  assert.equal(nhlPropsDue(start, start - 4 * H, start - 6 * H), true);
  assert.equal(nhlPropsDue(start, start - H, start - H - 20 * 60000), false, "25 minutes apart");
  assert.equal(nhlPropsDue(start, start - H, start - H - 26 * 60000), true);
  assert.equal(nhlPropsDue(start, start - 3 * H, null), true, "never pulled");
  assert.equal(nhlPropsDue(start, start + 60000, null), false, "after puck drop");
  assert.equal(nhlPropsDue(NaN, start, null), false);
});

// ---- NHL credit day (Mike, Dec 11) ----

test("NHL's 300 credits split 60 lines and 240 props", async () => {
  const { LINES_CAP, PROP_CAP, PROP_COST, PROP_MARKETS } = await import("../supabase/functions/sports-sync/cadence.ts");
  assert.equal(LINES_CAP.nhl + PROP_CAP.nhl, DAILY_CAP.nhl);
  assert.equal(PROP_COST.nhl, PROP_MARKETS.nhl.split(",").length, "one credit per market");
  assert.ok(PROP_COST.nhl <= 3, "sports_reserve_credits refuses more than 3 per call");
});

test("NHL early pulls give way so every game keeps its final two hours", async () => {
  const { nhlFinalNeed, nhlPullAffordable, PROP_CAP } = await import("../supabase/functions/sports-sync/cadence.ts");
  const now = at("2026-12-12T15:00:00Z"); // 10 am ET
  const sevenPm = at("2026-12-13T00:00:00Z");
  const thirteen = Array.from({ length: 13 }, () => sevenPm);
  assert.equal(nhlFinalNeed(thirteen, now, 3), 13 * 4 * 3);
  // Tomorrow's games are not today's need.
  assert.equal(nhlFinalNeed([at("2026-12-14T00:00:00Z")], now, 3), 0);
  // Inside 2 hours, only the pulls left count (every 30 minutes on the cron).
  assert.equal(nhlFinalNeed([now + 50 * 60000], now, 3), 2 * 3);
  const base = { now, cost: 3, cap: PROP_CAP.nhl, starts: thirteen };
  // A quiet morning: early pulls go ahead.
  assert.equal(nhlPullAffordable({ ...base, start: sevenPm, spent: 0 }), true);
  // 13 games x 12 final credits = 156; with 84 already spent an early pull would eat into them.
  assert.equal(nhlPullAffordable({ ...base, start: sevenPm, spent: 84 }), false);
  assert.equal(nhlPullAffordable({ ...base, start: sevenPm, spent: 81 }), true);
  // A final-window pull only needs the budget itself.
  const late = { ...base, now: sevenPm - 90 * 60000 };
  assert.equal(nhlPullAffordable({ ...late, start: sevenPm, spent: 230 }), true);
  assert.equal(nhlPullAffordable({ ...late, start: sevenPm, spent: 238 }), false);
});

test("a full 13-game slate keeps current prices in every final window", async () => {
  const { nhlPropsDue, nhlPullAffordable, PROP_CAP, PROP_COST } = await import("../supabase/functions/sports-sync/cadence.ts");
  const day = at("2026-12-12T05:00:00Z"); // midnight ET
  const starts = [
    ...Array(4).fill(at("2026-12-12T20:00:00Z")), // 3 pm
    ...Array(6).fill(at("2026-12-13T00:00:00Z")), // 7 pm
    ...Array(3).fill(at("2026-12-13T03:00:00Z")), // 10 pm
  ];
  const last: (number | null)[] = starts.map(() => null);
  const finalPulls = starts.map(() => 0);
  let spent = 0;
  for (let t = day + 8 * 60000; t < day + 24 * H; t += 15 * 60000) {
    let checked = 0;
    for (let i = 0; i < starts.length; i++) {
      if (!nhlPropsDue(starts[i], t, last[i])) continue;
      if (checked++ >= 8) break;
      if (!nhlPullAffordable({ start: starts[i], now: t, cost: PROP_COST.nhl, spent, cap: PROP_CAP.nhl, starts })) {
        checked--;
        continue;
      }
      spent += PROP_COST.nhl;
      last[i] = t;
      if (starts[i] - t <= 2 * H) finalPulls[i]++;
    }
  }
  assert.ok(spent <= PROP_CAP.nhl, `spent ${spent}`);
  for (const [i, n] of finalPulls.entries()) assert.ok(n >= 4, `game ${i} had ${n} final-window pulls`);
  // The last pull before every puck drop is inside 30 minutes of it.
  for (const [i, l] of last.entries()) assert.ok(starts[i] - (l as number) <= 30 * 60000, `game ${i}`);
});
