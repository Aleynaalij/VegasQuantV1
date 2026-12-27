// Manual protected workflow entry only; never imported by production app/scheduler.
import {createHash} from "node:crypto";
import {readFile,realpath} from "node:fs/promises";
import {join,relative} from "node:path";
import {pathToFileURL} from "node:url";
import {runProtectedTwoStep,type ProtectedTwoStepInput} from "./protected-two-step.ts";
async function main(){
 if(process.env.GITHUB_ACTIONS!=="true"||process.env.GITHUB_EVENT_NAME!=="workflow_dispatch"||process.env.GITHUB_RUN_ATTEMPT!=="1"||!/^\d+$/.test(process.env.GITHUB_RUN_ID??"")||process.env.ODDSMAKER_PROTECTED_LIVE_ENABLED!=="exact-owner-approved-one-pilot"||!process.env.RUNNER_TEMP||!process.env.ODDSMAKER_REVIEW_RUNTIME_SHA256||!/^[a-f0-9]{64}$/.test(process.env.ODDSMAKER_REVIEW_RUNTIME_SHA256))throw Error("PROTECTED_RUNTIME_NOT_AUTHORIZED");
 // No arbitrary URL, inline workflow input, chat attachment or provider key in args.
 // The separately reviewed private control plane must inject this exact module
 // and its pinned digest. Absent/unreviewed modules fail closed before any call.
 const root=await realpath(process.env.RUNNER_TEMP),path=await realpath(join(root,"oddsmaker-reviewed-runtime.mjs"));
 if(relative(root,path)!=="oddsmaker-reviewed-runtime.mjs")throw Error("PROTECTED_RUNTIME_PATH");
 const bytes=await readFile(path);
 if(createHash("sha256").update(bytes).digest("hex")!==process.env.ODDSMAKER_REVIEW_RUNTIME_SHA256)throw Error("PROTECTED_RUNTIME_DIGEST");
 const m=await import(pathToFileURL(path).href) as {loadProtectedTwoStep?:()=>Promise<ProtectedTwoStepInput>};
 if(typeof m.loadProtectedTwoStep!=="function")throw Error("PROTECTED_RUNTIME_MODULE");
 const input=await m.loadProtectedTwoStep();
 if(input.baseline.approval.body.execution!=="REAL"||input.runtime.mode!=="APPROVED_REAL"||input.baseline.approval.body.pilotId!==process.env.ODDSMAKER_PILOT_ID)throw Error("PROTECTED_RUNTIME_SCOPE");
 // Resolver called only after both exact authorization checks and persisted
 // reservation witness. No key or full authenticated URL is ever printed.
 const result=await runProtectedTwoStep({...input,runtime:{...input.runtime,executionId:process.env.GITHUB_RUN_ID+":1",
  async resolveSecret(ref){if(ref!=="ODDS_API_REVIEWER_SECRET"||!process.env.ODDS_API_REVIEWER_SECRET)throw Error("PROTECTED_SECRET_UNAVAILABLE");return process.env.ODDS_API_REVIEWER_SECRET;},
  fetchOnce:(url,init)=>fetch(url,init)}});
 console.log(JSON.stringify({outcome:result.outcome,creditsReserved:result.creditsReserved,requestsAttempted:result.requestsAttempted,outboundRequests:result.outboundRequests,publisherPermit:false}));
}
main().catch(()=>{console.error("Protected shadow pilot stopped. Check private reviewed runtime evidence; no retry.");process.exitCode=1;});
