// Protected-host entry wrappers. Never imported by app, cron or CI live workflows.
import {readFile,realpath,stat} from "node:fs/promises";
import {dirname,join,relative,isAbsolute} from "node:path";
import {createPublicKey,createPrivateKey,createHash} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {Client} from "pg";
import {createScopedBroker,type Boundary} from "./scoped-credential-broker.ts";
import {createTrustedHead,type HeadRequest,type HeadReceipt} from "./trusted-head.ts";
import {privateRpcClient,privateRpcServer} from "./private-authenticated-rpc.ts";
import {hostedBrokerServer,hostedBrokerClient} from "./hosted-broker-bridge.ts";
import {verifyProtectedDatabaseIdentity,runProtectedBaselineCapture,runProtectedShadowPilot} from "./protected-shadow-runner.ts";
import {runProtectedTwoStep} from "./protected-two-step.ts";
import {assertBrokerOnlyEnvironment} from "./protected-runtime-boundary.ts";
type Role="broker"|"witness"|"loader";
type HostConfig={role:Role;codeSha:string;artifactSha:string;runId:string;environmentId:string;pilotId:string;policyVersion:number;ownerPrincipal:string;independentPrincipal:string;isolatedDbHost:string;observerUrlFile:string;operatorUrlFile?:string;brokerEndpoint?:string;headEndpoint?:string;port?:number;privateLedgerPath?:string;runtimeArtifactFile:string};
const sha=(b:Uint8Array)=>createHash("sha256").update(b).digest("hex");
async function privateFile(root:string,name:string,limit=1024*1024){
 if(!name||isAbsolute(name)||name.includes(".."))throw Error("HOST_PRIVATE_PATH");
 const full=await realpath(join(root,name));if(relative(root,full).startsWith("..")||isAbsolute(relative(root,full)))throw Error("HOST_PRIVATE_PATH");
 if((await stat(full)).size>limit)throw Error("HOST_PRIVATE_SIZE");return readFile(full);
}
function checkConfig(c:HostConfig,role:Role){
 if(c.role!==role||! /^[a-f0-9]{40}$/.test(c.codeSha)||! /^[a-f0-9]{64}$/.test(c.artifactSha)||! /^\d+:1$/.test(c.runId)||!c.isolatedDbHost||c.ownerPrincipal===c.independentPrincipal||!Number.isSafeInteger(c.policyVersion)||c.policyVersion<1)throw Error("HOST_CONFIG");
}
async function main(){
 const role=process.env.ODDSMAKER_HOST_ROLE as Role;
 if(!["broker","witness","loader"].includes(role)||process.env.ODDSMAKER_PROTECTED_LIVE_ENABLED!=="exact-owner-approved-one-pilot"||!process.env.ODDSMAKER_PRIVATE_CONFIG)throw Error("HOST_DISABLED");
 // No provider credential in any process environment. Broker resolves its
 // service-private file only after committed debit and external head witness.
 assertBrokerOnlyEnvironment(process.env);
 const path=await realpath(process.env.ODDSMAKER_PRIVATE_CONFIG),root=dirname(path),c=JSON.parse((await privateFile(root,relative(root,path))).toString()) as HostConfig;checkConfig(c,role);
 if(process.env.ODDSMAKER_REVIEWED_CODE_SHA!==c.codeSha||sha(await privateFile(root,c.runtimeArtifactFile,20*1024*1024))!==c.artifactSha)throw Error("HOST_ARTIFACT_PIN");
 const pins={codeSha:c.codeSha,artifactSha:c.artifactSha,runId:c.runId,environmentId:c.environmentId,pilotId:c.pilotId,policyVersion:c.policyVersion,owner:{principal:c.ownerPrincipal,publicKey:createPublicKey(await privateFile(root,"owner-public.pem"))},independent:{principal:c.independentPrincipal,publicKey:createPublicKey(await privateFile(root,"custodian-public.pem"))}};
 const clock=()=>new Date().toISOString();
 const db=async(file:string,expected:"operator"|"observer")=>{
  const connectionString=(await privateFile(root,file)).toString().trim(),u=new URL(connectionString);
  if(!["postgres:","postgresql:"].includes(u.protocol)||u.hostname!==c.isolatedDbHost||u.pathname!=="/oddsmaker_fixture"||u.username!=="vq_oddsmaker_shadow_"+expected||u.search||u.hash)throw Error("HOST_DATABASE_SCOPE");
  const client=new Client({connectionString,ssl:{rejectUnauthorized:true},connectionTimeoutMillis:5000,query_timeout:5000});
  await client.connect();const adapter={async query<Row=Record<string,unknown>>(statement:string,params?:readonly unknown[]){const r=await client.query(statement,params?[...params]:undefined);return {rows:r.rows as Row[]};}};
  await verifyProtectedDatabaseIdentity(adapter,"REAL","vq_oddsmaker_shadow_"+expected as "vq_oddsmaker_shadow_operator"|"vq_oddsmaker_shadow_observer","vq_oddsmaker_shadow_"+expected);return {client,adapter};
 };
 const observer=await db(c.observerUrlFile,"observer");
 const channel=async(route:"/v1/broker"|"/v1/witness",name:string)=>({mode:"PROTECTED" as const,runId:c.runId,key:await privateFile(root,name),route});
 if(role==="broker"||role==="witness"){
  if(!c.privateLedgerPath||!isAbsolute(c.privateLedgerPath)||!c.port||!Number.isSafeInteger(c.port)||c.port<1024||c.port>65535)throw Error("HOST_STORAGE_CONFIG");
  // Mount unique private disk, not loader filesystem. Independent custody must
  // confirm the non-rollback head before enable; code cannot prove host admin.
  const ledger=new DatabaseSync(c.privateLedgerPath);
  if(role==="witness"){
   const witness=createTrustedHead({mode:"PROTECTED",pins,observer:observer.adapter,ledger,signer:createPrivateKey(await privateFile(root,"custodian-private.pem")),clock});
   const server=privateRpcServer(await channel("/v1/witness","witness-channel.key"),(r,signal)=>witness(r as HeadRequest,signal));server.listen(c.port,"0.0.0.0");return;
  }
  if(!c.headEndpoint)throw Error("HOST_HEAD_ENDPOINT");
  const head=privateRpcClient(await channel("/v1/witness","witness-channel.key"),c.headEndpoint);
  const boundary:Boundary={mode:"BROKER_PROTECTED",pins,observer:observer.adapter,ledger,encryptionKey:await privateFile(root,"receipt-encryption.key"),clock,witness:async(r,signal)=>await head(r,signal) as HeadReceipt,
   // No default endpoint bypass. Scoped broker rederives URL, commits debit,
   // obtains independent head and only then calls this exact secret resolver.
   resolveSecret:async()=> (await privateFile(root,"provider-key",256)).toString().trim(),
   fetchOnce:(url,init)=>fetch(url,init)};
  const server=hostedBrokerServer(await channel("/v1/broker","broker-channel.key"),createScopedBroker(boundary));server.listen(c.port,"0.0.0.0");return;
 }
 if(!c.operatorUrlFile||!c.brokerEndpoint)throw Error("HOST_LOADER_CONFIG");
 const operator=await db(c.operatorUrlFile,"operator");
 try{
  type Baseline=Parameters<typeof runProtectedBaselineCapture>[0];type Recheck=Parameters<typeof runProtectedShadowPilot>[0];
  const packet=JSON.parse((await privateFile(root,"baseline-signed.json",8*1024*1024)).toString()) as Omit<Baseline,"normalizedObservationBytes">&{normalizedObservationBase64:string};
  let original:Uint8Array|null=null;
  const result=await runProtectedTwoStep({baseline:{approval:packet.approval,manifest:packet.manifest,normalizedObservationBytes:Buffer.from(packet.normalizedObservationBase64,"base64")},runtime:{mode:"APPROVED_REAL",executionId:c.runId,reviewedCodeSha:c.codeSha,runtimeArtifactSha:c.artifactSha,broker:hostedBrokerClient(await channel("/v1/broker","broker-channel.key"),c.brokerEndpoint),operator:operator.adapter,observer:observer.adapter,owner:pins.owner,independent:pins.independent,clock,
   async retainPrivate(r){if(sha(r.raw)!==r.sha256)throw Error("HOST_RECEIPT");original=Uint8Array.from(r.raw);return {sha256:r.sha256,retained:true};}},
   async awaitRecheck(notice,signal){
    // Separately reviewed control-plane operator writes an exact signed packet
    // atomically to this private path only AFTER reviewing broker readback and
    // registering approved scope in isolated fixture. No network or UI upload.
    while(!signal.aborted&&Date.now()<Date.parse(notice.expiresAt)){
     let file:Buffer|null=null;try{file=await privateFile(root,"recheck-signed.json",1024*1024);}catch(e){if((e as NodeJS.ErrnoException).code!=="ENOENT")throw e;}
     if(file){const r=JSON.parse(file.toString()) as Omit<Recheck,"originalBytes">;if(!original||sha(original)!==notice.baselineReceiptHash)throw Error("HOST_RECHECK_CUSTODY");return {...r,originalBytes:original};}
     await new Promise(resolve=>setTimeout(resolve,250));
    }return null;
   }});
  console.log(JSON.stringify({outcome:result.outcome,creditsReserved:result.creditsReserved,outboundRequests:result.outboundRequests,publisherPermit:false}));
 }finally{await operator.client.end();await observer.client.end();}
}
main().catch(()=>{console.error("Protected host stopped; no retry. Review private custody.");process.exitCode=1;});
