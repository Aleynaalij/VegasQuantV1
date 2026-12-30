import assert from "node:assert/strict";
import test from "node:test";
import { competitionPlayerChoices, playerForm, type GameLog } from "../src/lib/epl-player-form";
import type { SportGame } from "../src/lib/sport-contract";

const now=Date.parse("2026-12-30T14:00:00Z");
const game={start_time:new Date(now).toISOString(),home:{provider_id:"101",name:"Home"},away:{provider_id:"102",name:"Away"}} as SportGame;
const row=(i:number,club="101",name="Known"):GameLog=>({club,event:String(499001000+i),date:new Date(now-86400000*i).toISOString(),opponent:"Opponent "+i,
  players:Array.from({length:11},(_,j)=>({id:String(1000+j),club,name:j===0?name:undefined,start:true,goals:0,assists:null,shots:0,minutes:90,estimated:false}))});
test("Quote-independent factual player choices use exact club and athlete IDs; report null is not zero",()=>{
  const log=[row(1),row(2),row(3),row(1,"102"),row(1,"999","Wrong club")];
  assert.deepEqual(competitionPlayerChoices(log,game).map(p=>[p.key,p.name]),[["102:1000","Known"],["101:1000","Known"]]);
  const f=playerForm(log,"101","1000","goals",null,now,false)!;
  assert.equal(f.games.length,3);
  assert.equal(f.games[0].goals,0);
  assert.equal(f.games[0].assists,null);
  assert.equal(f.games[0].shots,0);
  assert.equal(f.projection,null);
});
test("Missing report prevents bridging historical appearance gaps; no future or cross-club choices",()=>{
  const hole={...row(2),players:null};
  assert.deepEqual(competitionPlayerChoices([row(1),hole,row(3,"101","Older name")],game).map(p=>p.name),["Known"]);
  const f=playerForm([row(1),hole,row(3)],"101","1000","goals",null,now,false)!;
  assert.equal(f.games.length,1);
  assert.equal(f.gap,true);
  assert.deepEqual(competitionPlayerChoices([row(0),row(1)],game),[]);
  const wrong=row(1);wrong.players![0].club="999";
  assert.deepEqual(competitionPlayerChoices([wrong],game),[]);
});
