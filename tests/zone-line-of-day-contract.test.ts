import assert from "node:assert/strict";
import { test } from "node:test";
import { parseQualifiedLine,sameQualifiedLine } from "../src/lib/zone-line-of-day-contract";
const now=Date.parse("2026-12-29T15:00:00Z");
const iso=(n:number)=>new Date(now+n).toISOString();
const valid={id:"fixture-selected",sport:"nhl",eventId:"fixture-event",matchup:"Fixture Away @ Fixture Home",market:"Moneyline",selectionLabel:"Fixture Home",side:"home",threshold:null,americanPrice:-115,book:"FanDuel",quotedAt:iso(-60000),expiresAt:iso(60000),startAt:iso(3600000),reasoning:"Synthetic test fixture only",gamblyText:"NHL: Fixture Home moneyline (Fixture Away @ Fixture Home, Dec 29, 2026 ET)"};
test("qualified UI contract accepts only a current exact moneyline shape",()=>{
  const a=parseQualifiedLine(valid,now);assert.ok(a);assert.equal(a.selectionLabel,"Fixture Home");assert.equal(a.americanPrice,-115);assert.equal(a.book,"FanDuel");
  const b=parseQualifiedLine({...valid,americanPrice:-116},now);assert.ok(b);assert.equal(sameQualifiedLine(a,b),false);
  assert.equal(sameQualifiedLine(a,parseQualifiedLine(valid,now)!),true);
});
test("malformed, missing, expired, future and unsupported lines never render a side or CTA",()=>{
  for(const raw of [null,{},...[
    {side:"draw"},{sport:"nba"},{sport:"mlb"},{market:"Spread"},{threshold:3.5},{book:"Mock"},{americanPrice:-99},{americanPrice:0},
    {quotedAt:iso(1)},{expiresAt:iso(-1)},{startAt:iso(-1)},{expiresAt:iso(3600001)},{startAt:iso(24*3600000)},
    {selectionLabel:""},{gamblyText:"Bad\nselection"},{eventId:""},{reasoning:""}
  ].map(p=>({...valid,...p}))])assert.equal(parseQualifiedLine(raw,now),null);
});
