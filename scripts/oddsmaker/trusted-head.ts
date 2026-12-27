import {createHash,verify,sign,type KeyObject} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {approvalBytes,manifestBytes,baselineApprovalBytes,baselineManifestBytes,baselineScope,verifyProtectedDatabaseIdentity,type BrokerDispatchRequest} from "./protected-shadow-runner.ts";
import {boundShadowPlan} from "./approved-shadow-pilot.ts";
type Wire=Omit<BrokerDispatchRequest,"signal">;
export type HeadRequest={dispatch:Wire;proofHash:string;nonce:string};
type Pins={owner:{principal:string;publicKey:KeyObject};independent:{principal:string;publicKey:KeyObject};codeSha:string;artifactSha:string;runId:string;environmentId:string;pilotId:string;policyVersion:number};
type ReceiptBody={version:"oddsmaker-trusted-head/v1";principal:string;runId:string;pilotId:string;stage:"BASELINE"|"RECHECK";approvalId:string;claimId:string;proofHash:string;nonce:string;previousHead:string|null;head:string;issuedAt:string};
export type HeadReceipt={body:ReceiptBody;signature:string};
type Db={query<Row=Record<string,unknown>>(sql:string,params?:readonly unknown[]):Promise<{rows:Row[]}>};
const sha=(v:Uint8Array|string)=>createHash("sha256").update(v).digest("hex");
const canonical=(v:unknown):string=>{if(v===null||typeof v==="string"||typeof v==="boolean"||typeof v==="number"&&Number.isFinite(v))return JSON.stringify(v);if(Array.isArray(v))return "["+v.map(canonical).join(",")+"]";if(!v||typeof v!=="object"||Object.getPrototypeOf(v)!==Object.prototype)throw Error("HEAD_JSON");const r=v as Record<string,unknown>;return "{"+Object.keys(r).sort().map(k=>JSON.stringify(k)+":"+canonical(r[k])).join(",")+"}"};
const bytes=(v:unknown)=>Buffer.from(canonical(v));
const iso=(s:string)=>Number.isFinite(Date.parse(s))&&new Date(Date.parse(s)).toISOString()===s;
const validSha=(s:string)=>/^[a-f0-9]{64}$/.test(s);
export function dispatchProofHash(r:Wire){return sha(canonical({approval:r.approval,manifest:r.manifest,claim:r.claimId,url:r.redactedUrl,stage:r.stage}));}
export function verifyTrustedHead(receipt:HeadReceipt,request:HeadRequest,p:Pins,clock:()=>string){
 const r=receipt.body,d=request.dispatch,t=Date.parse(clock());if(!Number.isFinite(t)||r.version!=="oddsmaker-trusted-head/v1"||r.principal!==p.independent.principal||r.runId!==p.runId||r.pilotId!==p.pilotId||r.stage!==d.stage||r.approvalId!==d.approval.body.approvalId||r.claimId!==d.claimId||r.proofHash!==request.proofHash||r.nonce!==request.nonce||!validSha(r.head)||(r.stage==="BASELINE"?r.previousHead!==null:typeof r.previousHead!=="string"||!validSha(r.previousHead))||r.head!==sha(canonical({previous:r.previousHead,proof:r.proofHash,nonce:r.nonce,runId:r.runId,pilotId:r.pilotId,stage:r.stage,issuedAt:r.issuedAt}))||!iso(r.issuedAt)||Date.parse(r.issuedAt)>t||t-Date.parse(r.issuedAt)>10000||t>=Date.parse(d.approval.body.expiresAt)||!verify(null,bytes(r),p.independent.publicKey,Buffer.from(receipt.signature,"base64")))throw Error("HEAD_RECEIPT_INVALID");
 return r.head;
}
/** Independent witness process, with independent key, DB observer and ledger.
 * Rollback of this separate store remains an operational trust boundary. */
export function createTrustedHead(x:{mode:"OFFLINE_SYNTHETIC"|"PROTECTED";pins:Pins;observer:Db;ledger:DatabaseSync;signer:KeyObject;clock:()=>string}){
 const p=x.pins,fp=(k:KeyObject)=>sha(k.export({format:"der",type:"spki"}));if(x.signer.type!=="private"||x.signer.asymmetricKeyType!=="ed25519"||p.owner.principal===p.independent.principal||fp(p.owner.publicKey)===fp(p.independent.publicKey))throw Error("HEAD_KEYS");
 // Check the private signer actually matches the independently enrolled public pin.
 const challenge=Buffer.from("oddsmaker-witness-key-check/v1");if(!verify(null,challenge,p.independent.publicKey,sign(null,challenge,x.signer)))throw Error("HEAD_KEYS");
 x.ledger.exec("PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS trusted_head(pilot TEXT NOT NULL,stage TEXT NOT NULL,approval TEXT UNIQUE NOT NULL,claim TEXT UNIQUE NOT NULL,proof TEXT NOT NULL,head TEXT UNIQUE NOT NULL,receipt TEXT NOT NULL,PRIMARY KEY(pilot,stage)); CREATE TRIGGER IF NOT EXISTS trusted_head_update BEFORE UPDATE ON trusted_head BEGIN SELECT RAISE(ABORT,'IMMUTABLE');END; CREATE TRIGGER IF NOT EXISTS trusted_head_delete BEFORE DELETE ON trusted_head BEGIN SELECT RAISE(ABORT,'IMMUTABLE');END;");
 const main=(x.ledger.prepare("PRAGMA database_list").all() as {name?:unknown;file?:unknown}[]).find(r=>r.name==="main");
 if(!["OFFLINE_SYNTHETIC","PROTECTED"].includes(x.mode)||(x.mode==="PROTECTED"&&(!main||typeof main.file!=="string"||!main.file)))throw Error("HEAD_DURABLE_STORAGE_REQUIRED");
 return async(req:HeadRequest,signal:AbortSignal):Promise<HeadReceipt>=>{
  const d=req.dispatch,a=d.approval.body,m=d.manifest.body,now=Date.parse(x.clock());
  const baseline=a.version==="oddsmaker-shadow-baseline-owner/v1"&&m.version==="oddsmaker-shadow-baseline-material/v1";
  const recheck=a.version==="oddsmaker-shadow-owner/v1"&&m.version==="oddsmaker-shadow-material/v1";
  if(!Number.isFinite(now)||!(baseline||recheck)||a.execution!=="REAL"||m.execution!=="REAL"||a.principal!==p.owner.principal||m.principal!==p.independent.principal||a.pilotId!==p.pilotId||d.pilotId!==p.pilotId||d.stage!==(baseline?"BASELINE":"RECHECK")||a.environmentId!==p.environmentId||a.runtimeRunId!==p.runId||a.reviewedCodeSha!==p.codeSha||a.runtimeArtifactSha!==p.artifactSha||a.policyVersion!==p.policyVersion||a.database!=="oddsmaker_fixture"||a.operatorSession!=="vq_oddsmaker_shadow_operator"||a.observerSession!=="vq_oddsmaker_shadow_observer"||a.maxCredits!==1||d.credits!==1||d.ordinal!==0||d.method!=="GET"||d.redirect!=="error"||d.retry!==0||!validSha(req.nonce)||req.proofHash!==dispatchProofHash(d))throw Error("HEAD_SCOPE");
  const ab=a.version==="oddsmaker-shadow-baseline-owner/v1"?baselineApprovalBytes(a):approvalBytes(a),mb=m.version==="oddsmaker-shadow-baseline-material/v1"?baselineManifestBytes(m):manifestBytes(m);
  for(const [body,sig,pub,data] of [[a,d.approval.signature,p.owner.publicKey,ab],[m,d.manifest.signature,p.independent.publicKey,mb]] as const){if(!iso(body.issuedAt)||!iso(body.expiresAt)||Date.parse(body.issuedAt)>now||Date.parse(body.expiresAt)<=now||Date.parse(body.expiresAt)-Date.parse(body.issuedAt)>1800000||!verify(null,data,pub,Buffer.from(sig,"base64")))throw Error("HEAD_SIGNATURE");}
  const plan=m.version==="oddsmaker-shadow-baseline-material/v1"?baselineScope(m):boundShadowPlan([[m.material]]),source=m.version==="oddsmaker-shadow-baseline-material/v1"?m.normalizedObservationHash:m.material.originalReceiptHash;
  if(a.manifestHash!==sha(mb)||a.scopeHash!==sha(canonical(plan))||Date.parse(a.expiresAt)>Date.parse(m.expiresAt)||plan.length!==1||plan[0].credits!==1||plan[0].candidates.length!==1||canonical(plan)!==canonical(d.plan)||d.redactedUrl!==plan[0].url||d.sourceHash!==source)throw Error("HEAD_EXACT_SCOPE");
  await verifyProtectedDatabaseIdentity(x.observer,"REAL","vq_oddsmaker_shadow_observer",a.observerSession);
  const check=async(s:string,args:readonly unknown[])=>{if((await x.observer.query<{ok:boolean}>(s,args)).rows[0]?.ok!==true)throw Error("HEAD_NOT_COMMITTED");};
  await check("select private.oddsmaker_shadow_preflight($1::uuid,$2::uuid,$3::jsonb,$4::timestamptz,$5::bigint,$6) ok",[a.environmentId,a.approvalId,JSON.stringify(plan),a.expiresAt,a.policyVersion,a.execution]);
  await check("select private.oddsmaker_two_step_preflight($1::uuid,$2::uuid,$3,$4) ok",[d.pilotId,a.approvalId,d.stage,source]);
  await check("select private.oddsmaker_shadow_reservation_seen($1::uuid,$2::uuid,$3) ok",[a.approvalId,d.claimId,d.redactedUrl]);
  const issuedAt=x.clock();if(signal.aborted||!iso(issuedAt)||Date.parse(issuedAt)<now||Date.parse(issuedAt)>=Date.parse(a.expiresAt)||Date.parse(issuedAt)>=Date.parse(m.material.sourceStartsAt))throw Error("HEAD_EXPIRED");
  let began=false;try{
   x.ledger.exec("BEGIN IMMEDIATE");began=true;
   const prior=x.ledger.prepare("SELECT head FROM trusted_head WHERE pilot=? AND stage='BASELINE'").get(p.pilotId) as {head:string}|undefined;
   if(recheck&&!prior||baseline&&prior)throw Error("HEAD_STAGE_ORDER");
   const head=sha(canonical({previous:prior?.head??null,proof:req.proofHash,nonce:req.nonce,runId:p.runId,pilotId:p.pilotId,stage:d.stage,issuedAt}));
   const body:ReceiptBody={version:"oddsmaker-trusted-head/v1",principal:p.independent.principal,runId:p.runId,pilotId:p.pilotId,stage:d.stage,approvalId:a.approvalId,claimId:d.claimId,proofHash:req.proofHash,nonce:req.nonce,previousHead:prior?.head??null,head,issuedAt};
   const receipt={body,signature:sign(null,bytes(body),x.signer).toString("base64")};
   x.ledger.prepare("INSERT INTO trusted_head VALUES (?,?,?,?,?,?,?)").run(p.pilotId,d.stage,a.approvalId,d.claimId,req.proofHash,head,json(receipt));
   x.ledger.exec("COMMIT");began=false;return receipt;
  }catch{if(began)try{x.ledger.exec("ROLLBACK");}catch{}throw Error("HEAD_ALREADY_CONSUMED_OR_INVALID");}
 };
}
const json=JSON.stringify;
