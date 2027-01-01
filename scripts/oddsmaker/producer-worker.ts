import {createHash} from "node:crypto";
export type Mode="OFF"|"SHADOW"|"ENFORCE";
export type ResearchRelease={stage_id:string;title:string;candidates:unknown[];expires_at:string;publication_key:string};
export type Draft={id:string;hash:string;kind:"candidate_releases";payload:ResearchRelease;producerHints:unknown;sequence:number;admittedAt:string};
export type Audit=Readonly<{draftId:string;outcome:"SHADOW_SUPPORT"|"HOLD";reason:string;at:string;publicationAllowed:false;evidence?:unknown}>;
type ReviewResult={status:"VERIFIED_SUPPORT";evidence:unknown}|{status:"HOLD";reason:string};
export type Admission={admit(payload:ResearchRelease,hints:unknown):Promise<Draft>};
export type WorkerStore=Admission&{unresolved(limit:number):Promise<readonly Draft[]>;record(audit:Audit):Promise<void>};
export type EvidenceAdapter=(draft:Readonly<Draft>,signal:AbortSignal)=>Promise<ReviewResult>;
const canonical=(v:unknown):string=>{
 if(v===null||typeof v==="boolean"||typeof v==="string")return JSON.stringify(v);
 if(typeof v==="number"){if(!Number.isFinite(v))throw Error("NONFINITE");return JSON.stringify(v)}
 if(Array.isArray(v))return "["+v.map(canonical).join(",")+"]";
 if(typeof v!=="object"||Object.getPrototypeOf(v)!==Object.prototype)throw Error("NON_JSON");
 const o=v as Record<string,unknown>;return "{"+Object.keys(o).sort().map(k=>JSON.stringify(k)+":"+canonical(o[k])).join(",")+"}";
};
export function draftHash(payload:ResearchRelease,hints:unknown){return createHash("sha256").update(canonical(["oddsmaker-producer-draft/v1",payload,hints])).digest("hex")}
export function exactDraftMatches(draft:Draft,payload:ResearchRelease,hints:unknown){return draft.hash===draftHash(payload,hints)}
export async function dispatchResearchBoardRelease<T>(mode:"OFF",payload:ResearchRelease,hints:unknown,publish:()=>PromiseLike<T>):Promise<{mode:"OFF";result:T}>;
export async function dispatchResearchBoardRelease<T>(mode:"SHADOW",payload:ResearchRelease,hints:unknown,publish:()=>PromiseLike<T>,admission:Admission):Promise<{mode:"SHADOW";draft:Draft}>;
export async function dispatchResearchBoardRelease<T>(mode:Mode,payload:ResearchRelease,hints:unknown,publish:()=>PromiseLike<T>,admission?:Admission){
 if(mode==="OFF")return {mode:"OFF" as const,result:await publish()};
 if(mode==="SHADOW"){
  if(!admission)throw Error("ODDSMAKER_SHADOW_ADMISSION_REQUIRED");
  const draft=await admission.admit(structuredClone(payload),structuredClone(hints));
  if(!exactDraftMatches(draft,payload,hints))throw Error("ODDSMAKER_ADMISSION_MISMATCH");
  return {mode:"SHADOW" as const,draft};
 }
 throw Error("ODDSMAKER_ENFORCE_NOT_PROVISIONED");
}
/** Bounded shadow worker. It has no writer or permit issuer capability. Adapter timeout
 * creates an audit, aborts the signal, and ignores all later resolution; no synthetic SUPPORT
 * is promoted to publication. Real adapter must obtain authorized independent source lineage. */
export async function reviewShadowBatch(store:WorkerStore,adapter:EvidenceAdapter,limit:number,timeoutMs:number){
 if(!Number.isSafeInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>60000)throw Error("ODDSMAKER_WORKER_BOUNDS");
 const drafts=await store.unresolved(limit);
 if(drafts.length>limit)throw Error("ODDSMAKER_WORKER_OVERRUN");
 const counts={reviewed:0,shadow_support:0,held:0,timeout:0,publication_attempts:0};
 for(const draft of drafts){
  let timer:ReturnType<typeof setTimeout>|undefined;const controller=new AbortController();
  let result:ReviewResult;
  try{
   if(!exactDraftMatches(draft,draft.payload,draft.producerHints))throw Error("DRAFT_TAMPERED");
   result=await Promise.race([Promise.resolve(adapter(structuredClone(draft),controller.signal)),
    new Promise<ReviewResult>(resolve=>{timer=setTimeout(()=>{controller.abort();resolve({status:"HOLD",reason:"TIMEOUT"})},timeoutMs)})]);
  }catch{result={status:"HOLD",reason:"REVIEWER_UNAVAILABLE"}}
  finally{if(timer!==undefined)clearTimeout(timer);controller.abort()}
  if(result.status!=="VERIFIED_SUPPORT"&&result.status!=="HOLD")result={status:"HOLD",reason:"INVALID_ADAPTER_OUTCOME"};
  if(result.status==="VERIFIED_SUPPORT"&&(result.evidence===undefined||result.evidence===null))result={status:"HOLD",reason:"MISSING_SOURCE"};
  const audit:Audit=Object.freeze({draftId:draft.id,outcome:result.status==="VERIFIED_SUPPORT"?"SHADOW_SUPPORT":"HOLD",reason:result.status==="VERIFIED_SUPPORT"?"VERIFIED_FIXTURE_EVIDENCE":result.reason,at:new Date().toISOString(),publicationAllowed:false,...(result.status==="VERIFIED_SUPPORT"?{evidence:structuredClone(result.evidence)}:{})});
  await store.record(audit);counts.reviewed++;
  if(audit.outcome==="SHADOW_SUPPORT")counts.shadow_support++;else{counts.held++;if(audit.reason==="TIMEOUT")counts.timeout++}
 }
 return counts;
}
/** In-memory synthetic adapter; all admissions and audit bytes are cloned. No production use. */
export class FixtureDraftStore implements WorkerStore{
 private drafts=new Map<string,Draft>();private audits=new Map<string,Audit>();private seq=0;
 async admit(payload:ResearchRelease,hints:unknown){const hash=draftHash(payload,hints),id="fixture:"+hash,prior=this.drafts.get(id);if(prior)return structuredClone(prior);
  const draft={id,hash,kind:"candidate_releases" as const,payload:structuredClone(payload),producerHints:structuredClone(hints),sequence:++this.seq,admittedAt:new Date().toISOString()};this.drafts.set(id,draft);return structuredClone(draft)}
 async unresolved(limit:number){return [...this.drafts.values()].filter(x=>!this.audits.has(x.id)).sort((a,b)=>a.sequence-b.sequence).slice(0,limit).map(x=>structuredClone(x))}
 async record(a:Audit){if(!this.drafts.has(a.draftId)||a.publicationAllowed!==false)throw Error("ODDSMAKER_AUDIT_SCOPE");if(this.audits.has(a.draftId))throw Error("ODDSMAKER_AUDIT_IMMUTABLE");this.audits.set(a.draftId,structuredClone(a));}
 outcomes(){return [...this.audits.values()].map(x=>structuredClone(x))}
}
