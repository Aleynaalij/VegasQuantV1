import {createHash,verify,type KeyObject} from "node:crypto";
import {boundShadowPlan,type TrustedShadowMaterial,type CommittedBudgetSql} from "./approved-shadow-pilot.ts";
import {OddsApiShadowBatch,REVIEW_SECRET_REFERENCE,type ShadowBatch,type ExactShadowCandidate} from "./odds-api-shadow-evidence.ts";
type Execution="OFFLINE_SYNTHETIC"|"REAL";
type Manifest={version:"oddsmaker-shadow-material/v1";execution:Execution;principal:string;material:TrustedShadowMaterial;issuedAt:string;expiresAt:string};
type Approval={version:"oddsmaker-shadow-owner/v1";principal:string;approvalId:string;environmentId:string;database:"oddsmaker_fixture";execution:Execution;operatorSession:string;observerSession:string;policyVersion:number;manifestHash:string;scopeHash:string;issuedAt:string;expiresAt:string;maxCredits:1;pilotId?:string;runtimeRunId?:string;reviewedCodeSha?:string;runtimeArtifactSha?:string};
type Signed<T>={body:T;signature:string};
type KeyPin={principal:string;publicKey:KeyObject};
type Db={query<Row=Record<string,unknown>>(sql:string,params?:readonly unknown[]):Promise<{rows:Row[]}>};
type Quota={last:number|null;used:number|null;remaining:number|null};
type Custody={approvalId:string;manifestHash:string;redactedUrl:string;retrievedAt:string;raw:Uint8Array;sha256:string;quota:Quota;status:number};
export type BrokerDispatchRequest={approval:Signed<Approval|BaselineApproval>;manifest:Signed<Manifest|BaselineManifest>;pilotId:string;stage:"BASELINE"|"RECHECK";sourceHash:string;claimId:string;ordinal:0;credits:1;plan:StagePlan[];redactedUrl:string;method:"GET";redirect:"error";retry:0;signal:AbortSignal};
/** Independently controlled broker must verify signed approval and pinned code/artifact, independently read committed reservation and atomically consume exact dispatch ID before resolving its own credential. The loader never sees provider key. No real broker is implemented here. */
export type ScopedCredentialBroker={dispatchAuthorized(request:BrokerDispatchRequest):Promise<Response>};
type Runtime={mode:"MOCK_ONLY"|"APPROVED_REAL";executionId?:string;reviewedCodeSha?:string;runtimeArtifactSha?:string;broker?:ScopedCredentialBroker;operator:Db;observer:Db;owner:KeyPin;independent:KeyPin;
 // Deliberately no default fetch, env reader, database URL or credential factory.
 // MOCK_ONLY injects fake credentials/HTTP. APPROVED_REAL accepts only a scoped,
 // separately controlled broker that holds its own key outside this process.
 fetchOnce?:(url:string,init:RequestInit)=>Promise<Response>;
 resolveSecret?:(ref:typeof REVIEW_SECRET_REFERENCE)=>Promise<string>;
 retainPrivate:(r:Custody)=>Promise<{sha256:string;retained:true}>;
 clock:()=>string};
const MAX_BYTES=8*1024*1024,UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const canonical=(v:unknown):string=>{if(v===null||typeof v==="string"||typeof v==="boolean"||typeof v==="number"&&Number.isFinite(v))return JSON.stringify(v);if(Array.isArray(v))return "["+v.map(canonical).join(",")+"]";if(!v||typeof v!=="object"||Object.getPrototypeOf(v)!==Object.prototype)throw Error("INVALID_JSON");const x=v as Record<string,unknown>;return "{"+Object.keys(x).sort().map(k=>JSON.stringify(k)+":"+canonical(x[k])).join(",")+"}"};
const hash=(v:Uint8Array|string)=>createHash("sha256").update(v).digest("hex");
const keyHash=(k:KeyObject)=>hash(k.export({format:"der",type:"spki"}));
export const manifestBytes=(m:Manifest)=>Buffer.from(canonical(m));
export const approvalBytes=(a:Approval)=>Buffer.from(canonical(a));
const validTime=(s:string)=>Number.isFinite(Date.parse(s))&&new Date(Date.parse(s)).toISOString()===s;
function authentic<T extends {principal:string;issuedAt:string;expiresAt:string}>(s:Signed<T>,pin:KeyPin,bytes:Buffer,now:number){
 if(pin.publicKey.asymmetricKeyType!=="ed25519"||s.body.principal!==pin.principal||!validTime(s.body.issuedAt)||!validTime(s.body.expiresAt)||Date.parse(s.body.issuedAt)>now||Date.parse(s.body.expiresAt)<=now||Date.parse(s.body.expiresAt)-Date.parse(s.body.issuedAt)>30*60_000||
 !/^[A-Za-z0-9+/]{86}==$/.test(s.signature)||!verify(null,bytes,pin.publicKey,Buffer.from(s.signature,"base64")))throw Error("ODDSMAKER_SHADOW_SIGNATURE_OR_EXPIRY");
}
const identitySql="select current_database() db,current_user role,session_user session,pg_backend_pid() pid,current_setting('server_version_num') version,not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ('candidate_releases','official_picks','nba_research_legs','nba_editorial_picks','sports_selections','edge_releases','research_feed_posts','community_posts') and (has_table_privilege(current_user,c.oid,'INSERT') or has_table_privilege(current_user,c.oid,'UPDATE') or has_table_privilege(current_user,c.oid,'DELETE') or has_table_privilege(current_user,c.oid,'TRUNCATE'))) and not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.proname in ('publish','publish_nba_research_leg','sports_publish_selection','sports_publish_automated','publish_nba_editorial_zone','oddsmaker_nfl_register','oddsmaker_attest_nba_research','oddsmaker_record_raw_attempt') and has_function_privilege(current_user,p.oid,'EXECUTE')) denied, exists(select 1 from pg_roles r where r.rolname=current_user and current_user=session_user and r.rolcanlogin and not(r.rolsuper or r.rolcreaterole or r.rolcreatedb or r.rolreplication or r.rolbypassrls) and not exists(select 1 from pg_auth_members m where m.member=r.oid) and not exists(select 1 from pg_database d where d.datname=current_database() and d.datdba=r.oid)) restricted_login";
type Identity={db:string;role:string;session:string;pid:number;version:string;denied:boolean;restricted_login:boolean};
/** The REAL gate never accepts SET ROLE from an elevated or unrelated login.
 * Dedicated login itself must have no elevated attributes, memberships (including
 * non-inheriting SET ROLE grants), DB ownership or publisher capabilities. */
export async function verifyProtectedDatabaseIdentity(db:Db,execution:Execution,expectedRole:"vq_oddsmaker_shadow_operator"|"vq_oddsmaker_shadow_observer",expectedSession:string){
 const row=(await db.query<Identity>(identitySql)).rows[0];
 if(!row||row.db!=="oddsmaker_fixture"||row.role!==expectedRole||row.session!==expectedSession||!Number.isSafeInteger(row.pid)||row.pid<1||!/^17\d{4}$/.test(row.version)||row.denied!==true||
  (execution==="REAL"&&(expectedSession!==expectedRole||row.session!==row.role||row.restricted_login!==true)))throw Error("ODDSMAKER_SHADOW_DATABASE_ISOLATION");
 return row;
}
const preflightSql="select private.oddsmaker_shadow_preflight($1::uuid,$2::uuid,$3::jsonb,$4::timestamptz,$5::bigint,$6) ok";
const claimSql="select private.oddsmaker_claim_shadow($1::uuid,$2::jsonb) claim";
const reserveSql="select private.oddsmaker_reserve_shadow($1::uuid,$2::uuid,$3::integer,$4) credits";
function quota(headers:Headers):Quota{
 const n=(k:string)=>{const v=headers.get(k);return v!==null&&/^\d{1,12}$/.test(v)&&Number.isSafeInteger(Number(v))?Number(v):null};
 return {last:n("x-requests-last"),used:n("x-requests-used"),remaining:n("x-requests-remaining")};
}
async function rawBody(response:Response,signal:AbortSignal){
 const declared=response.headers.get("content-length");if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>MAX_BYTES))throw Error("ODDSMAKER_SHADOW_BODY_LIMIT");
 if(!response.body)throw Error("ODDSMAKER_SHADOW_MISSING_BODY");
 const r=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
 try{while(true){if(signal.aborted)throw Error("ODDSMAKER_SHADOW_ABORTED");const next=await r.read();if(next.done)break;size+=next.value.byteLength;if(size>MAX_BYTES)throw Error("ODDSMAKER_SHADOW_BODY_LIMIT");chunks.push(next.value);}}
 catch{await r.cancel().catch(()=>{});throw Error("ODDSMAKER_SHADOW_BODY_FAILURE");}
 finally{r.releaseLock();}
 if(size<1)throw Error("ODDSMAKER_SHADOW_MISSING_BODY");
 const output=new Uint8Array(size);let offset=0;for(const c of chunks){output.set(c,offset);offset+=c.byteLength;}return output;
}
export async function runProtectedShadowPilot(input:{approval:Signed<Approval>;manifest:Signed<Manifest>;originalBytes:Uint8Array},runtime:Runtime):Promise<{batch:ShadowBatch;quota:Quota|null;receiptHash:string|null;outboundRequests:number}>{
 const a=input.approval.body,m=input.manifest.body,now=Date.parse(runtime.clock());
 if(!Number.isFinite(now)||a.version!=="oddsmaker-shadow-owner/v1"||m.version!=="oddsmaker-shadow-material/v1"||!["OFFLINE_SYNTHETIC","REAL"].includes(a.execution)||m.execution!==a.execution||runtime.mode!==(a.execution==="REAL"?"APPROVED_REAL":"MOCK_ONLY")||(a.execution==="REAL"&&(a.operatorSession!=="vq_oddsmaker_shadow_operator"||a.observerSession!=="vq_oddsmaker_shadow_observer"||!a.runtimeRunId||!/^\d+:1$/.test(a.runtimeRunId)||a.runtimeRunId!==runtime.executionId||!a.reviewedCodeSha||! /^[a-f0-9]{40}$/.test(a.reviewedCodeSha)||a.reviewedCodeSha!==runtime.reviewedCodeSha||!a.runtimeArtifactSha||! /^[a-f0-9]{64}$/.test(a.runtimeArtifactSha)||a.runtimeArtifactSha!==runtime.runtimeArtifactSha||!runtime.broker||typeof runtime.broker.dispatchAuthorized!=="function"||runtime.resolveSecret!==undefined||runtime.fetchOnce!==undefined))||a.database!=="oddsmaker_fixture"||a.maxCredits!==1||!UUID.test(a.approvalId)||!UUID.test(a.environmentId)||!Number.isSafeInteger(a.policyVersion)||a.policyVersion<1||runtime.owner.principal===runtime.independent.principal||keyHash(runtime.owner.publicKey)===keyHash(runtime.independent.publicKey))throw Error("ODDSMAKER_SHADOW_SCOPE");
 authentic(input.approval,runtime.owner,approvalBytes(a),now);authentic(input.manifest,runtime.independent,manifestBytes(m),now);
 if(Date.parse(a.expiresAt)>Date.parse(m.expiresAt)||a.manifestHash!==hash(manifestBytes(m))||!(input.originalBytes instanceof Uint8Array)||input.originalBytes.byteLength<1||input.originalBytes.byteLength>MAX_BYTES||hash(input.originalBytes)!==m.material.originalReceiptHash)throw Error("ODDSMAKER_SHADOW_ORIGINAL_CUSTODY");
 const plan=boundShadowPlan([[m.material]]);
 if(plan.length!==1||plan[0].credits!==1||a.scopeHash!==hash(canonical(plan))||(a.execution==="REAL"&&!a.pilotId)||(a.pilotId!==undefined&&!UUID.test(a.pilotId)))throw Error("ODDSMAKER_SHADOW_APPROVAL_SCOPE");
 return executeValidatedStage(a,plan,m.material.sourceStartsAt,runtime,now,a.pilotId?{pilotId:a.pilotId,stage:"RECHECK",sourceHash:m.material.originalReceiptHash}:undefined,{approval:input.approval,manifest:input.manifest});
}
type BaselineMaterial=Omit<TrustedShadowMaterial,"originalReceiptHash">;
type BaselineManifest={version:"oddsmaker-shadow-baseline-material/v1";execution:Execution;principal:string;material:BaselineMaterial;normalizedObservationHash:string;issuedAt:string;expiresAt:string};
type BaselineApproval=Omit<Approval,"version"|"pilotId">&{version:"oddsmaker-shadow-baseline-owner/v1";pilotId:string};
export const baselineManifestBytes=(m:BaselineManifest)=>Buffer.from(canonical(m));
export const baselineApprovalBytes=(a:BaselineApproval)=>Buffer.from(canonical(a));
/** Baseline binds normalized observation bytes, explicitly NOT original provider bytes.
 * The first authorized request creates the first upstream receipt; never SUPPORT. */
export function baselineScope(m:BaselineManifest){
 if(!/^[a-f0-9]{64}$/.test(m.normalizedObservationHash))throw Error("ODDSMAKER_BASELINE_OBSERVATION");
 const plan=boundShadowPlan([[{...m.material,originalReceiptHash:m.normalizedObservationHash}]]);
 return plan.map(p=>({...p,candidates:p.candidates.map(({originalReceiptHash:_,...c})=>({...c,normalizedObservationHash:m.normalizedObservationHash}))}));
}
export const baselineScopeHash=(m:BaselineManifest)=>hash(canonical(baselineScope(m)));
export async function runProtectedBaselineCapture(input:{approval:Signed<BaselineApproval>;manifest:Signed<BaselineManifest>;normalizedObservationBytes:Uint8Array},runtime:Runtime){
 const a=input.approval.body,m=input.manifest.body,now=Date.parse(runtime.clock());
 if(!Number.isFinite(now)||a.version!=="oddsmaker-shadow-baseline-owner/v1"||m.version!=="oddsmaker-shadow-baseline-material/v1"||!["OFFLINE_SYNTHETIC","REAL"].includes(a.execution)||m.execution!==a.execution||runtime.mode!==(a.execution==="REAL"?"APPROVED_REAL":"MOCK_ONLY")||(a.execution==="REAL"&&(a.operatorSession!=="vq_oddsmaker_shadow_operator"||a.observerSession!=="vq_oddsmaker_shadow_observer"||!a.runtimeRunId||!/^\d+:1$/.test(a.runtimeRunId)||a.runtimeRunId!==runtime.executionId||!a.reviewedCodeSha||! /^[a-f0-9]{40}$/.test(a.reviewedCodeSha)||a.reviewedCodeSha!==runtime.reviewedCodeSha||!a.runtimeArtifactSha||! /^[a-f0-9]{64}$/.test(a.runtimeArtifactSha)||a.runtimeArtifactSha!==runtime.runtimeArtifactSha||!runtime.broker||typeof runtime.broker.dispatchAuthorized!=="function"||runtime.resolveSecret!==undefined||runtime.fetchOnce!==undefined))||a.database!=="oddsmaker_fixture"||a.maxCredits!==1||!UUID.test(a.approvalId)||!UUID.test(a.environmentId)||!UUID.test(a.pilotId)||!Number.isSafeInteger(a.policyVersion)||a.policyVersion<1||runtime.owner.principal===runtime.independent.principal||keyHash(runtime.owner.publicKey)===keyHash(runtime.independent.publicKey))throw Error("ODDSMAKER_BASELINE_SCOPE");
 authentic(input.approval,runtime.owner,baselineApprovalBytes(a),now);authentic(input.manifest,runtime.independent,baselineManifestBytes(m),now);
 if(Date.parse(a.expiresAt)>Date.parse(m.expiresAt)||a.manifestHash!==hash(baselineManifestBytes(m))||!(input.normalizedObservationBytes instanceof Uint8Array)||input.normalizedObservationBytes.byteLength<1||input.normalizedObservationBytes.byteLength>MAX_BYTES||hash(input.normalizedObservationBytes)!==m.normalizedObservationHash)throw Error("ODDSMAKER_BASELINE_NORMALIZED_CUSTODY");
 const plan=baselineScope(m);
 if(plan.length!==1||plan[0].credits!==1||a.scopeHash!==hash(canonical(plan)))throw Error("ODDSMAKER_BASELINE_APPROVAL_SCOPE");
 const result=await executeValidatedStage(a,plan,m.material.sourceStartsAt,runtime,now,{pilotId:a.pilotId,stage:"BASELINE",sourceHash:m.normalizedObservationHash},{approval:input.approval,manifest:input.manifest});
 return {...result,baselineOutcome:result.receiptHash&&result.batch.receipts.length===1&&result.batch.receipts.every(r=>r.disposition==="SHADOW_RECHECK")?"BASELINE_CAPTURED" as const:"HOLD" as const,publisherPermit:false as const};
}
type StagePlan={sport:"nba"|"nfl";eventId:string;url:string;credits:number;candidates:ExactShadowCandidate[]};
type PairScope={pilotId:string;stage:"BASELINE"|"RECHECK";sourceHash:string};
async function executeValidatedStage(a:Approval|BaselineApproval,plan:StagePlan[],startsAt:string,runtime:Runtime,now:number,pair:PairScope|undefined,proof:{approval:Signed<Approval|BaselineApproval>;manifest:Signed<Manifest|BaselineManifest>}):Promise<{batch:ShadowBatch;quota:Quota|null;receiptHash:string|null;outboundRequests:number}>{
 const op=await verifyProtectedDatabaseIdentity(runtime.operator,a.execution,"vq_oddsmaker_shadow_operator",a.operatorSession),ob=await verifyProtectedDatabaseIdentity(runtime.observer,a.execution,"vq_oddsmaker_shadow_observer",a.observerSession);
 if(op.pid===ob.pid)throw Error("ODDSMAKER_SHADOW_DATABASE_ISOLATION");
 const pre=[a.environmentId,a.approvalId,JSON.stringify(plan),a.expiresAt,a.policyVersion,a.execution];
 const validate=async(db:Db)=>{const v=(await db.query<{ok:boolean}>(preflightSql,pre)).rows[0];if(v?.ok!==true)throw Error("ODDSMAKER_SHADOW_PREFLIGHT");
  if(pair){const p=(await db.query<{ok:boolean}>("select private.oddsmaker_two_step_preflight($1::uuid,$2::uuid,$3,$4) ok",[pair.pilotId,a.approvalId,pair.stage,pair.sourceHash])).rows[0];if(p?.ok!==true)throw Error("ODDSMAKER_TWO_STEP_PREFLIGHT");}
 };
 await validate(runtime.operator);await validate(runtime.observer);
 const counts=async()=>{const c=(await runtime.observer.query<{counts:unknown}>("select private.oddsmaker_shadow_counts() counts")).rows[0]?.counts;if(!Array.isArray(c)||c.length!==5||c.some(x=>!Number.isSafeInteger(x)||x<0))throw Error("ODDSMAKER_SHADOW_COUNT_SCOPE");return c;};
 const before=await counts();
 let claim:string|null=null,observedReservation=false,reportedQuota:Quota|null=null,receiptHash:string|null=null, dispatched=false;
 const sql:CommittedBudgetSql={async queryCommitted<T>(statement:string,params:readonly unknown[]){
  if(statement!==claimSql&&statement!==reserveSql)throw Error("ODDSMAKER_SHADOW_SQL_SCOPE");
  if(statement===reserveSql&&(params[1]!==claim||params[2]!==0||params[3]!==plan[0].url))throw Error("ODDSMAKER_SHADOW_RESERVATION_SCOPE");
  await runtime.operator.query("BEGIN");
  let result:{rows:T[]};try{result=await runtime.operator.query<T>(statement,params);await runtime.operator.query("COMMIT");}
  catch{await runtime.operator.query("ROLLBACK").catch(()=>{});throw Error("ODDSMAKER_SHADOW_SQL_FAILURE");}
  if(statement===claimSql){claim=(result.rows[0] as {claim?:string})?.claim??null;return result;}
  const visible=(await runtime.observer.query<{ok:boolean}>("select private.oddsmaker_shadow_reservation_seen($1::uuid,$2::uuid,$3) ok",[a.approvalId,claim,plan[0].url])).rows[0]?.ok;
  if(visible!==true)throw Error("ODDSMAKER_SHADOW_RESERVATION_NOT_COMMITTED");observedReservation=true;return result;
 }};
 const assertDispatchDeadline=(signal:AbortSignal)=>{
  const current=Date.parse(runtime.clock());
  if(signal.aborted||!Number.isFinite(current)||current<now||current>=Date.parse(a.expiresAt)||current>=Date.parse(startsAt))throw Error("ODDSMAKER_SHADOW_DISPATCH_DEADLINE");
 };
 const claims=await sql.queryCommitted<{claim:string}>(claimSql,[a.approvalId,JSON.stringify(plan)]);
 if(claims.rows.length!==1||!claim)throw Error("ODDSMAKER_SHADOW_CLAIM_MISSING");
 const batch=await new OddsApiShadowBatch(async request=>{
  if(request.url!==plan[0].url)throw Error("ODDSMAKER_SHADOW_DISPATCH_SCOPE");
  const reserved=await sql.queryCommitted<{credits:number}>(reserveSql,[a.approvalId,claim,0,request.url]);
  if(reserved.rows.length!==1||reserved.rows[0].credits!==1)throw Error("ODDSMAKER_SHADOW_RESERVATION_FAILED");
  assertDispatchDeadline(request.signal);
  if(!observedReservation||dispatched||request.signal.aborted||request.url!==plan[0].url||request.secretReference!==REVIEW_SECRET_REFERENCE )throw Error("ODDSMAKER_SHADOW_DISPATCH_SCOPE");
  await validate(runtime.observer);
  assertDispatchDeadline(request.signal);
  const url=new URL(request.url);
  if(url.protocol!=="https:"||url.hostname!=="api.the-odds-api.com"||url.port||url.username||url.password||url.hash||url.searchParams.has("apiKey")||!/^\/v4\/sports\/(basketball_nba|americanfootball_nfl)\/events\/[a-f0-9]{32}\/odds$/.test(url.pathname))throw Error("ODDSMAKER_SHADOW_PROVIDER_SCOPE");
  assertDispatchDeadline(request.signal);
  let response:Response,expectedUrl=request.url;
  if(a.execution==="REAL"){
   // No credential ever enters loader runtime. Broker must independently verify
   // signatures/pins, scope, active run, committed reservation and its own one-use
   // dispatch ledger, then apply fixed HTTPS/no redirects/retries inside isolation.
   if(!runtime.broker||!pair||!claim||runtime.resolveSecret!==undefined||runtime.fetchOnce!==undefined)throw Error("ODDSMAKER_SHADOW_BROKER_REQUIRED");
   assertDispatchDeadline(request.signal);dispatched=true;
   response=await runtime.broker.dispatchAuthorized({...proof,...pair,claimId:claim,ordinal:0,credits:1,plan,redactedUrl:request.url,method:"GET",redirect:"error",retry:0,signal:request.signal});
  }else{
   if(!runtime.resolveSecret||!runtime.fetchOnce||runtime.broker!==undefined)throw Error("ODDSMAKER_SHADOW_MOCK_TRANSPORT_REQUIRED");
   const secret=await runtime.resolveSecret(REVIEW_SECRET_REFERENCE);
   assertDispatchDeadline(request.signal);
   if(typeof secret!=="string"||!secret.trim()||secret.length>256||request.signal.aborted)throw Error("ODDSMAKER_SHADOW_SECRET");
   url.searchParams.set("apiKey",secret);expectedUrl=url.href;
   assertDispatchDeadline(request.signal);dispatched=true;
   response=await runtime.fetchOnce(url.href,{method:"GET",redirect:"error",signal:request.signal,headers:{Accept:"application/json"},cache:"no-store"});
  }
  if(response.redirected||response.url!==expectedUrl||request.signal.aborted)throw Error("ODDSMAKER_SHADOW_REDIRECT");
  const raw=await rawBody(response,request.signal),sha=hash(raw),q=quota(response.headers),retrievedAt=runtime.clock();
  if(!validTime(retrievedAt)||Date.parse(retrievedAt)<now)throw Error("ODDSMAKER_SHADOW_CLOCK");
  const kept=await runtime.retainPrivate({approvalId:a.approvalId,manifestHash:a.manifestHash,redactedUrl:request.url,retrievedAt,raw,sha256:sha,quota:q,status:response.status});
  if(kept?.retained!==true||kept.sha256!==sha)throw Error("ODDSMAKER_SHADOW_CUSTODY_FAILED");
  receiptHash=sha;reportedQuota=q;
  if(q.last===null||q.used===null||q.remaining===null||q.last>1||q.used<q.last)throw Error("ODDSMAKER_SHADOW_QUOTA_MISMATCH");
  return {status:response.status,body:raw};
 },runtime.clock,10000).run(plan.map(p=>({candidates:p.candidates})));
 if(canonical(await counts())!==canonical(before))throw Error("ODDSMAKER_SHADOW_PUBLICATION_CHANGED");
 if(batch.publisherPermit!==false||batch.receipts.some(r=>r.publisherPermit!==false||!["SHADOW_RECHECK","HOLD"].includes(r.disposition)))throw Error("ODDSMAKER_SHADOW_INVALID_OUTPUT");
 return {batch,quota:reportedQuota,receiptHash,outboundRequests:dispatched?1:0};
}

// Safe executable fixture entry: cannot be pointed at a REAL authorization.
export function runProtectedShadowFixture(input:Parameters<typeof runProtectedShadowPilot>[0],runtime:Runtime){
 if(input.approval.body.execution!=="OFFLINE_SYNTHETIC"||runtime.mode!=="MOCK_ONLY")throw Error("ODDSMAKER_SHADOW_FIXTURE_ONLY");
 return runProtectedShadowPilot(input,runtime);
}
export const protectedScopeHash=(m:TrustedShadowMaterial)=>hash(canonical(boundShadowPlan([[m]])));
