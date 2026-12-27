import {createHash} from "node:crypto";
import {runProtectedBaselineCapture,runProtectedShadowPilot} from "./protected-shadow-runner.ts";
type Baseline=Parameters<typeof runProtectedBaselineCapture>[0];
type Recheck=Parameters<typeof runProtectedShadowPilot>[0];
type Runtime=Parameters<typeof runProtectedShadowPilot>[1];
export type ProtectedTwoStepInput={baseline:Baseline;runtime:Runtime;
 // Trusted private control plane. Must deliver only a newly independently
 // reviewed and owner-signed packet + exact original bytes from private readback.
 // Owner-admin must link the separate approval and receipt in SAME disposable DB.
 awaitRecheck:(notice:{pilotId:string;baselineReceiptHash:string;expiresAt:string},signal:AbortSignal)=>Promise<Recheck|null>};
const sha=(b:Uint8Array)=>createHash("sha256").update(b).digest("hex");
/** Single execution/DB lifetime; never resumes a crashed workflow. No default
 * credential resolver, signing key, database connection or provider transport. */
export async function runProtectedTwoStep(input:ProtectedTwoStepInput){
 const a=input.baseline.approval.body;
 const baseline=await runProtectedBaselineCapture(input.baseline,input.runtime);
 const stopped=(reason:string)=>({outcome:"HOLD" as const,reason,baselineReceiptHash:baseline.receiptHash,creditsReserved:baseline.batch.creditsReserved,requestsAttempted:baseline.batch.requestsAttempted,outboundRequests:baseline.outboundRequests,publisherPermit:false as const});
 if(baseline.baselineOutcome!=="BASELINE_CAPTURED"||!baseline.receiptHash)return stopped("BASELINE_NOT_EXACT");
 const capturedAt=Date.parse(input.runtime.clock()),remaining=Date.parse(a.expiresAt)-capturedAt;
 if(!Number.isFinite(remaining)||remaining<=0||remaining>30*60_000)return stopped("PILOT_EXPIRED");
 const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined,packet:Recheck|null=null;
 try{packet=await Promise.race([input.awaitRecheck({pilotId:a.pilotId,baselineReceiptHash:baseline.receiptHash,expiresAt:a.expiresAt},controller.signal),new Promise<null>(resolve=>{timer=setTimeout(()=>{controller.abort();resolve(null)},remaining)})]);}
 catch{return stopped("RECHECK_HANDOFF_UNAVAILABLE");}
 finally{if(timer!==undefined)clearTimeout(timer);controller.abort();}
 if(!packet)return stopped("RECHECK_NOT_AUTHORIZED");
 const re=packet.approval.body;
 if(Date.parse(input.runtime.clock())>=Date.parse(a.expiresAt)||re.pilotId!==a.pilotId||re.approvalId===a.approvalId||re.environmentId!==a.environmentId||re.execution!==a.execution||re.policyVersion!==a.policyVersion||re.runtimeRunId!==a.runtimeRunId||re.reviewedCodeSha!==a.reviewedCodeSha||re.runtimeArtifactSha!==a.runtimeArtifactSha||re.operatorSession!==a.operatorSession||re.observerSession!==a.observerSession||Date.parse(re.issuedAt)<capturedAt||Date.parse(re.expiresAt)>Date.parse(a.expiresAt)||!(packet.originalBytes instanceof Uint8Array)||sha(packet.originalBytes)!==baseline.receiptHash)return stopped("RECHECK_SCOPE_MISMATCH");
 const checked=await runProtectedShadowPilot(packet,input.runtime);
 const total=baseline.batch.creditsReserved+checked.batch.creditsReserved,requests=baseline.batch.requestsAttempted+checked.batch.requestsAttempted,outboundRequests=baseline.outboundRequests+checked.outboundRequests;
 if(total>2||requests>2||outboundRequests>2||checked.batch.publisherPermit!==false)throw Error("ODDSMAKER_TWO_STEP_CAP");
 return {outcome:checked.batch.receipts.length===1&&checked.batch.receipts.every(r=>r.disposition==="SHADOW_RECHECK")?"SHADOW_RECHECK" as const:"HOLD" as const,baselineReceiptHash:baseline.receiptHash,recheckReceiptHash:checked.receiptHash,creditsReserved:total,requestsAttempted:requests,outboundRequests,publisherPermit:false as const};
}
