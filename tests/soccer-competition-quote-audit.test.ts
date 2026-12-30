import test from "node:test";
import assert from "node:assert/strict";
import { competitionQuoteAudit } from "../supabase/functions/competition-sync/quote-audit";
const market = "player_shots_on_target";
const event = (outcomes: unknown[])=>({bookmakers:[{key:"fanduel",markets:[{key:market,last_update:"2026-12-30T14:00:00Z",outcomes}]}]});
const row = (e: unknown, accepted: unknown[] = []) => competitionQuoteAudit(e,[{book:"FanDuel",market,outcomes:accepted}],[market]).find(x=>x.book==="FanDuel")!;
test("empty upstream, missing event/book/market and normalizer rejection are distinct",()=>{
  assert.equal(row(null).state,"event_absent");
  assert.equal(row({bookmakers:[]}).state,"book_absent");
  assert.equal(row({bookmakers:[{key:"fanduel",markets:[]}]}).state,"market_absent");
  const empty=row(event([]));
  assert.equal(empty.state,"empty_outcomes");
  assert.equal(empty.raw,0);
  const unmapped=row(event([{description:"Synthetic Player",name:"Over",price:12,point:1.5}]));
  assert.equal(unmapped.state,"reported");
  assert.equal(unmapped.raw,1);
  assert.equal(unmapped.accepted,0);
  assert.equal(unmapped.normalizerRejected,1);
  assert.equal(unmapped.prefilterRejected,0);
  const good=row(event([{description:"Synthetic Player",name:"Over",price:-120,point:1.5}]),[{}]);
  assert.equal(good.accepted,1);
  assert.equal(good.normalizerRejected,0);
  const suspended=row(event([{description:"Synthetic Player",suspended_at:"2026-12-30T14:00:00Z"}]));
  assert.equal(suspended.prefilterRejected,1);
  assert.equal(suspended.normalizerRejected,0);
  assert.equal(suspended.providerMarketAt,"2026-12-30T14:00:00.000Z");
  assert.equal(JSON.stringify(suspended).includes("Synthetic Player"),false);
});

import { competitionAuditEnabled } from "../supabase/functions/competition-sync/quote-audit";
test("diagnostics fail closed unless explicitly enabled for a bounded UTC window",()=>{
  const now=Date.parse("2026-12-30T14:00:00Z");
  assert.equal(competitionAuditEnabled(undefined,now),false);
  assert.equal(competitionAuditEnabled("true",now),false);
  assert.equal(competitionAuditEnabled("2026-12-30T14:00:00Z",now),false);
  assert.equal(competitionAuditEnabled("2026-12-31T14:00:01Z",now),false);
  assert.equal(competitionAuditEnabled("2026-12-30T15:00:00Z",now),true);
  assert.equal(competitionAuditEnabled("2026-12-30T15:00:00Z",now+3600000),false);
});
