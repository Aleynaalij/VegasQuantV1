import test from "node:test";
import assert from "node:assert/strict";
import { playPodcast, readPodcastAudioPreference, rememberPodcastAudioPreference, PODCAST_AUDIO_KEY } from "../src/lib/home-podcast-audio";
const error=(name:string)=>Object.assign(new Error(name),{name});
function media(answers:(string|null)[]){
 const modes:boolean[]=[];
 const player={muted:true,async play(){modes.push(this.muted);const value=answers.shift();if(value)throw error(value)}};
 return {player,modes};
}
test("default sound and explicit device preference only",()=>{
 const map=new Map<string,string>();
 const storage={getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{map.set(k,v)}};
 assert.equal(readPodcastAudioPreference(storage),"sound");
 rememberPodcastAudioPreference(storage,"muted");assert.equal(map.get(PODCAST_AUDIO_KEY),"muted");
 assert.equal(readPodcastAudioPreference(storage),"muted");
 rememberPodcastAudioPreference(storage,"sound");assert.equal(readPodcastAudioPreference(storage),"sound");
 assert.equal(readPodcastAudioPreference({getItem(){throw Error()},setItem(){throw Error()}}),"sound");
 assert.doesNotThrow(()=>rememberPodcastAudioPreference(null,"muted"));
});
test("audible allowed, policy denial muted fallback, explicit mute, double denial",async()=>{
 for(const [pref,answers,expected,modes] of [
  ["sound",[null],"playing",[false]],
  ["sound",["NotAllowedError",null],"muted-fallback",[false,true]],
  ["muted",[null],"playing",[true]],
  ["sound",["NotAllowedError","NotAllowedError"],"blocked",[false,true]],
  ["muted",["NotAllowedError"],"blocked",[true]],
  ["sound",["NotSupportedError"],"blocked",[false]],
 ] as const){
  const m=media([...answers]);assert.equal(await playPodcast(m.player,pref,()=>true),expected);
  assert.deepEqual(m.modes,[...modes]);
 }
});
test("cancelled or hidden intent never retries sound policy fallback",async()=>{
 let allowed=true;const modes:boolean[]=[];
 const m={muted:true,async play(){modes.push(this.muted);allowed=false;throw error("NotAllowedError")}};
 assert.equal(await playPodcast(m,"sound",()=>allowed),"cancelled");
 assert.deepEqual(modes,[false]);
 assert.equal(await playPodcast(m,"sound",()=>false),"cancelled");
 assert.deepEqual(modes,[false]);
});
