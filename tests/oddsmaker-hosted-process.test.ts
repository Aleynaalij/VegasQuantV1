import test from "node:test";
import assert from "node:assert/strict";
import {fork,type ChildProcess} from "node:child_process";
import {createHash,generateKeyPairSync,randomUUID,sign} from "node:crypto";
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {DatabaseSync} from "node:sqlite";
import {boundShadowPlan,type TrustedShadowMaterial} from "../scripts/oddsmaker/approved-shadow-pilot.ts";
import {baselineApprovalBytes,baselineManifestBytes,baselineScope,baselineScopeHash,approvalBytes,manifestBytes,protectedScopeHash,type BrokerDispatchRequest} from "../scripts/oddsmaker/protected-shadow-runner.ts";
import {hostedBrokerClient} from "../scripts/oddsmaker/hosted-broker-bridge.ts";
const sha=(v:Uint8Array|string)=>createHash("sha256").update(v).digest("hex");
const now="2026-12-26T20:00:00.000Z",tip="2026-12-26T21:00:00.000Z",expiry="2026-12-26T20:10:00.000Z";
async function start(config:unknown){
 const child=fork(new URL("./fixtures/oddsmaker-host-process.ts",import.meta.url),[],{execArgv:["--import","tsx"],env:{NODE_ENV:"test",PATH:process.env.PATH,SYNTHETIC_HOST_FIXTURE:JSON.stringify(config)},stdio:["ignore","ignore","ignore","ipc"]});
 const port=await new Promise<number>((resolve,reject)=>{const timer=setTimeout(()=>{child.kill();reject(Error("FIXTURE_START_TIMEOUT"));},15000);child.once("exit",()=>{clearTimeout(timer);reject(Error("FIXTURE_EXIT"));});child.once("message",m=>{clearTimeout(timer);if(!m||typeof m!=="object"||!("port" in m)||typeof m.port!=="number")reject(Error("FIXTURE_PORT"));else resolve(m.port);});});return {child,port};
}
async function stop(c:ChildProcess){if(c.exitCode!==null)return;await new Promise<void>(resolve=>{const timer=setTimeout(()=>{c.kill();resolve();},3000);c.once("exit",()=>{clearTimeout(timer);resolve();});if(c.connected)c.send("stop");else c.kill();});}
test("separate broker/witness processes, authenticated RPC, committed external head, rollback denial and no key in loader",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"oddsmaker-host-fixture-")),children:ChildProcess[]=[];
 try{
  const k1=generateKeyPairSync("ed25519"),k2=generateKeyPairSync("ed25519"),ownerPublic=k1.publicKey.export({type:"spki",format:"pem"}).toString(),custodianPublic=k2.publicKey.export({type:"spki",format:"pem"}).toString();
  const pilotId=randomUUID(),environmentId=randomUUID(),codeSha="a".repeat(40),artifactSha="b".repeat(64),runId="123:1",pins={codeSha,artifactSha,runId,pilotId,environmentId,policyVersion:2};
  const material:TrustedShadowMaterial={pick:{candidateId:"fixture",sport:"nba",fixtureId:"fixture",subjectId:"subject",market:"player_points",period:"full",side:"over",line:"11.5",book:"fanduel",americanOdds:-175,quoteObservedAt:now,availabilityVerifiedAt:now,startsAt:tip},rawDraftId:"a".repeat(64),sourceObservationId:"fixture-observation",originalReceiptHash:"c".repeat(64),fixtureId:"fixture",subjectId:"subject",providerEventId:"b".repeat(32),athleteName:"Synthetic Player",home:"Synthetic Home",away:"Synthetic Away",providerLine:"11.5",sourceBook:"fanduel",sourcePrice:-175,sourceStartsAt:tip};
  const raw=JSON.stringify({id:material.providerEventId,sport_key:"basketball_nba",home_team:material.home,away_team:material.away,commence_time:tip,bookmakers:[{key:"fanduel",markets:[{key:"player_points_alternate",last_update:now,outcomes:[{name:"Over",description:material.athleteName,point:11.5,price:-175}]}]}]});
  const {originalReceiptHash:_,...baseMaterial}=material;
  const m={version:"oddsmaker-shadow-baseline-material/v1" as const,execution:"REAL" as const,principal:"custodian",material:baseMaterial,normalizedObservationHash:sha("synthetic normalized"),issuedAt:now,expiresAt:expiry};
  const common={execution:"REAL" as const,principal:"owner",environmentId,pilotId,database:"oddsmaker_fixture" as const,operatorSession:"vq_oddsmaker_shadow_operator",observerSession:"vq_oddsmaker_shadow_observer",policyVersion:2,maxCredits:1 as const,runtimeRunId:runId,reviewedCodeSha:codeSha,runtimeArtifactSha:artifactSha,issuedAt:now,expiresAt:expiry};
  const a={...common,version:"oddsmaker-shadow-baseline-owner/v1" as const,approvalId:randomUUID(),manifestHash:sha(baselineManifestBytes(m)),scopeHash:baselineScopeHash(m)},plan=baselineScope(m),signal=new AbortController().signal;
  const first:BrokerDispatchRequest={approval:{body:a,signature:sign(null,baselineApprovalBytes(a),k1.privateKey).toString("base64")},manifest:{body:m,signature:sign(null,baselineManifestBytes(m),k2.privateKey).toString("base64")},pilotId,stage:"BASELINE",sourceHash:m.normalizedObservationHash,claimId:randomUUID(),ordinal:0,credits:1,plan,redactedUrl:plan[0].url,method:"GET",redirect:"error",retry:0,signal};
  const committed=join(dir,"committed.json"),counter=join(dir,"counter.txt"),witnessKey="71".repeat(32),brokerKey="72".repeat(32);writeFileSync(committed,"[]");writeFileSync(counter,"");
  const fixture={pins,ownerPublic,custodianPublic,now,committed,counter,witnessKey,brokerKey,raw};
  const w=await start({...fixture,role:"witness",ledger:join(dir,"witness.sqlite"),custodianPrivate:k2.privateKey.export({type:"pkcs8",format:"pem"}).toString()});children.push(w.child);
  const brokerConfig={...fixture,role:"broker",ledger:join(dir,"broker.sqlite"),witnessEndpoint:"http://127.0.0.1:"+w.port+"/v1/witness"};
  const b=await start(brokerConfig);children.push(b.child);
  const client=(port:number,key=brokerKey)=>hostedBrokerClient({mode:"OFFLINE_SYNTHETIC",runId,key:Buffer.from(key,"hex"),route:"/v1/broker"},"http://127.0.0.1:"+port+"/v1/broker");
  await assert.rejects(client(b.port).dispatchAuthorized(first));assert.equal(readFileSync(counter,"utf8"),"");
  writeFileSync(committed,JSON.stringify([a.approvalId]));
  await assert.rejects(client(b.port,"73".repeat(32)).dispatchAuthorized(first));assert.equal(readFileSync(counter,"utf8"),"");
  const response=await client(b.port).dispatchAuthorized(first);assert.equal(await response.text(),raw);assert.equal(response.url,first.redactedUrl);
  assert.equal(readFileSync(counter,"utf8"),"resolve\ndispatch\n");await assert.rejects(client(b.port).dispatchAuthorized(first));
  const m2={version:"oddsmaker-shadow-material/v1" as const,execution:"REAL" as const,principal:"custodian",material:{...material,originalReceiptHash:sha(raw)},issuedAt:now,expiresAt:expiry};
  const a2={...common,version:"oddsmaker-shadow-owner/v1" as const,approvalId:randomUUID(),manifestHash:sha(manifestBytes(m2)),scopeHash:protectedScopeHash(m2.material)},p2=boundShadowPlan([[m2.material]]);
  const second:BrokerDispatchRequest={...first,stage:"RECHECK",sourceHash:sha(raw),claimId:randomUUID(),approval:{body:a2,signature:sign(null,approvalBytes(a2),k1.privateKey).toString("base64")},manifest:{body:m2,signature:sign(null,manifestBytes(m2),k2.privateKey).toString("base64")},plan:p2,redactedUrl:p2[0].url};
  writeFileSync(committed,JSON.stringify([a.approvalId,a2.approvalId]));
  assert.equal(await (await client(b.port).dispatchAuthorized(second)).text(),raw);
  assert.equal(readFileSync(counter,"utf8"),"resolve\ndispatch\nresolve\ndispatch\n");
  const db=new DatabaseSync(join(dir,"witness.sqlite"));assert.equal((db.prepare("SELECT count(*) n FROM trusted_head").get() as {n:number}).n,2);db.close();
  // Simulated broker rollback to a fresh empty file. Separate witness has the
  // immutable consumed stage, refuses fresh challenge, so no third dispatch.
  await stop(b.child);
  const restored=await start({...brokerConfig,ledger:join(dir,"rolled-back.sqlite")});children.push(restored.child);
  await assert.rejects(client(restored.port).dispatchAuthorized(first));assert.equal(readFileSync(counter,"utf8"),"resolve\ndispatch\nresolve\ndispatch\n");
 }finally{for(const child of children.reverse())await stop(child);rmSync(dir,{recursive:true,force:true});}
});
