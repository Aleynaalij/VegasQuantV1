// Pure research identity extraction from #569, 730c53eda0bdf0f3f6d3ebac5b300e728360f7fb.
// No reviewer, signing, gate activation or publication logic.
import { createHash } from "node:crypto";
export type Pick = {
  candidateId: string; sport: string; fixtureId: string; subjectId: string;
  market: string; period: string; side: string; line: string;
  book: string; americanOdds: number; quoteObservedAt: string;
  startsAt: string; availabilityVerifiedAt: string;
};
type Json = null | boolean | string | number | Json[] | { [key:string]:Json };
export type Row = { [key:string]:Json };
function canonical(value: Json):string {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") { if (!Number.isFinite(value)) throw Error("nonfinite"); return JSON.stringify(value); }
  if (Array.isArray(value)) return "["+value.map(canonical).join(",")+"]";
  if (typeof value !== "object" || Object.getPrototypeOf(value)!==Object.prototype) throw Error("invalid json");
  return "{"+Object.keys(value).sort().map(k=>JSON.stringify(k)+":"+canonical(value[k])).join(",")+"}";
}
const hash=(v:Json)=>createHash("sha256").update(canonical(v)).digest("hex");
const text=(v:Json|undefined)=>{if(typeof v!=="string"||!v.trim()||v!==v.trim())throw Error("identity");return v};
const moment=(v:Json|undefined)=>{const n=Date.parse(text(v));if(!Number.isFinite(n))throw Error("time");return n};
const sameTime=(a:Json|undefined,b:string)=>moment(a)===moment(b);
export type Snapshot = {
  fixtureId:string; subjectId:string; playerName:string; matchup:string; market:string; marketLabel:string;
  observationId:string; observationFingerprint:string; book:string; americanOdds:number;
  line:string; providerLine:number; side:"at_least"|"over"|"under"; period:"full";
  quoteObservedAt:string; startsAt:string; availabilityVerifiedAt:string; availabilityConfirmed:boolean;
  // Exact authoritative input, independently read, not caller-derived name-based identity.
  selectionGate?:Row; finalRuleIds?:string[];
};
export type CandidateRelease = { stage_id:string; title:string; expires_at:string; publication_key:string; candidates:Row[] };
export function researchPick(release:CandidateRelease, row:Row, s:Snapshot):Pick {
 if (s.period!=="full"||! /^[a-f0-9]{64}$/.test(s.observationFingerprint)||!s.observationId||!s.subjectId||!s.fixtureId)throw Error("source identity");
 const base={sport:"nfl",fixtureId:s.fixtureId,subjectId:s.subjectId,market:s.market,period:s.period,side:s.side,
 line:s.line,book:s.book,americanOdds:s.americanOdds,quoteObservedAt:new Date(moment(s.quoteObservedAt)).toISOString(),
 startsAt:new Date(moment(s.startsAt)).toISOString(),availabilityVerifiedAt:new Date(moment(s.availabilityVerifiedAt)).toISOString()};
 {
  // Only actual independent priced full-game RESEARCH_BOARD leaves in this rehearsal.
  // Parlay, sleeper, official correction or other special editorial flow must not use it.
  const m=/^Full game · ([1-9][0-9]{0,2})\+ (rushing yards|receiving yards|passing yards|receptions)$/.exec(text(row.market));
  const marketMap:Record<string,string>={"rushing yards":"rushing_yards","receiving yards":"receiving_yards","passing yards":"passing_yards","receptions":"receptions"};
  if(!m||s.market!==marketMap[m[2]]||row.market!==s.marketLabel||s.line!==m[1]||s.providerLine!==Number(m[1])-.5||
   s.side!=="at_least"||row.research!==true||row.analysis_kind!=="RESEARCH_BOARD"||
   row.pick_of_day!==false||row.fun_play!==false||row.parlay===true||row.parlay_group||row.supersedes_release_id||row.original_leg_key||
   row.copy_text!==s.playerName+' '+m[1]+'+ '+m[2]||row.quote!==s.book+' '+String(s.americanOdds)||
   s.americanOdds> -150||s.americanOdds<= -300||row.matchup!==s.matchup||row.name!==s.playerName||row.game_id!==s.fixtureId||row.book!==s.book||s.book!=="FanDuel"||
   row.odds!==s.americanOdds||!sameTime(row.quote_observed_at,s.quoteObservedAt)||!row.research_evidence)
   throw Error("unmatched or unsupported research candidate");
 }
 const reviewScope:Row={stage_id:release.stage_id,title:release.title,expires_at:release.expires_at,publication_key:release.publication_key};
 return {...base,candidateId:hash(["nfl-publisher-fixture/v1","candidate_releases",reviewScope,row,
   s.observationId,s.observationFingerprint,s.selectionGate??null,s.finalRuleIds??null,s.matchup])};
}
const time = (value: string) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) throw Error("timestamp");
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString() !== value.replace(/Z$/, value.includes(".") ? "Z" : ".000Z").replace(/\.(\d{1,2})Z$/, (_, d: string) => "." + d.padEnd(3, "0") + "Z")) throw Error("timestamp");
  return parsed;
};
const atom = (value: string) => {
  if (typeof value !== "string" || !value.length || value !== value.trim() || value.length > 256) throw Error("identity");
  return value;
};
export function fingerprint(pick: Pick): string {
  const { americanOdds, line } = pick;
  if (!Number.isSafeInteger(americanOdds) || Math.abs(americanOdds) < 100) throw Error("price");
  // Canonical decimal (no exponent, leading zero, negative zero, or trailing fractional zeros).
  if (typeof line !== "string" || !/^-?(?:0|[1-9]\d*)(?:\.\d*[1-9])?$/.test(line) || line === "-0") throw Error("line");
  const identity = [pick.candidateId, pick.sport, pick.fixtureId, pick.subjectId, pick.market,
    pick.period, pick.side, line, pick.book].map(atom);
  return createHash("sha256").update(JSON.stringify(["oddsmaker-pick/v1", ...identity,
    americanOdds, time(pick.quoteObservedAt), time(pick.startsAt), time(pick.availabilityVerifiedAt)])).digest("hex");
}
