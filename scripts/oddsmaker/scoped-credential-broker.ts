import {createHash,createCipheriv,createDecipheriv,randomBytes,verify,type KeyObject} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {verifyTrustedHead,type HeadRequest,type HeadReceipt} from "./trusted-head.ts";
import {OddsApiShadowBatch,type ExactShadowCandidate} from "./odds-api-shadow-evidence.ts";
import {boundShadowPlan} from "./approved-shadow-pilot.ts";
import {approvalBytes,manifestBytes,baselineApprovalBytes,baselineManifestBytes,baselineScope,verifyProtectedDatabaseIdentity,type BrokerDispatchRequest,type ScopedCredentialBroker} from "./protected-shadow-runner.ts";
type Db={query<Row=Record<string,unknown>>(sql:string,params?:readonly unknown[]):Promise<{rows:Row[]}>};
type Pin={principal:string;publicKey:KeyObject};
type Pins={owner:Pin;independent:Pin;codeSha:string;artifactSha:string;runId:string;environmentId:string;pilotId:string;policyVersion:number};
export type Boundary={witness?:(request:HeadRequest,signal:AbortSignal)=>Promise<HeadReceipt>;mode:"OFFLINE_SYNTHETIC"|"BROKER_PROTECTED";observer:Db;pins:Pins;ledger:DatabaseSync;encryptionKey:Uint8Array;clock:()=>string;resolveSecret:()=>Promise<string>;fetchOnce:(url:string,init:RequestInit)=>Promise<Response>};
const sha=(x:string|Uint8Array)=>createHash("sha256").update(x).digest("hex");
const canonical=(v:unknown):string=>{if(v===null||typeof v==="string"||typeof v==="boolean"||typeof v==="number"&&Number.isFinite(v))return JSON.stringify(v);if(Array.isArray(v))return "["+v.map(canonical).join(",")+"]";if(!v||typeof v!=="object"||Object.getPrototypeOf(v)!==Object.prototype)throw Error("BROKER_INVALID_JSON");const r=v as Record<string,unknown>;return "{"+Object.keys(r).sort().map(k=>JSON.stringify(k)+":"+canonical(r[k])).join(",")+"}"};
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const iso=(s:string)=>Number.isFinite(Date.parse(s))&&new Date(Date.parse(s)).toISOString()===s;
const MAX=8*1024*1024;
/** Broker-owned database. Open under separate OS/custodian control, never in the loader.
 * Persistent storage and backup/rollback protection are deployment prerequisites.
 * In-memory is intentionally usable only by offline fixture tests. */
export function initializeBrokerLedger(db:DatabaseSync){
 db.exec("PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;");
 db.exec(`CREATE TABLE IF NOT EXISTS broker_dispatch (
 pilot TEXT NOT NULL,stage TEXT NOT NULL CHECK(stage IN ('BASELINE','RECHECK')),approval TEXT NOT NULL UNIQUE, claim TEXT NOT NULL UNIQUE, proof_hash TEXT NOT NULL,PRIMARY KEY(pilot,stage));
 CREATE TABLE IF NOT EXISTS broker_receipt (
 pilot TEXT NOT NULL,stage TEXT NOT NULL,raw_hash TEXT NOT NULL,iv BLOB NOT NULL,tag BLOB NOT NULL,ciphertext BLOB NOT NULL,aad TEXT NOT NULL,PRIMARY KEY(pilot,stage),FOREIGN KEY(pilot,stage) REFERENCES broker_dispatch(pilot,stage));
 CREATE TABLE IF NOT EXISTS broker_head (pilot TEXT NOT NULL,stage TEXT NOT NULL,head TEXT NOT NULL,receipt TEXT NOT NULL,PRIMARY KEY(pilot,stage),FOREIGN KEY(pilot,stage) REFERENCES broker_dispatch(pilot,stage));
 CREATE TRIGGER IF NOT EXISTS broker_head_update BEFORE UPDATE ON broker_head BEGIN SELECT RAISE(ABORT,'IMMUTABLE');END;
 CREATE TRIGGER IF NOT EXISTS broker_head_delete BEFORE DELETE ON broker_head BEGIN SELECT RAISE(ABORT,'IMMUTABLE');END;
 CREATE TABLE IF NOT EXISTS broker_hold (pilot TEXT NOT NULL,stage TEXT NOT NULL,reason TEXT NOT NULL,metadata TEXT NOT NULL,PRIMARY KEY(pilot,stage),FOREIGN KEY(pilot,stage) REFERENCES broker_dispatch(pilot,stage));
 CREATE TRIGGER IF NOT EXISTS broker_hold_update BEFORE UPDATE ON broker_hold BEGIN SELECT RAISE(ABORT,'IMMUTABLE');END;
 CREATE TRIGGER IF NOT EXISTS broker_hold_delete BEFORE DELETE ON broker_hold BEGIN SELECT RAISE(ABORT,'IMMUTABLE');END;
 CREATE TRIGGER IF NOT EXISTS broker_dispatch_update BEFORE UPDATE ON broker_dispatch BEGIN SELECT RAISE(ABORT,'IMMUTABLE');END;
 CREATE TRIGGER IF NOT EXISTS broker_dispatch_delete BEFORE DELETE ON broker_dispatch BEGIN SELECT RAISE(ABORT,'IMMUTABLE');END;
 CREATE TRIGGER IF NOT EXISTS broker_receipt_update BEFORE UPDATE ON broker_receipt BEGIN SELECT RAISE(ABORT,'IMMUTABLE');END;
 CREATE TRIGGER IF NOT EXISTS broker_receipt_delete BEFORE DELETE ON broker_receipt BEGIN SELECT RAISE(ABORT,'IMMUTABLE');END;`);
}
function signed(body:{principal:string;issuedAt:string;expiresAt:string},signature:string,bytes:Buffer,p:Pin,now:number){
 if(body.principal!==p.principal||p.publicKey.asymmetricKeyType!=="ed25519"||!iso(body.issuedAt)||!iso(body.expiresAt)||Date.parse(body.issuedAt)>now||Date.parse(body.expiresAt)<=now||Date.parse(body.expiresAt)-Date.parse(body.issuedAt)>1800000||!/^[A-Za-z0-9+/]{86}==$/.test(signature)||!verify(null,bytes,p.publicKey,Buffer.from(signature,"base64")))throw Error("BROKER_SIGNATURE_OR_EXPIRY");
}
type Sealed={raw_hash:string;iv:Uint8Array;tag:Uint8Array;ciphertext:Uint8Array;aad:string;approval:string;claim:string;proof_hash:string};
export function readBrokerReceipt(db:DatabaseSync,key:Uint8Array,pilot:string,stage:string){
 const r=db.prepare("SELECT r.raw_hash,r.iv,r.tag,r.ciphertext,r.aad,d.approval,d.claim,d.proof_hash FROM broker_receipt r JOIN broker_dispatch d ON d.pilot=r.pilot AND d.stage=r.stage WHERE r.pilot=? AND r.stage=?").get(pilot,stage) as Sealed|undefined;if(!r)throw Error("BROKER_RECEIPT_MISSING");
 const d=createDecipheriv("aes-256-gcm",key,r.iv);d.setAAD(Buffer.from(r.aad));d.setAuthTag(r.tag);
 const raw=Buffer.concat([d.update(r.ciphertext),d.final()]);if(sha(raw)!==r.raw_hash)throw Error("BROKER_RECEIPT_HASH");
 const metadata=JSON.parse(r.aad) as Record<string,unknown>;
 if(!metadata||metadata.pilot!==pilot||metadata.stage!==stage||metadata.rawHash!==r.raw_hash||metadata.approval!==r.approval||metadata.claim!==r.claim||metadata.proofHash!==r.proof_hash)throw Error("BROKER_RECEIPT_BINDING");
 return {raw,hash:r.raw_hash,metadata};
}
async function readBody(r:Response,signal:AbortSignal){
 const size=r.headers.get("content-length");if(size!==null&&(!/^\d+$/.test(size)||Number(size)>MAX))throw Error("BROKER_BODY_LIMIT");
 if(!r.body)throw Error("BROKER_BODY_MISSING");
 const reader=r.body.getReader(),chunks:Uint8Array[]=[];let n=0;
 try{while(true){if(signal.aborted)throw Error("BROKER_DEADLINE");const next=await reader.read();if(next.done)break;n+=next.value.byteLength;if(n>MAX)throw Error("BROKER_BODY_LIMIT");chunks.push(next.value);}}
 finally{if(signal.aborted||n>MAX)void reader.cancel().catch(()=>{});reader.releaseLock();}
 if(n===0)throw Error("BROKER_BODY_MISSING");return Buffer.concat(chunks);
}
/** Run only in an independently controlled broker process. This factory is not
 * a secret-bearing module to import into the workflow loader. No default network,
 * credentials, process launch, DB connection, or environment is created. */
export function createScopedBroker(b:Boundary):ScopedCredentialBroker{
 const {pins:p}=b;
 if(b.encryptionKey.byteLength!==32||p.owner.principal===p.independent.principal||sha(p.owner.publicKey.export({format:"der",type:"spki"}))===sha(p.independent.publicKey.export({format:"der",type:"spki"}))||!/^[a-f0-9]{40}$/.test(p.codeSha)||!/^[a-f0-9]{64}$/.test(p.artifactSha)||!/^\d+:1$/.test(p.runId)||!uuid.test(p.environmentId)||!uuid.test(p.pilotId)||!Number.isSafeInteger(p.policyVersion)||p.policyVersion<1)throw Error("BROKER_PIN_SCOPE");
 initializeBrokerLedger(b.ledger);
 const main=(b.ledger.prepare("PRAGMA database_list").all() as {name?:unknown;file?:unknown}[]).find(r=>r.name==="main");
 if(!["OFFLINE_SYNTHETIC","BROKER_PROTECTED"].includes(b.mode)||(b.mode==="BROKER_PROTECTED"&&(!main||typeof main.file!=="string"||!main.file)))throw Error("BROKER_DURABLE_STORAGE_REQUIRED");
 if(b.mode==="BROKER_PROTECTED"&&!b.witness)throw Error("BROKER_HEAD_REQUIRED");
 return {async dispatchAuthorized(req){
  // Independently derive scope from the signed manifest, never the loader plan.
  const a=req.approval.body,m=req.manifest.body,now=Date.parse(b.clock());
  const baseline=a.version==="oddsmaker-shadow-baseline-owner/v1"&&m.version==="oddsmaker-shadow-baseline-material/v1";
  const recheck=a.version==="oddsmaker-shadow-owner/v1"&&m.version==="oddsmaker-shadow-material/v1";
  if(!Number.isFinite(now)||!(baseline||recheck)||a.execution!=="REAL"||m.execution!=="REAL"||a.pilotId!==p.pilotId||req.pilotId!==p.pilotId||req.stage!==(baseline?"BASELINE":"RECHECK")||a.environmentId!==p.environmentId||a.policyVersion!==p.policyVersion||a.runtimeRunId!==p.runId||a.reviewedCodeSha!==p.codeSha||a.runtimeArtifactSha!==p.artifactSha||a.database!=="oddsmaker_fixture"||a.operatorSession!=="vq_oddsmaker_shadow_operator"||a.observerSession!=="vq_oddsmaker_shadow_observer"||!uuid.test(a.approvalId)||!uuid.test(req.claimId)||a.maxCredits!==1||req.credits!==1||req.ordinal!==0||req.method!=="GET"||req.redirect!=="error"||req.retry!==0)throw Error("BROKER_REQUEST_SCOPE");
  const ab=a.version==="oddsmaker-shadow-baseline-owner/v1"?baselineApprovalBytes(a):approvalBytes(a);
  const mb=m.version==="oddsmaker-shadow-baseline-material/v1"?baselineManifestBytes(m):manifestBytes(m);
  signed(a,req.approval.signature,ab,p.owner,now);signed(m,req.manifest.signature,mb,p.independent,now);
  const source=m.version==="oddsmaker-shadow-baseline-material/v1"?m.normalizedObservationHash:m.material.originalReceiptHash;
  const plan=m.version==="oddsmaker-shadow-baseline-material/v1"?baselineScope(m):boundShadowPlan([[m.material]]);
  if(Date.parse(a.expiresAt)>Date.parse(m.expiresAt)||a.manifestHash!==sha(mb)||a.scopeHash!==sha(canonical(plan))||canonical(plan)!==canonical(req.plan)||plan.length!==1||plan[0].credits!==1||plan[0].candidates.length!==1||source!==req.sourceHash||plan[0].url!==req.redactedUrl)throw Error("BROKER_SIGNED_SCOPE");
  const url=new URL(plan[0].url);if(url.protocol!=="https:"||url.hostname!=="api.the-odds-api.com"||url.port||url.username||url.password||url.hash||url.searchParams.has("apiKey"))throw Error("BROKER_DESTINATION");
  const deadline=()=>{const t=Date.parse(b.clock());if(req.signal.aborted||!Number.isFinite(t)||t<now||t>=Date.parse(a.expiresAt)||t>=Date.parse(m.material.sourceStartsAt))throw Error("BROKER_DEADLINE");};
  deadline();
  await verifyProtectedDatabaseIdentity(b.observer,"REAL","vq_oddsmaker_shadow_observer",a.observerSession);
  const check=async(s:string,args:readonly unknown[])=>{if((await b.observer.query<{ok:boolean}>(s,args)).rows[0]?.ok!==true)throw Error("BROKER_COMMITTED_SCOPE");};
  await check("select private.oddsmaker_shadow_preflight($1::uuid,$2::uuid,$3::jsonb,$4::timestamptz,$5::bigint,$6) ok",[a.environmentId,a.approvalId,JSON.stringify(plan),a.expiresAt,a.policyVersion,a.execution]);
  await check("select private.oddsmaker_two_step_preflight($1::uuid,$2::uuid,$3,$4) ok",[req.pilotId,a.approvalId,req.stage,source]);
  await check("select private.oddsmaker_shadow_reservation_seen($1::uuid,$2::uuid,$3) ok",[a.approvalId,req.claimId,req.redactedUrl]);
  if(recheck){
   const original=readBrokerReceipt(b.ledger,b.encryptionKey,p.pilotId,"BASELINE"),meta=original.metadata,q=meta.quota as Record<string,unknown>|null;
   const numeric=(v:unknown)=>typeof v==="string"&&/^\d{1,12}$/.test(v);
   if(original.hash!==source||meta.url!==req.redactedUrl||meta.status!==200||typeof meta.retrievedAt!=="string"||!iso(meta.retrievedAt)||!q||!numeric(q["x-requests-last"])||!numeric(q["x-requests-used"])||!numeric(q["x-requests-remaining"])||Number(q["x-requests-last"])>1||Number(q["x-requests-used"])<Number(q["x-requests-last"]))throw Error("BROKER_BASELINE_CUSTODY");
   // Independently re-evaluate original bytes with their recorded retrieval time,
   // not a caller assertion or the owner-admin matched flag.
   const retrieved=meta.retrievedAt;
   const verified=await new OddsApiShadowBatch(async()=>({status:200,body:original.raw}),()=>retrieved).run([{candidates:plan[0].candidates as ExactShadowCandidate[]}]);
   if(verified.publisherPermit!==false||verified.receipts.length!==1||verified.receipts[0].rawSha256!==source||verified.receipts[0].disposition!=="SHADOW_RECHECK")throw Error("BROKER_BASELINE_INELIGIBLE");
  }
  deadline();
  const proofHash=sha(canonical({approval:req.approval,manifest:req.manifest,claim:req.claimId,url:req.redactedUrl,stage:req.stage}));
  // Autocommit before resolving the credential. Unique pilot/stage, approval
  // and claim blocks concurrent/replayed calls; failed/ambiguous calls never reset.
  let begun=false;try{b.ledger.exec("BEGIN IMMEDIATE");begun=true;b.ledger.prepare("INSERT INTO broker_dispatch VALUES (?,?,?,?,?)").run(p.pilotId,req.stage,a.approvalId,req.claimId,proofHash);b.ledger.exec("COMMIT");begun=false;}catch{if(begun)try{b.ledger.exec("ROLLBACK");}catch{}throw Error("BROKER_ALREADY_CONSUMED");}
  const ctl=new AbortController(),abort=()=>ctl.abort(),timer=setTimeout(abort,10000);
  req.signal.addEventListener("abort",abort,{once:true});if(req.signal.aborted)abort();
  try{
   deadline();
   if(b.witness){
    const {signal:_,...dispatch}=req;const headRequest={dispatch,proofHash,nonce:randomBytes(32).toString("hex")};
    const receipt=await b.witness(headRequest,ctl.signal);deadline();if(ctl.signal.aborted)throw Error("BROKER_HEAD_EXPIRED");
    const head=verifyTrustedHead(receipt,headRequest,p,b.clock);
    if(req.stage==="RECHECK"){const previous=b.ledger.prepare("SELECT head FROM broker_head WHERE pilot=? AND stage='BASELINE'").get(p.pilotId) as {head:string}|undefined;if(!previous||receipt.body.previousHead!==previous.head)throw Error("BROKER_HEAD_CHAIN");}
    b.ledger.prepare("INSERT INTO broker_head VALUES (?,?,?,?)").run(p.pilotId,req.stage,head,JSON.stringify(receipt));
   }
   const secret=await b.resolveSecret();deadline();
   if(ctl.signal.aborted||typeof secret!=="string"||!secret.trim()||secret.length>256)throw Error("BROKER_SECRET_OR_DEADLINE");
   url.searchParams.set("apiKey",secret);
   // Do not propagate upstream exceptions or actual response.url to caller.
   const bounded=<T>(work:Promise<T>)=>new Promise<T>((resolve,reject)=>{const stop=()=>reject(Error("BROKER_DEADLINE"));if(ctl.signal.aborted){stop();return;}ctl.signal.addEventListener("abort",stop,{once:true});work.then(resolve,reject).finally(()=>ctl.signal.removeEventListener("abort",stop));});
   const upstream=await bounded(b.fetchOnce(url.href,{method:"GET",redirect:"error",cache:"no-store",headers:{Accept:"application/json"},signal:ctl.signal}));
   if(ctl.signal.aborted||upstream.redirected||upstream.url!==url.href)throw Error("BROKER_REDIRECT");
   const raw=await bounded(readBody(upstream,ctl.signal));deadline();if(ctl.signal.aborted)throw Error("BROKER_DEADLINE");
   const h=new Headers();for(const name of ["x-requests-last","x-requests-used","x-requests-remaining"]){const v=upstream.headers.get(name);if(v!==null&&/^\d{1,12}$/.test(v))h.set(name,v);}
   const quota=Object.fromEntries(h.entries()),rawHash=sha(raw),aad=canonical({pilot:p.pilotId,stage:req.stage,approval:a.approvalId,claim:req.claimId,proofHash,rawHash,url:req.redactedUrl,retrievedAt:b.clock(),status:upstream.status,quota});
   if(raw.includes(Buffer.from(secret))||raw.includes(Buffer.from(encodeURIComponent(secret)))){
    b.ledger.prepare("INSERT INTO broker_hold VALUES (?,?,?,?)").run(p.pilotId,req.stage,"SECRET_ECHO",canonical({approval:a.approvalId,claim:req.claimId,proofHash,status:upstream.status,quota,retrievedAt:b.clock()}));
    throw Error("BROKER_SECRET_ECHO");
   }
   const iv=randomBytes(12),c=createCipheriv("aes-256-gcm",b.encryptionKey,iv);c.setAAD(Buffer.from(aad));const ciphertext=Buffer.concat([c.update(raw),c.final()]);
   b.ledger.prepare("INSERT INTO broker_receipt VALUES (?,?,?,?,?,?,?)").run(p.pilotId,req.stage,rawHash,iv,c.getAuthTag(),ciphertext,aad);
   if(readBrokerReceipt(b.ledger,b.encryptionKey,p.pilotId,req.stage).hash!==rawHash)throw Error("BROKER_CUSTODY");
   deadline();if(ctl.signal.aborted)throw Error("BROKER_DEADLINE");
   const result=new Response(raw,{status:upstream.status,headers:h});Object.defineProperty(result,"url",{value:req.redactedUrl});return result;
  }catch{throw Error("BROKER_DISPATCH_HELD_NO_RETRY");}
  finally{clearTimeout(timer);req.signal.removeEventListener("abort",abort);}
 }};
}
