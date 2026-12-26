import test from "node:test";
import assert from "node:assert/strict";
import { nbaInjuryEvidence } from "../src/lib/nba-injury-evidence";
import { latestNbaObservations, type NbaObservation } from "../src/lib/nba-board";

const now = Date.parse("2026-12-26T18:00:00Z");
const game = { id: "g1", away_team: "Minnesota Timberwolves", home_team: "Golden State Warriors", away_abbreviation: "MIN", home_abbreviation: "GS" };
const row = (id: string, status: string, hour: number, receipt = hour, extra: Record<string, unknown> = {}, fixture = game.id): NbaObservation => ({
  id, game_id: fixture, kind: "injury", provider: "ESPN NBA injuries", source: "https://www.espn.com/nba/injuries",
  observed_at: `2026-12-26T${String(hour).padStart(2,"0")}:00:00Z`,
  recorded_at: `2026-12-26T${String(receipt).padStart(2,"0")}:00:00Z`,
  payload: { team: game.away_team, player: "Sample Player", status, athlete_id: "100", ...extra },
});
test("source revisions: Q → Out, delayed older receipt cannot overwrite, explicit Available is retained", () => {
  const q = row("1","Questionable",10,16), out = row("2","Out",12,13);
  assert.equal(latestNbaObservations([q,out])[0].payload.status,"Questionable"); // prior reader red control
  assert.equal(nbaInjuryEvidence([q,out],game,now).rows[0].row.payload.status,"Out");
  assert.equal(nbaInjuryEvidence([q,out,row("3","Available",14,15)],game,now).rows[0].row.payload.status,"Available");
});
test("no cross-fixture, cross-team or same-name athlete merging; name-only stays marked", () => {
  const reports = nbaInjuryEvidence([
    row("1","Out",10), row("2","Questionable",11,11,{athlete_id:"101"}),
    row("3","Available",12,12,{athlete_id:null}), row("4","Available",13,13,{},"tomorrow"),
    row("5","Available",14,14,{team:"Boston Celtics"}),
  ],game,now);
  assert.equal(reports.rows.length,3);
  assert.equal(reports.unresolved,1);
  assert.equal(reports.rows[0].identity,"name-only");
  assert.deepEqual(reports.rows.map(r=>r.row.id),["3","2","1"]);
});
test("invalid source clocks and missing source cannot assert availability", () => {
  const reports = nbaInjuryEvidence([
    row("1","Out",10), {...row("2","Available",11), observed_at:null},
    row("3","Available",19), row("4","Available",14,13),
    {...row("5","Available",12),source:""},
  ],game,now);
  assert.equal(reports.unresolved,4);
  assert.equal(reports.rows[0].row.payload.status,"Out");
  assert.deepEqual(nbaInjuryEvidence([],game,now),{rows:[],unresolved:0});
});
test("same-time disagreement remains unknown regardless of receipt/order and clears only on newer source report", () => {
  const a = row("1","Out",10,11), b = row("2","Available",10,12);
  assert.equal(nbaInjuryEvidence([a,b],game,now).rows[0].conflict,true);
  assert.equal(nbaInjuryEvidence([b,a],game,now).rows[0].conflict,true);
  assert.equal(nbaInjuryEvidence([a,b,row("3","Out",13)],game,now).rows[0].conflict,false);
});

test("nullable abbreviations preserve full-name reports without admitting an unknown team", () => {
  const unknown = { ...game, away_abbreviation: null, home_abbreviation: null };
  const result = nbaInjuryEvidence([row("1", "Out", 10), row("2", "Available", 11, 11, {team: "MIN"})], unknown, now);
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].row.payload.status, "Out");
  assert.equal(result.unresolved, 1);
});
