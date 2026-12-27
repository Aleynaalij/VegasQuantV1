// Synthetic child process only; no real provider transport or external keys.
import {readFileSync,appendFileSync} from "node:fs";
import {createPublicKey,createPrivateKey} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {createScopedBroker} from "../../scripts/oddsmaker/scoped-credential-broker.ts";
import {createTrustedHead,type HeadRequest,type HeadReceipt} from "../../scripts/oddsmaker/trusted-head.ts";
import {privateRpcClient,privateRpcServer} from "../../scripts/oddsmaker/private-authenticated-rpc.ts";
import {hostedBrokerServer} from "../../scripts/oddsmaker/hosted-broker-bridge.ts";
const c=JSON.parse(process.env.SYNTHETIC_HOST_FIXTURE??"null");
if(!c||process.env.ODDSMAKER_PROTECTED_LIVE_ENABLED||!["broker","witness"].includes(c.role))throw Error("FIXTURE_ONLY");
const pins={...c.pins,owner:{principal:"owner",publicKey:createPublicKey(c.ownerPublic)},independent:{principal:"custodian",publicKey:createPublicKey(c.custodianPublic)}};
const observer={async query<T=Record<string,unknown>>(statement:string,params?:readonly unknown[]):Promise<{rows:T[]}>{
 let row:unknown;
 if(statement.includes("current_database() db"))row={db:"oddsmaker_fixture",role:"vq_oddsmaker_shadow_observer",session:"vq_oddsmaker_shadow_observer",restricted_login:true,pid:process.pid,version:"170012",denied:true};
 else if(statement.includes("reservation_seen"))row={ok:JSON.parse(readFileSync(c.committed,"utf8")).includes(String(params?.[0]))};
 else if(statement.includes("shadow_preflight")||statement.includes("two_step_preflight"))row={ok:true};
 else throw Error("FIXTURE_SQL");
 return {rows:[row as T]};
}};
const clock=()=>c.now as string,ledger=new DatabaseSync(c.ledger);
const wc={mode:"OFFLINE_SYNTHETIC" as const,runId:pins.runId,key:Buffer.from(c.witnessKey,"hex"),route:"/v1/witness"};
let server;
if(c.role==="witness"){
 const witness=createTrustedHead({mode:"OFFLINE_SYNTHETIC",pins,observer,ledger,signer:createPrivateKey(c.custodianPrivate),clock});
 server=privateRpcServer(wc,(r,signal)=>witness(r as HeadRequest,signal));
}else{
 if(c.custodianPrivate)throw Error("FIXTURE_KEY_SEPARATION");
 const head=privateRpcClient(wc,c.witnessEndpoint);
 const broker=createScopedBroker({mode:"OFFLINE_SYNTHETIC",pins,observer,ledger,encryptionKey:Buffer.alloc(32,13),clock,witness:async(r,signal)=>await head(r,signal) as HeadReceipt,
  async resolveSecret(){appendFileSync(c.counter,"resolve\n");return "synthetic-broker-secret";},
  async fetchOnce(url,init){if(init.redirect!=="error"||new URL(url).hostname!=="api.the-odds-api.com"||new URL(url).searchParams.get("apiKey")!=="synthetic-broker-secret")throw Error("FIXTURE_TRANSPORT");appendFileSync(c.counter,"dispatch\n");const r=new Response(c.raw,{headers:{"x-requests-last":"1","x-requests-used":"1","x-requests-remaining":"99"}});Object.defineProperty(r,"url",{value:url});return r;}});
 server=hostedBrokerServer({mode:"OFFLINE_SYNTHETIC",runId:pins.runId,key:Buffer.from(c.brokerKey,"hex"),route:"/v1/broker"},broker);
}
server.listen(0,"127.0.0.1",()=>{const address=server.address();if(typeof address==="object"&&address)process.send?.({port:address.port});});
process.on("message",m=>{if(m==="stop")server.close(()=>{ledger.close();process.exit(0);});});
