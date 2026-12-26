import {createHash,verify,type KeyObject} from "node:crypto";
import {fingerprint,type Pick} from "./oddsmaker-receipt.ts";
export type EvidenceRole="MARKET"|"AVAILABILITY"|"MATCHUP";
type Json=null|boolean|string|number|Json[]|{[key:string]:Json};
const stringify=(v:Json):string=>{if(v===null||typeof v==="string"||typeof v==="boolean")return JSON.stringify(v);if(typeof v==="number"){if(!Number.isFinite(v))throw Error("NONFINITE");return JSON.stringify(v)}if(Array.isArray(v)) return "["+v.map(stringify).join(",")+"]";if(Object.getPrototypeOf(v)!==Object.prototype)throw Error("NOT_JSON");return "{"+Object.keys(v).sort().map(k=>JSON.stringify(k)+":"+stringify(v[k])).join(",")+"}"};
const hash=(v:Json)=>createHash("sha256").update(stringify(v)).digest("hex");
const digest=/^[a-f0-9]{64}$/;
function atom(v:string){if(typeof v!=="string"||!v||v!==v.trim()||v.length>256)throw Error("IDENTITY");return v}
function time(v:string){const t=Date.parse(v);if(!Number.isFinite(t)||new Date(t).toISOString()!==v)throw Error("TIMESTAMP");return t}
export type Pending={id:string;kind:"nba_research_legs"|"candidate_releases"|"official_picks";publisher:string;payload:Json;picks:Pick[];submittedAt:string};
export function pendingDigest(p:Pending){
 if(p.picks.length<1||p.picks.length>32||new Set(p.picks.map(fingerprint)).size!==p.picks.length)throw Error("INVENTORY");
 if(p.kind==="nba_research_legs"&&p.picks.some(x=>x.sport!=="nba")||p.kind!=="nba_research_legs"&&p.picks.some(x=>x.sport!=="nfl"))throw Error("SPORT");
 return hash(["oddsmaker-pending/v1",atom(p.id),p.kind,atom(p.publisher),p.payload,p.picks.map(fingerprint),time(p.submittedAt)]);
}
export type SourceEvidence={role:EvidenceRole;url:string;sourceId:string;recordId:string;sourceObservedAt:string;retrievedAt:string;sha256:string;upstreamReceiptSha256:string;classification?:"SAME_UPSTREAM_RECHECK"|"INDEPENDENT_SOURCE"|"SYNTHETIC_FIXTURE"};
export type SourcePolicy=Readonly<{maxAgeMs:Readonly<Record<EvidenceRole,number>>;maxReviewAgeMs:number;version:string}>;
export type ReviewProof={receiptId:string;pendingHash:string;pickFingerprint:string;reviewerId:string;keyId:string;decision:"SUPPORT"|"CHALLENGE"|"HOLD";reviewedAt:string;expiresAt:string;policyVersion:string;evidence:SourceEvidence[];signature:string};
export function sourceProofBytes(p:Omit<ReviewProof,"signature">):Buffer{
 return Buffer.from(stringify(["oddsmaker-source-proof/v2",p.pendingHash,p.pickFingerprint,atom(p.reviewerId),atom(p.keyId),p.decision,time(p.reviewedAt),time(p.expiresAt),atom(p.policyVersion),p.evidence.map(e=>[e.role,e.url,atom(e.sourceId),atom(e.recordId),time(e.sourceObservedAt),time(e.retrievedAt),e.sha256,e.upstreamReceiptSha256,e.classification??'UNCLASSIFIED']),atom(p.receiptId)]));
}
export function verifySourceProof(pending:Pending,pick:Pick,proof:ReviewProof,policy:SourcePolicy,now:string,registry:ReadonlyMap<string,{principal:string;key:KeyObject;revoked:boolean}>){
 try{
  const t=time(now),reviewed=time(proof.reviewedAt),expiry=time(proof.expiresAt),k=registry.get(proof.keyId);
  if(!k||k.revoked||k.principal!==proof.reviewerId||k.principal===pending.publisher||k.key.asymmetricKeyType!=="ed25519"||
   proof.pendingHash!==pendingDigest(pending)||proof.pickFingerprint!==fingerprint(pick)||!pending.picks.some(p=>fingerprint(p)===proof.pickFingerprint)||
   proof.policyVersion!==policy.version||reviewed>t||reviewed<time(pending.submittedAt)||expiry<=t||expiry>time(pick.startsAt)||
   !Number.isSafeInteger(policy.maxReviewAgeMs)||policy.maxReviewAgeMs<=0||t-reviewed>policy.maxReviewAgeMs||expiry>reviewed+policy.maxReviewAgeMs||
   !["SUPPORT","HOLD","CHALLENGE"].includes(proof.decision))return {valid:false,allow:false,reason:"SOURCE_PROOF_SCOPE"};
  const fp=createHash("sha256").update(k.key.export({type:"spki",format:"der"})).digest("hex");
  if([...registry.values()].some(v=>v.principal!==k.principal&&createHash("sha256").update(v.key.export({type:"spki",format:"der"})).digest("hex")===fp))return {valid:false,allow:false,reason:"ALIASED_KEY"};
  const roles=new Set<string>(),urls=new Set<string>(),hashes=new Set<string>(),receipts=new Set<string>();let effective=expiry;
  if(proof.evidence.length<3||proof.evidence.length>32)return {valid:false,allow:false,reason:"SOURCE_COVERAGE"};
  for(const e of proof.evidence){
   const u=new URL(e.url);u.hash="";const observed=time(e.sourceObservedAt),retrieved=time(e.retrievedAt),max=policy.maxAgeMs[e.role];
   if(u.protocol!=="https:"||u.username||u.password||!digest.test(e.sha256)||!digest.test(e.upstreamReceiptSha256)||
    !Number.isSafeInteger(max)||max<=0||observed>retrieved||retrieved>reviewed||observed+max<=t||
    urls.has(u.toString())||hashes.has(e.sha256)||receipts.has(e.upstreamReceiptSha256)||
    (e.role==="MARKET"&&observed<time(pick.quoteObservedAt))||
    (e.role==="AVAILABILITY"&&observed<time(pick.availabilityVerifiedAt)))return {valid:false,allow:false,reason:"SOURCE_STALE_OR_DUPLICATE"};
   urls.add(u.toString());hashes.add(e.sha256);receipts.add(e.upstreamReceiptSha256);roles.add(e.role);
   effective=Math.min(effective,observed+max);
  }
  if(!["MARKET","AVAILABILITY","MATCHUP"].every(r=>roles.has(r))||! /^[A-Za-z0-9+/]{86}==$/.test(proof.signature)||
   !verify(null,sourceProofBytes(proof),k.key,Buffer.from(proof.signature,"base64")))return {valid:false,allow:false,reason:"SOURCE_PROOF_UNAUTHENTICATED"};
  return {valid:true,allow:proof.decision==="SUPPORT",reason:proof.decision,effectiveExpiresAt:new Date(effective).toISOString()};
 }catch{return {valid:false,allow:false,reason:"SOURCE_PROOF_INVALID"}}
}
// Failure/timeout evidence is an immutable audit fact, not an authenticated SUPPORT receipt.
// A real caller must persist the audit in the isolated inbox without an actual writer call.
export function withheldAudit(p:Pending,reason:"MISSING_SOURCE"|"REVIEWER_UNAVAILABLE"|"TIMEOUT"|"CONTRADICTION",at:string,missing:EvidenceRole[]){
 return Object.freeze({pendingHash:pendingDigest(p),outcome:"HOLD" as const,reason,at:new Date(time(at)).toISOString(),missing:Object.freeze([...new Set(missing)].sort()),publicationAllowed:false});
}
