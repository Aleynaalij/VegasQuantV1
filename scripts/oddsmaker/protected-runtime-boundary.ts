import type {ProtectedTwoStepInput} from "./protected-two-step.ts";
/** No provider credential may exist in this loader process. Treat any legacy
 * key variable as fatal BEFORE import; a real broker lives outside this process. */
export function assertBrokerOnlyEnvironment(env:Readonly<Record<string,string|undefined>>){
 if(["ODDS_API_REVIEWER_SECRET","ODDS_API_KEY","ODDS_API_TOKEN"].some(key=>Object.hasOwn(env,key)&&env[key]!==undefined))throw Error("PROTECTED_LOADER_PROVIDER_SECRET_FORBIDDEN");
}
export async function loadBrokerOnlyRuntime(env:Readonly<Record<string,string|undefined>>,load:()=>Promise<ProtectedTwoStepInput>){
 assertBrokerOnlyEnvironment(env);
 const input=await load();
 assertBrokerOnlyEnvironment(env);
 if(input.runtime.mode!=="APPROVED_REAL"||typeof input.runtime.broker?.dispatchAuthorized!=="function"||input.runtime.resolveSecret!==undefined||input.runtime.fetchOnce!==undefined)throw Error("PROTECTED_SCOPED_BROKER_REQUIRED");
 return input;
}
