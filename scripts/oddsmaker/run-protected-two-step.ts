// Manual protected workflow entry only; never imported by production app/scheduler.
import {createHash} from "node:crypto";
import {readFile,realpath} from "node:fs/promises";
import {join,relative} from "node:path";
import {pathToFileURL} from "node:url";
import {runProtectedTwoStep,type ProtectedTwoStepInput} from "./protected-two-step.ts";
import {assertBrokerOnlyEnvironment,loadBrokerOnlyRuntime} from "./protected-runtime-boundary.ts";
async function main(){
 assertBrokerOnlyEnvironment(process.env);
 if(process.env.GITHUB_ACTIONS!=="true"||process.env.GITHUB_EVENT_NAME!=="workflow_dispatch"||process.env.GITHUB_RUN_ATTEMPT!=="1"||! /^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA??"")||process.env.ODDSMAKER_APPROVED_SHA!==process.env.GITHUB_SHA||!/^\d+$/.test(process.env.GITHUB_RUN_ID??"")||process.env.ODDSMAKER_PROTECTED_LIVE_ENABLED!=="exact-owner-approved-one-pilot"||!process.env.RUNNER_TEMP||!process.env.ODDSMAKER_REVIEW_RUNTIME_SHA256||!/^[a-f0-9]{64}$/.test(process.env.ODDSMAKER_REVIEW_RUNTIME_SHA256))throw Error("PROTECTED_RUNTIME_NOT_AUTHORIZED");
 // No arbitrary URL, inline workflow input, chat attachment or provider key in args.
 // The separately reviewed private control plane must inject this exact module
 // and its pinned digest. Absent/unreviewed modules fail closed before any call.
 const root=await realpath(process.env.RUNNER_TEMP),path=await realpath(join(root,"oddsmaker-reviewed-runtime.mjs"));
 if(relative(root,path)!=="oddsmaker-reviewed-runtime.mjs")throw Error("PROTECTED_RUNTIME_PATH");
 const bytes=await readFile(path);
 if(createHash("sha256").update(bytes).digest("hex")!==process.env.ODDSMAKER_REVIEW_RUNTIME_SHA256)throw Error("PROTECTED_RUNTIME_DIGEST");
 // Module is a separately reviewed self-contained bundle; digest alone is NOT
 // transitive dependency review. No provider credential or default fetch here.
 const input=await loadBrokerOnlyRuntime(process.env,async()=>{
  const m=await import(pathToFileURL(path).href) as {loadProtectedTwoStep?:()=>Promise<ProtectedTwoStepInput>};
  if(typeof m.loadProtectedTwoStep!=="function")throw Error("PROTECTED_RUNTIME_MODULE");
  return m.loadProtectedTwoStep();
 });
 if(input.baseline.approval.body.execution!=="REAL"||input.baseline.approval.body.pilotId!==process.env.ODDSMAKER_PILOT_ID)throw Error("PROTECTED_RUNTIME_SCOPE");
 const result=await runProtectedTwoStep({...input,runtime:{...input.runtime,executionId:process.env.GITHUB_RUN_ID+":1",reviewedCodeSha:process.env.GITHUB_SHA,runtimeArtifactSha:process.env.ODDSMAKER_REVIEW_RUNTIME_SHA256}});
 console.log(JSON.stringify({outcome:result.outcome,creditsReserved:result.creditsReserved,requestsAttempted:result.requestsAttempted,outboundRequests:result.outboundRequests,publisherPermit:false}));
}
main().catch(()=>{console.error("Protected shadow pilot stopped. Check private reviewed runtime evidence; no retry.");process.exitCode=1;});
