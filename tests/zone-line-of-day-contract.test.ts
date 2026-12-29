import assert from "node:assert/strict";
import { test } from "node:test";
import { parseQualifiedLine,sameQualifiedLine,lineSelectionLabel,canTransferQualifiedLine } from "../src/lib/zone-line-of-day-contract";
const now=Date.parse("2026-12-29T15:00:00Z");
const iso=(n:number)=>new Date(now+n).toISOString();
const valid={id:"fixture-selected",sport:"nhl",eventId:"fixture-event",matchup:"Fixture Away @ Fixture Home",market:"Moneyline",selectionLabel:"Fixture Home",side:"home",threshold:null,americanPrice:-115,book:"FanDuel",quotedAt:iso(-60000),expiresAt:iso(60000),startAt:iso(3600000),reasoning:"Synthetic test fixture only",gamblyText:"NHL: Fixture Home moneyline (Fixture Away @ Fixture Home, Dec 29, 2026 ET)"};
test("qualified UI contract accepts only a current exact moneyline shape",()=>{
  const a=parseQualifiedLine(valid,now);assert.ok(a);assert.equal(a.selectionLabel,"Fixture Home");assert.equal(a.americanPrice,-115);assert.equal(a.book,"FanDuel");assert.equal(lineSelectionLabel(a),"Fixture Home Moneyline");assert.equal(canTransferQualifiedLine(a,now),true);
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

const prop={
  ...valid,id:"fixture-nba-player",sport:"nba",market:"Rebounds",athleteId:"1234567",team:"ORL",
  selectionLabel:"Fixture Guard",side:"under",threshold:3.5,americanPrice:-108,
  quotedAt:iso(-60000),quoteExpiresAt:iso(30000),expiresAt:iso(60000),
  transferEligible:true,quoteStatus:"reviewed-last-seen",availabilityLabel:"Availability reviewed; lineup unconfirmed",
  gamblyText:"NBA: Fixture Guard Under 3.5 rebounds (Fixture Away @ Fixture Home, Dec 29, 2026 ET)"
};
test("NBA prop displays name, exact Under and threshold; only fresh source-matched copy may transfer",()=>{
  const a=parseQualifiedLine(prop,now);assert.ok(a);assert.equal(a.sport,"nba");
  assert.equal(lineSelectionLabel(a),"Fixture Guard Under 3.5 Rebounds");
  assert.equal(canTransferQualifiedLine(a,now),true);
  assert.equal(canTransferQualifiedLine(a,now+30001),false);
  assert.ok(parseQualifiedLine(prop,now+30001),"separate editorial display still valid after quote expires");
  assert.equal(parseQualifiedLine(prop,now+60001),null,"display expiry removes editorial");
  const stale=parseQualifiedLine({...prop,quotedAt:iso(-3600000),quoteExpiresAt:iso(-1800000),transferEligible:false,gamblyText:null},now);
  assert.ok(stale);assert.equal(lineSelectionLabel(stale),"Fixture Guard Under 3.5 Rebounds");
  assert.equal(canTransferQualifiedLine(stale,now),false);assert.equal(stale.gamblyText,null);
  assert.equal(sameQualifiedLine(a,stale),false);
  const moved=parseQualifiedLine({...prop,quoteStatus:"review-required",transferEligible:false,gamblyText:null},now);assert.ok(moved);assert.equal(canTransferQualifiedLine(moved,now),false);assert.equal(moved.americanPrice,-108);
});
test("NBA prop rejects mismatched identity, market, threshold, availability, transfer and noncanonical copy",()=>{
  for(const change of [
    {athleteId:""},{athleteId:"name"},{team:"orl"},{market:"Points"},{side:"home"},{threshold:3},{threshold:0},{threshold:NaN},
    {availabilityLabel:"Active"},{quoteStatus:"latest"},{quoteStatus:"review-required"},{quoteExpiresAt:iso(60001)},{quoteExpiresAt:iso(-60001)},
    {transferEligible:"true"},{transferEligible:false},{gamblyText:null},
    {gamblyText:prop.gamblyText.replace("Under","Over")},{gamblyText:prop.gamblyText.replace("3.5","4.5")},
    {gamblyText:prop.gamblyText.replace("Fixture Guard","Other Guard")},{gamblyText:prop.gamblyText.replace("Fixture Home","Unknown")},
    {expiresAt:iso(-1)}
  ])assert.equal(parseQualifiedLine({...prop,...change},now),null);
});
