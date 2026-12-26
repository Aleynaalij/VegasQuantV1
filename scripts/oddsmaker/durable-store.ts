import {createHash} from "node:crypto";
import {fingerprint,type Pick,type Receipt} from "../../src/lib/oddsmaker-receipt.ts";
import {pendingDigest,type Pending,type ReviewProof,type SourcePolicy} from "../../src/lib/oddsmaker-intake.ts";
import {prepareBoundProof} from "../../src/lib/oddsmaker-bound-intake.ts";
import {draftHash,type ResearchRelease,type Admission,type Draft} from "./producer-worker.ts";
/** Private server-only capability. No connection string, env secret, service-role
 * key, factory or arbitrary SQL supplied through client input. Actual host must
 * inject independently administered restricted role executors. */
export type ScopedSql={query<T>(statement:string,params?:readonly unknown[]):Promise<{rows:T[]}>};
type RawKind="candidate_releases"|"nba_research_legs"|"official_picks";
type Row={admission_seq:number|string;draft_id:string;kind:RawKind;payload:Record<string,unknown>;producer_hints:unknown;canonical_hash:string;admitted_at:string|Date;policy_version:number|string;expires_at:string|Date};
export type DurableDraft={id:string;sequence:number;kind:RawKind;payload:Record<string,unknown>;hints:unknown;sqlHash:string;jsHash:string;policyVersion:number;admittedAt:string;expiresAt:string;attempt:number};
const canonical=(v:unknown):string=>{if(v===null||typeof v==="boolean"||typeof v==="string")return JSON.stringify(v);if(typeof v==="number"){if(!Number.isFinite(v))throw Error("NONFINITE");return JSON.stringify(v)}if(Array.isArray(v))return "["+v.map(canonical).join(",")+"]";if(typeof v!=="object"||Object.getPrototypeOf(v)!==Object.prototype)throw Error("NON_JSON");const o=v as Record<string,unknown>;return "{"+Object.keys(o).sort().map(k=>JSON.stringify(k)+":"+canonical(o[k])).join(",")+"}"};
const hash=(v:unknown)=>createHash("sha256").update(canonical(v)).digest("hex");
const iso=(x:string|Date)=>new Date(x).toISOString();
function convert(row:Row,attempt=1):DurableDraft{
 const sequence=Number(row.admission_seq),policyVersion=Number(row.policy_version);
 if(!Number.isSafeInteger(sequence)||sequence<1||!Number.isSafeInteger(policyVersion)||policyVersion<1||!Number.isSafeInteger(attempt)||attempt<1||attempt>3||
  !["candidate_releases","nba_research_legs","official_picks"].includes(row.kind)||! /^[a-f0-9]{64}$/.test(row.draft_id)||row.draft_id!==row.canonical_hash)throw Error("ODDSMAKER_SQL_ROW_INVALID");
 return {id:row.draft_id,sequence,kind:row.kind,payload:structuredClone(row.payload),hints:structuredClone(row.producer_hints),sqlHash:row.canonical_hash,
  jsHash:hash(["oddsmaker-durable-proposal/v1",row.kind,row.payload,row.producer_hints]),policyVersion,admittedAt:iso(row.admitted_at),expiresAt:iso(row.expires_at),attempt};
}
/** Actual NFL producer admission wrapper; returned SQL row must match exact raw
 * payload/hints, distinct SQL hash and JS draftHash are intentionally not equated. */
export function durableResearchAdmission(producer:ScopedSql):Admission{
 return {async admit(payload,hints){
  const rows=(await producer.query<Row>("select * from private.oddsmaker_submit_raw_draft($1::jsonb,$2::jsonb)",[JSON.stringify(payload),JSON.stringify(hints)])).rows;
  if(rows.length!==1)throw Error("ODDSMAKER_DURABLE_ADMISSION_OFF_OR_MISSING");
  const row=convert(rows[0]);
  if(row.kind!=="candidate_releases"||canonical(row.payload)!==canonical(payload)||canonical(row.hints)!==canonical(hints))throw Error("ODDSMAKER_DURABLE_ADMISSION_SCOPE");
  const d:Draft={id:row.id,hash:draftHash(payload,hints),kind:"candidate_releases",payload:structuredClone(payload),producerHints:structuredClone(hints),sequence:row.sequence,admittedAt:row.admittedAt};
  return d;
 }};
}
/** Capture the exact real NBA RPC payload and manual official request through
 * distinct scoped SQL routes. These functions never call the actual publisher.
 * Official SQL retains the actual existing is_admin/auth.uid boundary. */
export async function captureNbaResearch(producer:ScopedSql,payload:unknown){
 const rows=(await producer.query<{id:string}>("select private.oddsmaker_capture_nba_research($1::jsonb) id",[JSON.stringify(payload)])).rows;
 if(rows.length!==1)throw Error("ODDSMAKER_NBA_CAPTURE_FAILED");return rows[0].id;
}
export async function captureOfficialNfl(authenticatedServer:ScopedSql,action:string,payload:unknown,requestId:string){
 if(action!=="pick")throw Error("ODDSMAKER_OFFICIAL_CAPTURE_SCOPE");
 const rows=(await authenticatedServer.query<{id:string}>("select private.oddsmaker_capture_official_nfl($1,$2::jsonb,$3::uuid) id",[action,JSON.stringify(payload),requestId])).rows;
 if(rows.length!==1)throw Error("ODDSMAKER_OFFICIAL_CAPTURE_FAILED");return rows[0].id;
}
export class DurableShadowReader{
 private reader:ScopedSql;private auditor:ScopedSql;private verifier:ScopedSql;
 constructor(reader:ScopedSql,auditor:ScopedSql,verifier:ScopedSql){this.reader=reader;this.auditor=auditor;this.verifier=verifier;}
 async unresolved(limit:number):Promise<DurableDraft[]>{
  if(!Number.isInteger(limit)||limit<1||limit>100)throw Error("ODDSMAKER_WORKER_BOUNDS");
  const rows=(await this.reader.query<Row>("select * from private.oddsmaker_read_unresolved_drafts($1)",[limit])).rows;
  if(rows.length>limit)throw Error("ODDSMAKER_WORKER_OVERRUN");
  const output:DurableDraft[]=[];for(const r of rows){
   const a=(await this.reader.query<{attempt:number}>("select private.oddsmaker_raw_next_attempt($1) attempt",[r.draft_id])).rows[0]?.attempt;
   const d=convert(r,Number(a));
   const verified=(await this.reader.query<{digest:string}>("select private.oddsmaker_raw_digest($1::bigint,$2,$3::jsonb,$4::jsonb,$5::timestamptz) digest",[d.policyVersion,d.kind,JSON.stringify(d.payload),JSON.stringify(d.hints),d.expiresAt])).rows[0]?.digest;
   if(verified!==d.sqlHash)throw Error("ODDSMAKER_SQL_DIGEST_MISMATCH");
   output.push(d);
  }return output;
 }
 async hold(d:DurableDraft,reason:string){await this.auditor.query("select private.oddsmaker_record_raw_hold_attempt($1,$2,$3)",[d.id,d.attempt,reason])}
 async support(d:DurableDraft,evidence:Record<string,unknown>){if(!evidence||Object.getPrototypeOf(evidence)!==Object.prototype)throw Error("ODDSMAKER_SOURCE_EVIDENCE_INVALID");
  await this.verifier.query("select private.oddsmaker_record_raw_attempt($1,$2,'SHADOW_SUPPORT','VERIFIED_INDEPENDENT_PROOF',$3::jsonb)",[d.id,d.attempt,JSON.stringify(evidence)])}
}
type Material={pending:Pending;reviews:{pick:Pick;receipt:Receipt;proof:ReviewProof}[]};
export type DurableEvidenceAdapter=(d:Readonly<DurableDraft>,signal:AbortSignal)=>Promise<Material|null>;
type Registry=Parameters<typeof prepareBoundProof>[6];
/** Evidence adapter can supply original source bytes/receipts, not a verdict.
 * Worker independently checks configured registry, exact pending and proofs.
 * Official body requires an independently materialized final row; until a
 * trusted adapter for that transformation exists, raw official remains HOLD. */
export async function reviewDurableShadowBatch(store:DurableShadowReader,adapter:DurableEvidenceAdapter,policy:SourcePolicy,registry:Registry,limit:number,timeoutMs:number){
 if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>60000)throw Error("ODDSMAKER_WORKER_BOUNDS");
 const rows=await store.unresolved(limit),counts={reviewed:0,held:0,shadow_support:0,timeouts:0,publication_attempts:0};
 for(const d of rows){
  if(policy.version!==String(d.policyVersion)){await store.hold(d,"POLICY_CHANGED");counts.held++;counts.reviewed++;continue;}
  if(Date.parse(d.expiresAt)<=Date.now()){await store.hold(d,"EXPIRED");counts.held++;counts.reviewed++;continue;}
  const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined,reason="MISSING_SOURCE",material:Material|null=null;
  try{material=await Promise.race([adapter(structuredClone(d),controller.signal),new Promise<null>(resolve=>{timer=setTimeout(()=>{reason="TIMEOUT";controller.abort();resolve(null)},timeoutMs)})])}
  catch{reason="REVIEWER_UNAVAILABLE"}finally{if(timer!==undefined)clearTimeout(timer);controller.abort()}
  if(material){
   let evidence:Record<string,unknown>|null=null;
   try{
    const p=material.pending;
    if(d.kind==="official_picks")throw Error("OFFICIAL_FINAL_ROW_NOT_MATERIALIZED");
    if(p.id!==d.id||p.kind!==d.kind||new Date(p.submittedAt).toISOString()!==d.admittedAt||canonical(p.payload)!==canonical(d.payload)||material.reviews.length!==p.picks.length||p.picks.length<1||
      p.picks.some((x,i)=>fingerprint(x)!==fingerprint(material!.reviews[i].pick)))throw Error("PENDING_SCOPE_MISMATCH");
    const classes=material.reviews.flatMap(x=>x.proof.evidence.map(e=>({role:e.role,classification:e.classification})));
    if(classes.some(c=>!['SAME_UPSTREAM_RECHECK','INDEPENDENT_SOURCE','SYNTHETIC_FIXTURE'].includes(c.classification??'')))throw Error("SOURCE_CLASSIFICATION_REQUIRED");
    const proofs=material.reviews.map(x=>prepareBoundProof(p,x.pick,x.receipt,x.proof,policy,new Date().toISOString(),registry));
    const support=material.reviews.filter(x=>x.receipt.verdict==="SUPPORT").length;
    if(!support)reason="ALL_HELD";else evidence={pendingHash:pendingDigest(p),sqlHash:d.sqlHash,jsHash:d.jsHash,proofs,support,held:material.reviews.length-support,sourceClasses:classes,externalMarketCorroboration:classes.filter(c=>c.role==='MARKET').every(c=>c.classification==='INDEPENDENT_SOURCE')};
   }catch{reason="INDEPENDENT_PROOF_REJECTED";}
   if(evidence){await store.support(d,evidence);counts.shadow_support++;counts.reviewed++;continue;}
  }
  await store.hold(d,reason);counts.reviewed++;counts.held++;if(reason==="TIMEOUT")counts.timeouts++;
 }
 return counts;
}
