import type {BoardLeg} from "./select.ts";
import type {Observation} from "../../supabase/functions/result-sync/prices.ts";
import {marketKeys} from "../../supabase/functions/result-sync/prices.ts";
type ExtendedObservation=Observation&{id?:string;fingerprint?:string;provider?:string;recorded_at?:string;payload:Observation["payload"]&{event_id?:string;provider_updated_at?:string}};
export type Release={stage_id:string;title:string;candidates:unknown[];expires_at:string;publication_key:string};
export type AdvisoryCopy={version:"vq-nfl-advisory-copy/v1";sport:"nfl";publicationKey:string;ordinal:number;candidate:unknown;identity:{fixtureId:string;providerGameId:string;playerName:string;subjectVerification:"NAME_ONLY";metric:string;period:"full_game";side:"Over";point:number;book:string;price:number;observedAt:string;expiresAt:string};evaluatedAt:string;classification:"NORMALIZED_STORED_REFERENCE_ONLY";independentMarketCorroboration:false;publisherPermit:false;disposition:"HOLD"|"NOT_EVALUATED";reasons:string[];storedQuotes:unknown[];context:unknown};
export type AdvisorySink=(records:readonly AdvisoryCopy[],signal:AbortSignal)=>Promise<{inserted:number;duplicates:number}>;
export type CopyStatus={state:"OFF"|"RECORDED"|"COPY_FAILED"|"COPY_TIMEOUT_UNKNOWN"|"COPY_INVALID_RESPONSE";inserted:number;duplicates:number;held:number;notEvaluated:number};
const BOOK="FanDuel";
const time=(s:unknown)=>typeof s==="string"?Date.parse(s):NaN;
/** Exact names only; normalized source snapshots are not independent verification
 * or original provider bytes. Existing producer context is useful but never a
 * betting approval. No network or database access in this evaluator. */
export function buildAdvisoryCopies(release:Release,legs:readonly BoardLeg[],observations:readonly ExtendedObservation[],now:number):AdvisoryCopy[]{
 if(!Number.isFinite(now)||legs.length!==release.candidates.length||legs.length<1||legs.length>12)throw Error("ADVISORY_INVENTORY");
 return legs.map((l,ordinal)=>{
  const point=l.threshold-0.5,tip=time(l.game.kickoff),ageLimit=tip-now<=60*60000?5*60000:15*60000,reasons=["IDENTITY_NAME_ONLY","NO_INDEPENDENT_MARKET_SOURCE"];
  if(!Number.isFinite(tip)||tip<=now||!Number.isFinite(point))throw Error("ADVISORY_INVALID_SELECTION");
  const keys=marketKeys(l.metric),groups=new Map<string,ExtendedObservation[]>();
  for(const o of observations){
   const t=time(o.observed_at),book=o.payload?.book,market=o.payload?.market;
   if(o.game_id!==l.game.id||!book||!market||!keys.includes(market)||!Number.isFinite(t)||t>now)continue;
   const key=book+"\u0000"+market,old=groups.get(key),prev=old?.[0];
   if(!prev||t>time(prev.observed_at))groups.set(key,[o]);else if(t===time(prev.observed_at))old!.push(o);
  }
  const storedQuotes: {book:string;market:string;price:number;point:number;observedAt:string;observationId:string|null;fingerprint:string|null;provider:string|null;recordedAt:string|null;providerEventId:string|null;providerUpdatedAt:string|null;fresh:boolean;source:"NORMALIZED_STORED_SAME_UPSTREAM"}[]=[];
  const ambiguous=new Set<string>();
  for(const snapshots of groups.values()){
   const o=snapshots[0],book=o.payload.book!,market=o.payload.market!,hits=snapshots.map(x=>(x.payload.outcomes??[]).filter(y=>y.description===l.player&&y.name==="Over"&&y.point===point&&Number.isFinite(y.price)&&Math.abs(y.price)>=100));
   if(hits.some(h=>h.length>1)||new Set(hits.map(h=>h.length===1?String(h[0].price):"ABSENT")).size>1){ambiguous.add(book);continue;}
   if(hits[0].length!==1)continue;
   storedQuotes.push({book,market,price:hits[0][0].price,point,observedAt:o.observed_at!,observationId:o.id??null,fingerprint:o.fingerprint??null,provider:o.provider??null,recordedAt:o.recorded_at??null,providerEventId:o.payload.event_id??null,providerUpdatedAt:o.payload.provider_updated_at??null,fresh:now-time(o.observed_at)<=ageLimit,source:"NORMALIZED_STORED_SAME_UPSTREAM"});
  }
  const own=storedQuotes.filter(q=>q.book===BOOK).sort((a,b)=>time(b.observedAt)-time(a.observedAt)),latest=own[0];
  if(ambiguous.has(BOOK)||latest&&own.filter(q=>time(q.observedAt)===time(latest.observedAt)).some(q=>q.price!==latest.price))reasons.push("BOOK_QUOTE_AMBIGUOUS");
  else if(!latest)reasons.push("EXACT_BOOK_QUOTE_MISSING");
  else if(!latest.fresh)reasons.push("BOOK_QUOTE_STALE");
  else if(latest.price!==l.price||time(latest.observedAt)!==time(l.observedAt))reasons.push("BOOK_QUOTE_CHANGED");
  else if(!latest.observationId||!latest.fingerprint||!latest.providerEventId||!latest.provider)reasons.push("SOURCE_PROVENANCE_INCOMPLETE");
  const scout=l.scouting;
  if(scout?.hold)reasons.push("AVAILABILITY_ADVERSE");
  else if(!scout?.availability||!scout.availabilityFresh)reasons.push("AVAILABILITY_UNCONFIRMED");
  if(!scout?.matchup||scout.comparableSample<3)reasons.push("MATCHUP_SAMPLE_INCOMPLETE");
  const disposition=reasons.some(r=>!["IDENTITY_NAME_ONLY","NO_INDEPENDENT_MARKET_SOURCE","MATCHUP_SAMPLE_INCOMPLETE","SOURCE_PROVENANCE_INCOMPLETE"].includes(r))?"HOLD" as const:"NOT_EVALUATED" as const;
  return {version:"vq-nfl-advisory-copy/v1",sport:"nfl",publicationKey:release.publication_key,ordinal,candidate:structuredClone(release.candidates[ordinal]),identity:{fixtureId:l.game.id,providerGameId:l.game.provider_id,playerName:l.player,subjectVerification:"NAME_ONLY",metric:l.metric,period:"full_game",side:"Over",point,book:BOOK,price:l.price,observedAt:l.observedAt,expiresAt:l.game.kickoff},evaluatedAt:new Date(now).toISOString(),classification:"NORMALIZED_STORED_REFERENCE_ONLY",independentMarketCorroboration:false,publisherPermit:false,disposition,reasons,storedQuotes:storedQuotes.sort((a,b)=>a.book.localeCompare(b.book)||a.market.localeCompare(b.market)),context:{recentCleared:l.cleared,recentSample:l.sample,recentMedian:l.median,scouting:scout?structuredClone(scout):null}};
 });
}
/** Observational best effort only. Writer callback always invoked exactly once;
 * actual writer result/error is untouched. A timeout is unknown custody, not
 * claimed failure or success, because a remote commit may finish after abort. */
export async function copyBeforePublish<T>(build:(()=>AdvisoryCopy[])|undefined,sink:AdvisorySink|undefined,publish:()=>PromiseLike<T>,timeoutMs=250):Promise<{result:T;copy:CopyStatus}>{
 let copy:CopyStatus={state:"OFF",inserted:0,duplicates:0,held:0,notEvaluated:0};
 if(build&&sink){
  const ctl=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined,timedOut=false;
  try{
   const records=build();
   if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>1000||records.length<1||records.length>12)throw Error("ADVISORY_BOUNDS");
   copy={...copy,held:records.filter(r=>r.disposition==="HOLD").length,notEvaluated:records.filter(r=>r.disposition==="NOT_EVALUATED").length};
   const status=await Promise.race([Promise.resolve(sink(records,ctl.signal)),new Promise<null>(resolve=>{timer=setTimeout(()=>{timedOut=true;resolve(null);ctl.abort();},timeoutMs);})]);
   if(status===null)copy.state="COPY_TIMEOUT_UNKNOWN";
   else if(!status||!Number.isSafeInteger(status.inserted)||!Number.isSafeInteger(status.duplicates)||status.inserted<0||status.duplicates<0||status.inserted+status.duplicates!==records.length)copy.state="COPY_INVALID_RESPONSE";
   else copy={...copy,state:"RECORDED",inserted:status.inserted,duplicates:status.duplicates};
  }catch{copy.state=timedOut?"COPY_TIMEOUT_UNKNOWN":"COPY_FAILED";}finally{if(timer!==undefined)clearTimeout(timer);ctl.abort();}
 }
 return {result:await publish(),copy};
}
