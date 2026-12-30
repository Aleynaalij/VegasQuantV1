import test from "node:test";
import assert from "node:assert/strict";
import { boundPrices } from "../src/lib/competition-prices";
import type { SportGame } from "../src/lib/sport-contract";
import type { Binding } from "../src/lib/competition-prices";

test("competition price binding allows equivalent ISO kickoff only, not a different event/time/team", () => {
  const now = Date.parse("2026-12-30T14:00:00Z");
  const event = "401885356";
  const id = "por.1:" + event;
  const game = {
    id, provider_id: event, sport: "soccer", start_time: "2026-12-30T20:15:00.000Z",
    status: "STATUS_SCHEDULED", completed: false,
    start_time_tbd: false, home: {provider_id: "12216"}, away: {provider_id:"21613"},
  } as SportGame;
  const binding: Binding = {id:"12345678-1234-1234-1234-123456789012",game:{...game,start_time:"2026-12-30T20:15:00+00:00"},rows:[]};
  assert.equal(boundPrices("por.1", game, [binding], now)?.match.game.id, binding.id);
  assert.equal(boundPrices("sco.1", game, [binding], now), null);
  assert.equal(boundPrices("por.1", game, [{...binding,game:{...binding.game,start_time:"2026-12-30T20:16:00Z"}}], now), null);
  assert.equal(boundPrices("por.1", game, [{...binding,game:{...binding.game,start_time:"invalid"}}], now), null);
  assert.equal(boundPrices("por.1", game, [{...binding,game:{...binding.game,away:game.home}}], now), null);
  assert.equal(boundPrices("por.1", game, [binding,binding], now), null);
});

import { competitionReportKey, exactCompetitionMatch, exactCompetitionReport } from "../src/lib/competition-report-identity";
import type { CompetitionReport } from "../src/lib/competition-research";
import type { SoccerMatchPage } from "../src/lib/soccer-match";
import { readStats } from "../supabase/functions/competition-sync/stats";

test("report identity rejects a previous fixture, competition, team or kickoff; equivalent UTC accepted", () => {
  const game = {id:"por.1:401885356",provider_id:"401885356",start_time:"2026-12-30T20:15:00Z",home:{provider_id:"12216"},away:{provider_id:"21613"}} as SportGame;
  const report = {id:game.id,start:"2026-12-30T20:15:00.000Z"} as CompetitionReport;
  const match = {league:"por.1",event:game.provider_id,kickoff:report.start,home:{teamId:"12216"},away:{teamId:"21613"}} as SoccerMatchPage;
  assert.equal(exactCompetitionReport(report, game.id, game.start_time), true);
  assert.equal(exactCompetitionReport({...report,id:"por.1:401885357"}, game.id, game.start_time), false);
  assert.equal(exactCompetitionReport({...report,start:"bad"}, game.id, game.start_time), false);
  assert.equal(exactCompetitionMatch(match,"por.1",game), true);
  assert.equal(exactCompetitionMatch(match,"sco.1",game), false);
  assert.equal(exactCompetitionMatch({...match,home:{...match.home,teamId:"999"}}, "por.1",game),false);
  assert.equal(exactCompetitionMatch({...match,kickoff:null}, "por.1",game),false);
  assert.notEqual(competitionReportKey("por.1",game),competitionReportKey("por.1",{...game,away:{...game.away,provider_id:"999"}}));
  assert.notEqual(competitionReportKey("por.1",game),competitionReportKey("sco.1",game));
});
test("goals model shot input rejects null, malformed, contradictory counts; recorded zero on target remains known", () => {
  const complete = {hs:4,as:7,hst:0,ast:2,red:false};
  assert.deepEqual(readStats(complete), complete);
  for (const invalid of [{...complete,hst:null},{...complete,hst:-1},{...complete,hst:5}, {...complete,hst:"0"}, null]) {
    const result=readStats(invalid);
    assert.equal(result.hs,null);
    assert.equal(result.hst,null);
  }
});

import { createCompetitionReportReadGate } from "../src/lib/competition-report-identity";
test("auth change aborts old account read, next read can succeed, cleanup cancels delayed refresh", () => {
  const gate = createCompetitionReportReadGate();
  const a = gate.begin();
  assert.equal(a.current(),true);
  gate.invalidate();
  assert.equal(a.current(),false);
  assert.equal(a.request.signal.aborted,true);
  const b = gate.begin();
  assert.equal(b.current(),true);
  assert.equal(a.current(),false);
  const c = gate.begin();
  assert.equal(b.current(),false);
  assert.equal(c.current(),true);
  gate.stop();
  assert.equal(c.current(),false);
  assert.equal(gate.begin().current(),false);
});

import { refreshingCompetitionReportStatus } from "../src/lib/competition-report-identity";
test("ordinary same-key refresh does not flicker; auth reset and changed fixture remain loading",()=>{
  const ready={key:"old",state:"ready"};
  assert.equal(refreshingCompetitionReportStatus(ready,"old"),ready);
  assert.deepEqual(refreshingCompetitionReportStatus(ready,"new"),{key:"new",state:"loading"});
  assert.deepEqual(refreshingCompetitionReportStatus({key:"old",state:"loading"},"old"),{key:"old",state:"loading"});
});
