import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {candidate,type BoardLeg} from "../scripts/research-board/select.ts";
import {buildAdvisoryCopies,copyBeforePublish,type Release,type AdvisoryCopy} from "../scripts/research-board/advisory-copy.ts";
const now=Date.parse("2026-12-26T20:00:00Z"),tip="2026-12-26T22:00:00.000Z",quote=new Date(now-60000).toISOString();
const game={id:"12345678-1234-1234-1234-123456789abc",provider_id:"fixture",home_team:"Home",away_team:"Away",home_abbreviation:"HOM",away_abbreviation:"AWY",kickoff:tip,season:2026,week:16,sport:"NFL"};
const leg:BoardLeg={game,player:"Synthetic Player",metric:"rushing_yards",threshold:50,market:"Full game · 50+ rushing yards",price:-175,observedAt:quote,best:null,cleared:7,sample:10,median:65,position:"RB",edge:5,
 scouting:{hold:false,evidenceCount:4,matchup:{rank:20,of:32,games:10,allowed:65,tier:2},volume:14,comparableSample:4,comparableCleared:3,risky:false,availability:"Active",availabilityFresh:true,weather:"indoor",weatherSource:undefined,weatherIssued:undefined,injurySource:"https://example.invalid",notes:["Fixture context"],risk:"Fixture"}};
const release=(legs:BoardLeg[]=[leg]):Release=>({stage_id:"fixture",title:"Research board · AWY @ HOM",publication_key:"research-board-"+game.id+"-2026122620",expires_at:tip,candidates:legs.map(l=>candidate(l))});
const observation=(overrides:Partial<{observed_at:string;price:number;book:string;name:string;market:string}>={})=>({game_id:game.id,observed_at:overrides.observed_at??quote,id:"fixture-observation",fingerprint:"a".repeat(64),provider:"The Odds API props",recorded_at:quote,payload:{event_id:"b".repeat(32),provider_updated_at:quote,market:overrides.market??"player_rush_yds_alternate",book:overrides.book??"FanDuel",outcomes:[{name:"Over",description:overrides.name??leg.player,point:49.5,price:overrides.price??leg.price}]}});
test("normalized exact quote and other book are reference only; stale, changed, missing, ambiguous, and availability gaps are HOLD",()=>{
 const rec=buildAdvisoryCopies(release(),[leg],[observation(),observation({book:"DraftKings",price:-160})],now)[0];
 assert.equal(rec.disposition,"NOT_EVALUATED");assert.equal(rec.storedQuotes.length,2);assert.equal(rec.independentMarketCorroboration,false);assert.equal(rec.publisherPermit,false);assert.equal(rec.identity.subjectVerification,"NAME_ONLY");
 for(const [obs,reason] of [[[], "EXACT_BOOK_QUOTE_MISSING"],[[observation({observed_at:new Date(now-3600000).toISOString()})],"BOOK_QUOTE_STALE"],[[observation({price:-180})],"BOOK_QUOTE_CHANGED"],[[observation(),observation({price:-180})],"BOOK_QUOTE_AMBIGUOUS"],[[observation({name:"Synthetic Player Jr."})],"EXACT_BOOK_QUOTE_MISSING"]] as const){
  const r=buildAdvisoryCopies(release(),[leg],obs,now)[0];assert.equal(r.disposition,"HOLD");assert(r.reasons.includes(reason));
 }
 const noAvailability={...leg,scouting:undefined};assert.equal(buildAdvisoryCopies(release([noAvailability]),[noAvailability],[observation()],now)[0].disposition,"HOLD");
 const other={...leg,player:"Another Player"},packet=release([leg,other]),rows=buildAdvisoryCopies(packet,[leg,other],[observation()],now);
 assert.equal(rows.length,2);assert.notDeepEqual(rows[0].identity,rows[1].identity);assert.equal(rows[1].ordinal,1);
});
test("actual pre-insert copy helper never changes writer payload, result, call count or rejection",async()=>{
 const payload=release(),before=structuredClone(payload),events:string[]=[];
 const writer=async()=>{events.push("writer");assert.deepEqual(payload,before);return {error:{code:"23514"}};};
 const build=()=>buildAdvisoryCopies(payload,[leg],[observation()],now);
 const off=await copyBeforePublish(undefined,undefined,writer);assert.equal(off.copy.state,"OFF");assert.deepEqual(events,["writer"]);
 events.length=0;const recorded=await copyBeforePublish(build,async records=>{events.push("copy");(records[0].candidate as Record<string,unknown>).name="bad mutation";return {inserted:0,duplicates:1};},writer);
 assert.deepEqual(events,["copy","writer"]);assert.equal(recorded.copy.state,"RECORDED");assert.deepEqual(recorded.result,off.result);
 for(const [sink,state] of [[async()=>{throw Error("sink unavailable");},"COPY_FAILED"],[async()=>({inserted:3,duplicates:0}),"COPY_INVALID_RESPONSE"],[async(_records:readonly AdvisoryCopy[],signal:AbortSignal)=>new Promise<never>((_,reject)=>signal.addEventListener("abort",()=>reject(Error("aborted")),{once:true})),"COPY_TIMEOUT_UNKNOWN"]] as const){
  events.length=0;const r=await copyBeforePublish(build,sink,writer,10);assert.equal(r.copy.state,state);assert.deepEqual(events,["writer"]);assert.deepEqual(r.result,off.result);
 }
 const originalError=Error("existing writer failure");await assert.rejects(copyBeforePublish(()=>{throw Error("bad draft");},async()=>({inserted:1,duplicates:0}),async()=>{throw originalError;}),e=>e===originalError);
});
test("actual research-board call site: copy only if explicit manual server option, no scheduler or dry-run change",()=>{
 const src=readFileSync(new URL("../scripts/research-board/run.ts",import.meta.url),"utf8");
 assert(src.includes('options.advisoryCopy===true&&!dry&&!process.argv.includes("--scheduled")'));
 assert(src.includes('copyBeforePublish(sink?()=>buildAdvisoryCopies(release,mine,observations,Date.now()):undefined,sink,()=>db.from("candidate_releases").insert(release))'));
 assert(src.includes('.select("game_id,observed_at,payload")')); // exact existing observation read
});
export {leg,release,observation,now};
