import { test } from "node:test";
import assert from "node:assert/strict";
import {
  nflWeekScoreWindow,
  parseNflWeekFinals,
  parseNflWeekCoverage, isNflWeekCoverage, mergeNflWeekCoverage, nflWeekHeld, nflDeskStripScore,
  nflDeskScore,
  exactNflScore,
  nflWeekDates,
  fetchNflWeekFinals,
} from "../src/lib/nfl-week-scores";
import type { MatchupGame } from "../src/lib/matchups";
const now = Date.parse("2026-12-26T16:00:00Z");
const date = "2026-12-25T01:15:00Z";
const id = "401873140";
const away = "Houston Texans",
  home = "Philadelphia Eagles";
const fixture = (
  status = "STATUS_FINAL",
  completed = true,
  kickoff = date,
  eventId = id,
) => ({
  id: eventId,
  date: kickoff,
  status: {
    type: { state: "post", name: status, completed, shortDetail: "Final" },
  },
  competitions: [
    {
      id: eventId,
      date: kickoff,
      competitors: [
        {
          homeAway: "away",
          score: "17",
          team: { displayName: away, abbreviation: "HOU" },
        },
        {
          homeAway: "home",
          score: "13",
          team: { displayName: home, abbreviation: "PHI" },
        },
      ],
    },
  ],
});
const game = {
  id: "db-id",
  provider_id: id,
  kickoff: date,
  away_team: away,
  home_team: home,
} as MatchupGame;

test("the week is Eastern Tuesday noon through now, not today's date", () => {
  assert.equal(nflWeekScoreWindow(now).dates, "20261222-20261226");
  assert.equal(
    nflWeekScoreWindow(now).from,
    Date.parse("2026-12-22T17:00:00Z"),
  );
  assert.equal(
    nflWeekScoreWindow(Date.parse("2026-12-22T16:59Z")).dates,
    "20261215-20261222",
  );
});
test("dated public result supports HOU-PHI after Thursday, without private odds", () => {
  // Synthetic ESPN-shaped test using independently verified event and final.
  const rows = parseNflWeekFinals({ events: [fixture()] }, now);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].away.score, 17);
  assert.equal(rows[0].home.score, 13);
  assert.deepEqual(nflDeskScore(game, rows, [], undefined, now), rows[0]);
  assert.equal(
    exactNflScore({ ...game, provider_id: "123" }, rows, now),
    undefined,
  );
  assert.equal(
    exactNflScore({ ...game, kickoff: "2026-12-26T01:15:00Z" }, rows, now),
    undefined,
  );
  assert.equal(
    exactNflScore({ ...game, away_team: home }, rows, now),
    undefined,
  );
  // Actual guest projection omits provider_id; exact public team+tip identity is required.
  const guest = { ...game, provider_id: undefined };
  assert.deepEqual(exactNflScore(guest, rows, now), rows[0]);
  assert.equal(
    exactNflScore({ ...guest, kickoff: "2026-12-25T01:20:00Z" }, rows, now),
    undefined,
  );
  assert.equal(
    exactNflScore(guest, [...rows, { ...rows[0], id: "999" }], now),
    undefined,
  );
});
test("cancellation, false completion, conflicting duplicate IDs, previous week, future and missing identity are held", () => {
  for (const e of [
    fixture("STATUS_CANCELED"),
    fixture("STATUS_FINAL", false),
    fixture("STATUS_FINAL", true, "2026-12-20T17:00Z"),
    fixture("STATUS_FINAL", true, "2026-12-27T17:00Z"),
  ])
    assert.deepEqual(parseNflWeekFinals({ events: [e] }, now), []);
  const first = fixture(),
    second = fixture();
  second.competitions[0].competitors[0].score = "21";
  assert.deepEqual(parseNflWeekFinals({ events: [first, second] }, now), []);
  const wrong = fixture();
  wrong.competitions[0].id = "999";
  assert.deepEqual(parseNflWeekFinals({ events: [wrong] }, now), []);
  const missing = fixture();
  missing.competitions[0].competitors[0].score = "";
  assert.deepEqual(parseNflWeekFinals({ events: [missing] }, now), []);
  assert.throws(() => parseNflWeekFinals({ error: "timeout" }, now));
});
test("verified stored correction wins over dated feed; ordinary scoreboard final cannot authorize a result", () => {
  const rows = parseNflWeekFinals({ events: [fixture()] }, now);
  const corrected = { ...rows[0], away: { ...rows[0].away, score: 20 } };
  assert.equal(nflDeskScore(game, rows, [], corrected, now)?.away.score, 20);
  assert.equal(nflDeskScore(game, [], rows, undefined, now), undefined);
  assert.equal(
    nflDeskScore(game, [], [{ ...rows[0], state: "in" }], undefined, now)
      ?.state,
    "in",
  );
});

test("competing terminal status and blocked stored evidence never fall back", () => {
  const e = fixture();
  const conflict = {...e, competitions: e.competitions.map(c => ({...c, status: {type: {...e.status.type, name: "STATUS_CANCELED"}}}))};
  assert.deepEqual(parseNflWeekFinals({events:[conflict]}, now), []);
  const rows = parseNflWeekFinals({events:[e]}, now);
  assert.equal(nflDeskScore(game, rows, [{...rows[0], state:"in"}], undefined, now, true), undefined);
});
test("single-day scoreboard reads cover the Eastern week and fail as a unit", async () => {
  const original = globalThis.fetch;
  const days: string[] = [];
  let fail = false;
  globalThis.fetch = async input => {
    const d = new URL(String(input)).searchParams.get("dates")!;
    days.push(d);
    if (fail && d === "20261224") return new Response(null, {status: 400});
    return Response.json({events: d === "20261224" ? [fixture()] : []});
  };
  try {
    assert.deepEqual(nflWeekDates(now), ["20261222","20261223","20261224","20261225","20261226"]);
    assert.equal((await fetchNflWeekFinals(now)).games.length, 1);
    assert.deepEqual(days.sort(), nflWeekDates(now));
    fail = true;
    await assert.rejects(fetchNflWeekFinals(now), /unavailable/);
  } finally {globalThis.fetch = original;}
});


test("conflicting status, retraction, date disagreement and malformed rows preserve a HOLD", () => {
  const final = parseNflWeekFinals({events:[fixture()]},now)[0];
  const stale = {...final,state:"in" as const,detail:"Q4"};
  const discrepancy = fixture();
  discrepancy.competitions[0].date = "2026-12-25T02:15Z";
  const conflict = fixture();
  const conflicting = {...conflict, competitions: conflict.competitions.map(c => ({...c,status:{type:{...conflict.status.type,name:"STATUS_CANCELED"}}}))};
  for (const e of [discrepancy, conflicting, fixture("STATUS_CANCELED"), {id}]) {
    const coverage = parseNflWeekCoverage({events:[e]},now);
    assert.equal(coverage.games.length,0);
    assert.ok(isNflWeekCoverage(coverage));
    for (const g of [game,{...game,provider_id:undefined}]) {
      assert.ok(nflWeekHeld(g,coverage.holds,[stale],now));
      assert.equal(nflDeskScore(g,[],[stale],undefined,now,false,coverage.holds),undefined);
      assert.equal(nflDeskScore(g,[],[stale],final,now,false,coverage.holds),final);
    }
  }
  const duplicates = parseNflWeekCoverage({events:[fixture(),fixture()]},now);
  assert.ok(nflWeekHeld(game,duplicates.holds,[stale],now));
  assert.throws(()=>parseNflWeekCoverage({events:[null]},now),/Unidentifiable/);
  assert.equal(isNflWeekCoverage({games:[null],holds:[]}),false);
  assert.equal(isNflWeekCoverage({games:[],holds:[null]}),false);
  assert.equal(isNflWeekCoverage({games:[]}),false);
  const inProgress = {...fixture(),status:{type:{state:"in",name:"STATUS_IN_PROGRESS",completed:false}}};
  assert.deepEqual(parseNflWeekCoverage({events:[inProgress]},now),{games:[],holds:[]});
});

test("a missing prior final or hold stays held until an explicit verified final returns", () => {
  const verified = parseNflWeekCoverage({events:[fixture()]},now);
  const empty = {games:[],holds:[]};
  const held = mergeNflWeekCoverage(verified,empty);
  assert.ok(nflWeekHeld({...game,provider_id:undefined},held.holds,[],now));
  assert.deepEqual(mergeNflWeekCoverage(held,empty),held);
  assert.deepEqual(mergeNflWeekCoverage(held,verified),verified);
  const other = {...game,provider_id:"123",away_team:"Other Away",home_team:"Other Home"};
  assert.equal(nflWeekHeld(other,held.holds,[],now),false);
});


test("the generic strip cannot contradict a canonical final or held game", () => {
  const final = parseNflWeekFinals({events:[fixture()]},now)[0];
  const correction = {...final, away:{...final.away, score:20}};
  const staleLive = {...final,state:"in" as const};
  const desk = [{game,blocked:false,score:correction}];
  assert.equal(nflDeskStripScore(final,[],desk,now),false);
  assert.equal(nflDeskStripScore(staleLive,[],desk,now),false);
  assert.equal(nflDeskStripScore(final,[],[{game,blocked:true}],now),false);
  assert.equal(nflDeskStripScore({...staleLive,id:"999",away:{...staleLive.away,name:"Other Away"}},[],desk,now),true);
});
