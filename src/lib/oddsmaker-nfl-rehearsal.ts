import { createHash, verify } from "node:crypto";
import { assess, fingerprint, receiptBytes, type Context, type Pick, type Receipt } from "./oddsmaker-receipt.ts";

type Json = null | boolean | string | number | Json[] | { [key:string]:Json };
type Row = { [key:string]:Json };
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
export type Leg = { row:Row; original:Snapshot; latest?:Snapshot; receipt?:Receipt };
export type CandidateRelease = { stage_id:string; title:string; expires_at:string; publication_key:string; candidates:Row[] };
export type Input = { kind:"candidate_releases"; release:CandidateRelease; legs:Leg[]; reviewerAvailable:boolean; subsetTitle?:string }
  | { kind:"official_picks"; official:Row; legs:[Leg]; reviewerAvailable:boolean };
export type ReviewContext=Omit<Context,"latestFingerprint"|"availabilityConfirmed"|"consumedReceiptIds">;
type Outcome="SUPPORT"|"CHALLENGE"|"HOLD"|"INVALID"|"DUPLICATE"|"PENDING";
type Disp={index:number;outcome:Outcome;reason:string;identity:string;version:string;rowHash:string;receiptId:string;receiptDigest:string;reviewedAt:string;expiresAt:string};
export type Counts={input:number;reviewed:number;support:number;challenge:number;hold:number;invalid:number;duplicate:number;pending:number};
export type Plan={state:"READY"|"ALL_HELD"|"INFRASTRUCTURE_HOLD"|"UNSUPPORTED";kind:Input["kind"];key:string;inventory:Disp[];
 counts:Counts;output:Row|null;manifest:string;expiresAt:string;rawHash:string;extraReviewEntries:number};

function pickFor(input:Input, row:Row, s:Snapshot):Pick {
 if (s.period!=="full"||! /^[a-f0-9]{64}$/.test(s.observationFingerprint)||!s.observationId||!s.subjectId||!s.fixtureId)throw Error("source identity");
 const base={sport:"nfl",fixtureId:s.fixtureId,subjectId:s.subjectId,market:s.market,period:s.period,side:s.side,
 line:s.line,book:s.book,americanOdds:s.americanOdds,quoteObservedAt:new Date(moment(s.quoteObservedAt)).toISOString(),
 startsAt:new Date(moment(s.startsAt)).toISOString(),availabilityVerifiedAt:new Date(moment(s.availabilityVerifiedAt)).toISOString()};
 if(input.kind==="candidate_releases"){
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
 }else{
  const gate=s.selectionGate;
  const m=/^Full game · (Over|Under) ([0-9]+(?:\.[0-9]+)?) (rushing yards|receiving yards|passing yards|receptions)$/i.exec(s.marketLabel);
  const stat:Record<string,string>={"rushing yards":"rushing_yards","receiving yards":"receiving_yards","passing yards":"passing_yards","receptions":"receptions"};
  if(!m||m[1].toLowerCase()!==s.side||m[2]!==s.line||stat[m[3].toLowerCase()]!==s.market||!gate||!Array.isArray(s.finalRuleIds)||!Array.isArray(row.rule_ids)||canonical(row.rule_ids)!==canonical(s.finalRuleIds)||
    row.selection!==s.playerName+' '+(s.side==='over'?'Over':'Under')+' '+s.line+' '+m[3].toLowerCase()||!row.analysis_id||row.market!=="Player Prop"||row.selection!==gate.copy_text||
    row.game_id!==s.fixtureId||row.book!==s.book||row.odds!==s.americanOdds||
    row.direction!==s.side||s.side==="at_least"||String(row.recommended_line)!==s.line||Number(s.line)!==s.providerLine||
    gate.player_name!==s.playerName||gate.market!==s.marketLabel||String(gate.threshold)!==s.line||
    !sameTime(gate.quote_observed_at,s.quoteObservedAt)||gate.phase!=="pregame"||gate.direction!==s.side||row.model_probability!==Number(gate.model_probability)*100)
    throw Error("unmatched or unsupported official selection");
 }
 const reviewScope:Row=input.kind==="candidate_releases"?{
   stage_id:input.release.stage_id,title:input.release.title,expires_at:input.release.expires_at,publication_key:input.release.publication_key
 }:{stage_id:input.official.stage_id,analysis_id:input.official.analysis_id};
 return {...base,candidateId:hash(["nfl-publisher-fixture/v1",input.kind,reviewScope,row,
   s.observationId,s.observationFingerprint,s.selectionGate??null,s.finalRuleIds??null,s.matchup])};
}
export function nflReviewPick(input:Input,index:number):Pick {
 const row=input.kind==="candidate_releases"?input.release.candidates[index]:input.official;
 return pickFor(input,row,input.legs[index].original);
}
function business(p:Pick):string{
 // Reflect the existing threshold identity convention but authoritative subject instead of name.
 const line=Number(p.line), amount=p.side==="under"?Math.ceil(line)-1:p.side==="at_least"?Math.ceil(line):Math.floor(line)+1;
 return hash(["nfl-selection/v1",p.fixtureId,p.subjectId,p.market,p.side==="under"?"under":"over",amount]);
}
function receiptDigest(r:Receipt):string {
 return createHash("sha256").update(receiptBytes(r)).update(Buffer.from(r.signature,"base64")).digest("hex");
}
function inventoryCounts(xs:Disp[]):Counts{
 const count=(o:Outcome)=>xs.filter(x=>x.outcome===o).length;
 return {input:xs.length,reviewed:count("SUPPORT")+count("CHALLENGE")+count("HOLD"),support:count("SUPPORT"),
  challenge:count("CHALLENGE"),hold:count("HOLD"),invalid:count("INVALID"),duplicate:count("DUPLICATE"),pending:count("PENDING")};
}
function makePlan(input:Input,ctx:ReviewContext):Plan {
 const rows=input.kind==="candidate_releases"?input.release.candidates:[input.official];
 const key=input.kind==="candidate_releases"?"candidate:"+text(input.release.publication_key):"official-stage:"+text(input.official.stage_id);
 const rawHash=hash(input.kind==="candidate_releases"?input.release:input.official);
 const inventory:Disp[]=[];const seen=new Map<string,string>();const supported:Row[]=[];
 let unsupported=false,expiry=Infinity;
 for(let i=0;i<rows.length;i++){
  const row=rows[i], leg=input.legs[i], rowHash=hash(row);
  const d:Disp={index:i,outcome:"PENDING",reason:"REVIEW_UNAVAILABLE",identity:"",version:"",rowHash,receiptId:"",receiptDigest:"",reviewedAt:"",expiresAt:""};
  inventory.push(d);
  if(!leg||hash(leg.row)!==rowHash){d.outcome="INVALID";d.reason="ROW_INVENTORY_MISMATCH";continue;}
  try{
   const p=pickFor(input,row,leg.original);d.identity=business(p);d.version=fingerprint(p);
   if(seen.has(d.identity)){d.outcome=seen.get(d.identity)===d.version?"DUPLICATE":"INVALID";d.reason=d.outcome==="DUPLICATE"?"EXACT_DUPLICATE":"CONFLICTING_SELECTION_IDENTITY";continue;}
   seen.set(d.identity,d.version);
   if(!input.reviewerAvailable||!leg.latest||!leg.receipt){continue;}
   let latest:Pick;
   try{latest=pickFor(input,row,leg.latest);}catch{d.outcome="INVALID";d.reason="CURRENT_SOURCE_CHANGED";continue;}
   d.receiptId=leg.receipt.receiptId;d.receiptDigest=receiptDigest(leg.receipt);d.reviewedAt=leg.receipt.reviewedAt;d.expiresAt=leg.receipt.expiresAt;
   const verdict=assess(p,leg.receipt,{...ctx,latestFingerprint:fingerprint(latest),
     availabilityConfirmed:leg.latest.availabilityConfirmed,consumedReceiptIds:new Set()});
   if(verdict.allow&&verdict.mode==="REVIEWED"){d.outcome="SUPPORT";d.reason="VERIFIED_SUPPORT";supported.push(row);
     expiry=Math.min(expiry,moment(leg.receipt.expiresAt),moment(p.startsAt));}
   else if(!verdict.allow&&(verdict.reason==="HOLD"||verdict.reason==="CHALLENGE")){d.outcome=verdict.reason;d.reason=verdict.reason;
     expiry=Math.min(expiry,moment(leg.receipt.expiresAt),moment(p.startsAt));}
   else {d.outcome="INVALID";d.reason=verdict.allow?"MODE_NOT_ENFORCED":verdict.reason;}
  }catch{d.outcome="INVALID";d.reason="UNMATCHED_OR_UNSUPPORTED_SELECTION";unsupported=true;}
 }
 const counts=inventoryCounts(inventory);
 let state:Plan["state"]=unsupported?"UNSUPPORTED":input.legs.length!==rows.length||!input.reviewerAvailable||ctx.enabled!==true||counts.invalid||counts.pending?"INFRASTRUCTURE_HOLD":counts.support?"READY":"ALL_HELD";
 if(input.kind==="candidate_releases"){
   if(!input.release.title.trim()||!input.release.stage_id||!input.release.publication_key||moment(input.release.expires_at)<=moment(ctx.now))state="INFRASTRUCTURE_HOLD";
   expiry=Math.min(expiry,moment(input.release.expires_at));
   if(state==="READY"&&counts.support!==rows.length&&(!input.subsetTitle?.trim()||input.subsetTitle.trim()!==input.subsetTitle))state="INFRASTRUCTURE_HOLD";
 }
 const output:Row|null=state!=="READY"?null:input.kind==="candidate_releases"?{...input.release,title:counts.support===rows.length?input.release.title:input.subsetTitle!,candidates:supported}:input.official;
 const expiresAt=Number.isFinite(expiry)?new Date(expiry).toISOString():"";
 const extraReviewEntries=Math.max(0,input.legs.length-rows.length);
 const manifest=hash(["nfl-batch-manifest/v1",input.kind,key,rawHash,inventory,counts,output,expiresAt,extraReviewEntries]);
 return {state,kind:input.kind,key,inventory,counts,output,manifest,expiresAt,rawHash,extraReviewEntries};
}
export function planNflPublication(input:Input,ctx:ReviewContext):Plan{
 // Fixture inputs are JSON; malformed container is an explicit failure rather than publish.
 try{return makePlan(input,ctx);}catch{
 const rows=input.kind==="candidate_releases"&&Array.isArray(input.release?.candidates)?input.release.candidates:input.kind==="official_picks"?[input.official]:[];
 const inventory:Disp[]=rows.map((_,index)=>({index,outcome:"INVALID",reason:"CONTAINER_INVALID",identity:"",version:"",rowHash:"",receiptId:"",receiptDigest:"",reviewedAt:"",expiresAt:""}));
 return {state:"INFRASTRUCTURE_HOLD",kind:input.kind,key:"",inventory,counts:inventoryCounts(inventory),output:null,manifest:"",expiresAt:"",rawHash:"",extraReviewEntries:Math.max(0,(input.legs?.length??0)-rows.length)};}
}
export type BatchAuthorization={id:string;manifest:string;reviewerId:string;keyId:string;reviewedAt:string;expiresAt:string;signature:string};
export function batchAuthorizationBytes(r:Omit<BatchAuthorization,"signature">):Buffer{
 return Buffer.from(canonical(["nfl-batch-authorization/v1",text(r.id),text(r.manifest),text(r.reviewerId),text(r.keyId),moment(r.reviewedAt),moment(r.expiresAt)]));
}
function authorized(plan:Plan,a:BatchAuthorization,ctx:ReviewContext):boolean{
 try{
  const k=ctx.reviewerKeys.get(a.keyId),now=moment(ctx.now),expiry=moment(a.expiresAt);
  if(plan.state!=="READY"||!plan.output||!k||k.reviewerId!==a.reviewerId||k.reviewerId===ctx.publisherId||
   k.publicKey.asymmetricKeyType!=="ed25519"||a.manifest!==plan.manifest||moment(a.reviewedAt)>now||
   now>=expiry||expiry>moment(plan.expiresAt)||now-moment(a.reviewedAt)>ctx.maxReceiptAgeMs||
   plan.inventory.some(x=>x.reviewedAt&&moment(x.reviewedAt)>moment(a.reviewedAt)))return false;
  const fp=createHash("sha256").update(k.publicKey.export({type:"spki",format:"der"})).digest("hex");
  for(const other of ctx.reviewerKeys.values())if(other.reviewerId!==k.reviewerId&&createHash("sha256").update(other.publicKey.export({type:"spki",format:"der"})).digest("hex")===fp)return false;
  return /^[A-Za-z0-9+/]{86}==$/.test(a.signature)&&verify(null,batchAuthorizationBytes(a),k.publicKey,Buffer.from(a.signature,"base64"));
 }catch{return false;}
}
type Stored=Readonly<{manifest:string;authorizationBytes:string;signature:string;publicationId:string;output:string;count:number;inventory:string;reviewReceipts:string}>;
type ReviewRecord=Readonly<{rawHash:string;version:string;digest:string;signedBytes:string;signature:string}>;
type OutcomeRecord=Readonly<{status:string;manifest:string;rawHash:string;inventory:string;reviewReceipts:string;candidateOutput:string;registryAccepted:boolean;newPublished:number;replayed:number}>;
export class NflPublicationRehearsal{
 private rows=new Map<string,Stored>();private reviewRegistry=new Map<string,ReviewRecord>();
 private publishedReviewIds=new Set<string>();private supportReceiptIds=new Set<string>();private identities=new Set<string>();private batchIds=new Set<string>();
 private outcomes=new Map<string,OutcomeRecord>();
 private outbox:{publicationId:string;kind:string}[]=[];public writerAttempts=0;
 dispatch(input:Input,ctx:ReviewContext,a?:BatchAuthorization,options:{failWriter?:boolean;derivedEdgeExtras?:Row[]}={}){
  const plan=planNflPublication(input,ctx);
  const allReviewed=plan.inventory.filter(x=>["SUPPORT","CHALLENGE","HOLD"].includes(x.outcome));
  // Persist the actual signed verified review evidence independent of any publication decision.
  // Invalid/unavailable entries retain their indexed disposition but are never registered as valid receipts.
  const receipts=allReviewed.map(x=>{const r=input.legs[x.index].receipt!;
   return {index:x.index,receiptId:r.receiptId,signedBytes:receiptBytes(r).toString("base64"),signature:r.signature,
    rowHash:x.rowHash,version:x.version,digest:x.receiptDigest};});
  const ids=receipts.map(r=>r.receiptId);
  const registryAccepted=new Set(ids).size===ids.length&&receipts.every(r=>{
   const prior=this.reviewRegistry.get(r.receiptId);
   return !prior||(prior.rawHash===plan.rawHash&&prior.version===r.version&&prior.digest===r.digest
      &&prior.signedBytes===r.signedBytes&&prior.signature===r.signature);
  });
  if(registryAccepted)for(const r of receipts)if(!this.reviewRegistry.has(r.receiptId))
   this.reviewRegistry.set(r.receiptId,Object.freeze({rawHash:plan.rawHash,version:r.version,digest:r.digest,signedBytes:r.signedBytes,signature:r.signature}));
  const result=(status:string,newPublished=0,replayed=0)=>{
   const evidence=canonical(receipts),inventory=canonical(plan.inventory),output=canonical(plan.output);
   // The audit is independent of the synthetic publication/outbox transaction. Keep each
   // distinct outcome once; same exact repeated check is not a new decision. No consumed bit
   // or outbox is recorded for HOLD, infra failure, unsigned subset or writer failure.
   const auditId=hash(["nfl-review-outcome/v1",plan.kind,plan.key,plan.rawHash,plan.manifest,status,inventory,evidence,output,
     a&&typeof a.id==="string"?a.id:"",a&&typeof a.signature==="string"?a.signature:"",registryAccepted,newPublished,replayed]);
   if(!this.outcomes.has(auditId))this.outcomes.set(auditId,Object.freeze({status,manifest:plan.manifest,rawHash:plan.rawHash,
     inventory,reviewReceipts:evidence,candidateOutput:output,registryAccepted,newPublished,replayed}));
   return {status,counts:plan.counts,extraReviewEntries:plan.extraReviewEntries,newPublished,replayed};
  };
  if(!registryAccepted)return result("RECEIPT_OR_SELECTION_REUSED");
  if(plan.state!=="READY")return result(plan.state);
  if(!a||!authorized(plan,a,ctx))return result("BATCH_AUTHORIZATION_REQUIRED");
  const saved=this.rows.get(plan.key);const authBytes=batchAuthorizationBytes(a).toString("base64");
  if(saved){if(saved.manifest===plan.manifest&&saved.authorizationBytes===authBytes&&saved.signature===a.signature)return result("EXACT_REPLAY",0,saved.count);return result("ORIGINAL_ALREADY_PUBLISHED");}
  const supports=plan.inventory.filter(x=>x.outcome==="SUPPORT");
  if(ids.some(x=>this.publishedReviewIds.has(x))||supports.some(x=>this.identities.has(x.identity))||this.batchIds.has(a.id))return result("RECEIPT_OR_SELECTION_REUSED");
  // Existing official edge gate prohibits unreviewed additional target legs. Fixture stages
  // derived effects but commits neither if the original or derived writer fails.
  this.writerAttempts++;
  if(input.kind==="official_picks"&&(options.derivedEdgeExtras?.length??0)>0)return result("DERIVED_EDGE_GUARD_BLOCKED");
  if(options.failWriter)return result("WRITER_FAILED");
  const publicationId="mock-"+plan.manifest;
  this.rows.set(plan.key,Object.freeze({manifest:plan.manifest,authorizationBytes:authBytes,signature:a.signature,publicationId,
   output:canonical(plan.output!),count:supports.length,inventory:canonical(plan.inventory),reviewReceipts:canonical(receipts)}));
  for(const id of ids)this.publishedReviewIds.add(id);
  for(const s of supports){this.identities.add(s.identity);this.supportReceiptIds.add(s.receiptId);}
  this.batchIds.add(a.id);
  // Synthetic DB outbox only. No notifications, network or actual writer.
  this.outbox.push({publicationId,kind:"publication-outbox"});
  if(input.kind==="official_picks"&&typeof input.official.edge==="number"&&input.official.edge>=3)
   this.outbox.push({publicationId,kind:"exact-official-edge-lineage"});
  return result("MOCK_PUBLISHED",supports.length);
 }
 audit(key:string){const row=this.rows.get(key);return row&&Object.freeze({...row});}
 reviewOutcomes(){return [...this.outcomes.values()].map(x=>Object.freeze({...x}));}
 counts(){return {rows:this.rows.size,reviewedReceiptIds:this.reviewRegistry.size,consumedReceiptIds:this.supportReceiptIds.size,outbox:this.outbox.length,writerAttempts:this.writerAttempts};}
}
