import test from "node:test";
import assert from "node:assert/strict";
import { marketContext } from "../scripts/research-board/market-context";
import type { Observation } from "../supabase/functions/result-sync/prices";

const at = Date.parse("2026-12-24T20:00:00Z");
const kickoff = "2026-12-25T01:15:00Z";
const c = {game_id:"game", player:"Test Receiver", metric:"receiving_yards", operator:"gte", threshold:25} as const;
const current = "2026-12-24T19:00:00Z";
const prior = "2026-12-24T18:00:00Z";
const own = {book:"FanDuel",price:-200,point:24.5,observed_at:current};
const snap = (time: string, price: number, market="player_reception_yds_alternate", point=24.5, book="FanDuel", side="Over"): Observation =>
  ({game_id:"game",observed_at:time,payload:{book,market,outcomes:[{name:side,description:"Test Receiver",point,price}]}});
const latest = snap(current,-200);
const earlier = snap(prior,-150);
test("same-line price movement carries two observation times, not an EV", () => {
  const read = marketContext(c,own,[latest,earlier],at,kickoff);
  assert.equal(read?.direction,"shortened");
  assert.equal(read?.breakEvenChangePoints,6.67);
  assert.equal(read?.priorAt,new Date(prior).toISOString());
  assert.equal(read?.observedAt,current);
  assert.equal(marketContext(c,own,[latest,snap(prior,-250)],at,kickoff)?.direction,"lengthened");
  assert.equal(marketContext(c,own,[latest,snap(prior,-200)],at,kickoff)?.direction,"unchanged");
});
test("no comparison for different point, market, book, side, game or stale observation", () => {
  for (const bad of [
    snap(prior,-150,"player_reception_yds"),
    snap(prior,-150,"player_reception_yds_alternate",25.5),
    snap(prior,-150,"player_reception_yds_alternate",24.5,"DraftKings"),
    snap(prior,-150,"player_reception_yds_alternate",24.5,"FanDuel","Under"),
    {...earlier,game_id:"other"},
    snap("2026-12-24T12:00:00Z",-150),
  ]) assert.equal(marketContext(c,own,[latest,bad],at,kickoff),null);
});
test("withdrawals, conflicting duplicate-time prices, ambiguous market and future data cannot imply movement", () => {
  const withdrawn = {...snap("2026-12-24T18:30:00Z",-180),payload:{...latest.payload,outcomes:[]}};
  for(const bad of [
    [latest,earlier,withdrawn],
    [latest,earlier,snap(prior,-175)],
    [latest,earlier,snap(current,-190)],
    [latest,earlier,snap(current,-200,"player_reception_yds")],
  ]) assert.equal(marketContext(c,own,bad,at,kickoff),null);
  assert.deepEqual(marketContext(c,own,[latest,earlier,snap("2026-12-24T21:00:00Z",-250)],at,kickoff),marketContext(c,own,[latest,earlier],at,kickoff));
  assert.equal(marketContext(c,own,[latest,earlier],at,"2026-12-24T18:30:00Z"),null);
});
