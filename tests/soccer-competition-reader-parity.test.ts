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
