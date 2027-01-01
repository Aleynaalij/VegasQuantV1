import { createHash, verify } from "node:crypto";
import { receiptBytes, type Receipt } from "./oddsmaker-receipt.ts";
import { planNflPublication, batchAuthorizationBytes, type Input, type ReviewContext, type BatchAuthorization } from "./oddsmaker-nfl-rehearsal.ts";
/** Only for separately administered verifier. No network, credentials or live caller. */
type SourceRow = Readonly<Record<string,unknown>>;
export type Source = { observation:SourceRow; game:SourceRow; analysis?:SourceRow };
const fingerprintKey=(k:NonNullable<ReturnType<ReviewContext["reviewerKeys"]["get"]>>)=>createHash("sha256").update(k.publicKey.export({type:"spki",format:"der"})).digest("hex");
const time=(x:string)=>Date.parse(x);
export function prepareNflDatabaseReview(input:Input,ctx:ReviewContext,reviewId:string,sources:readonly Source[],auth?:BatchAuthorization){
 if(ctx.enabled!==true||!reviewId.trim())throw Error("VERIFIER_DISABLED");
 const plan=planNflPublication(input,ctx),key=auth&&ctx.reviewerKeys.get(auth.keyId);
 const now=time(ctx.now);
 let ready=false;
 if(plan.state==="READY" && auth&&key){
  const fp=fingerprintKey(key);
  ready=key.reviewerId===auth.reviewerId&&auth.reviewerId!==ctx.publisherId&&
   key.publicKey.asymmetricKeyType==="ed25519"&&auth.manifest===plan.manifest&&time(auth.reviewedAt)<=now&&
   time(auth.reviewedAt)>=now-ctx.maxReceiptAgeMs&&time(auth.expiresAt)>now&&time(auth.expiresAt)<=time(plan.expiresAt)&&
   !plan.inventory.some(x=>x.reviewedAt&&time(x.reviewedAt)>time(auth.reviewedAt))&&
   ![...ctx.reviewerKeys.values()].some(other=>other.reviewerId!==key.reviewerId&&fingerprintKey(other)===fp)&&
   /^[A-Za-z0-9+/]{86}==$/.test(auth.signature)&&verify(null,batchAuthorizationBytes(auth),key.publicKey,Buffer.from(auth.signature,"base64"));
 }
 const receipts=plan.inventory.filter(x=>["SUPPORT","HOLD","CHALLENGE"].includes(x.outcome)).map(x=>{
  const leg=input.legs[x.index],s=sources[x.index],r=leg.receipt as Receipt,reg=ctx.reviewerKeys.get(r.keyId);
  if(!reg||!s||s.observation.id!==leg.original.observationId||s.observation.fingerprint!==leg.original.observationFingerprint||
    s.observation.game_id!==leg.original.fixtureId||s.game.id!==leg.original.fixtureId||
    s.observation.observed_at===undefined||time(String(s.observation.observed_at))!==time(leg.original.quoteObservedAt)||
    time(String(s.game.kickoff))!==time(leg.original.startsAt))throw Error("SOURCE_INVENTORY_MISMATCH");
  const payload=s.observation.payload as Record<string,unknown>|undefined;
  const market:Record<string,string>={rushing_yards:"player_rush_yds",receiving_yards:"player_reception_yds",passing_yards:"player_pass_yds",receptions:"player_receptions"};
  const base=market[leg.original.market];
  if(s.observation.kind!=="odds"||String(s.game.sport).toUpperCase()!=="NFL"||s.game.kickoff_tbd!==false||
   !base||!payload||payload.book!==leg.original.book||![base,base+"_alternate"].includes(String(payload.market))||
   !Array.isArray(payload.outcomes)||!payload.outcomes.some(o=>o&&typeof o==="object"&&o.name===(leg.original.side==="under"?"Under":"Over")&&
    o.description===leg.original.playerName&&o.point===leg.original.providerLine&&o.price===leg.original.americanOdds))throw Error("SOURCE_QUOTE_MISMATCH");
  if(input.kind==="official_picks"){
   const sections=s.analysis?.sections as Record<string,unknown>|undefined;
   const canonical=(v:unknown):string=>v===null||typeof v!=="object"?JSON.stringify(v)??"undefined":Array.isArray(v)?"["+v.map(canonical).join(",")+"]":
    "{"+Object.keys(v).sort().map(k=>JSON.stringify(k)+":"+canonical((v as Record<string,unknown>)[k])).join(",")+"}";
   if(!s.analysis||s.analysis.id!==input.official.analysis_id||s.analysis.game_id!==leg.original.fixtureId||
    canonical(sections?.selection_gate)!==canonical(leg.original.selectionGate))throw Error("ANALYSIS_MISMATCH");
  }
  const effective=Math.min(time(r.expiresAt),time(r.reviewedAt)+ctx.maxReceiptAgeMs,
   time(leg.original.quoteObservedAt)+ctx.maxQuoteAgeMs,time(leg.original.availabilityVerifiedAt)+ctx.maxAvailabilityAgeMs,
   ...r.evidence.map(e=>time(e.retrievedAt)+ctx.maxEvidenceAgeMs));
  if(!Number.isFinite(effective)||effective<=now)throw Error("EVIDENCE_EXPIRED");
  return {index:x.index,receipt_id:r.receiptId,disposition:x.outcome,identity:x.identity,version:x.version,key_id:r.keyId,
   key_fingerprint:fingerprintKey(reg),principal:r.reviewerId,signed_bytes:receiptBytes(r).toString("base64"),signature:r.signature,
   effective_expires_at:new Date(effective).toISOString(),source:{observation_id:s.observation.id,...s}};
 });
 const original=input.kind==="candidate_releases"?input.release:input.official;
 return { review_id:reviewId,kind:input.kind,original,inventory:plan.inventory,
  outcome:ready?"READY":plan.state==="READY"?"INFRASTRUCTURE_HOLD":plan.state,manifest:plan.manifest,receipts,
  ...(ready&&auth&&key?{output:plan.output,authorization:{...auth,keyFingerprint:fingerprintKey(key),signedBytes:batchAuthorizationBytes(auth).toString("base64")},
   expires_at:new Date(Math.min(time(auth.expiresAt),...receipts.map(r=>time(r.effective_expires_at)))).toISOString()}:{}) };
}
