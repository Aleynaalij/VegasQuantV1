import test from "node:test";
import assert from "node:assert/strict";
import { fetchLiveGames, fetchGameSummary } from "../src/lib/live-fetch";
import { scoreboardDays } from "../src/lib/live-scores";

const id = "401873147";
const tip = "2026-12-27T01:00:00.000Z";
const teams = (awayScore: string) => [
  {homeAway:"away", score:awayScore, team:{id:"1",displayName:"Fixture Away",abbreviation:"AWY"}},
  {homeAway:"home", score:"10",team:{id:"2",displayName:"Fixture Home",abbreviation:"HME"}},
];
const event = (state:"in"|"post", awayScore: string, eventId=id) => {
  const status={type:{state,name:state==="post"?"STATUS_FINAL":"STATUS_HALFTIME",completed:state==="post",shortDetail:state==="post"?"Final":"Halftime"}};
  return {id:eventId, date:tip,status,competitions:[{id:eventId,date:tip,status,competitors:teams(awayScore)}]};
};
const reply = (data: unknown, age: number) => new Response(JSON.stringify(data),{headers:{date:new Date(Date.now()-age).toUTCString()}});
test("scoreboard transport receipt: stale live rejected, old final accepted, fresh live retained",async()=>{
  const original=globalThis.fetch;
  try{
    globalThis.fetch=async()=>reply({events:[event("in","3")]}, 3600000);
    await assert.rejects(fetchLiveGames("nba"),/Stale live scoreboard/);
    globalThis.fetch=async()=>reply({events:[event("post","17")]}, 3600000);
    assert.equal((await fetchLiveGames("nhl"))[0].state,"post");
    globalThis.fetch=async()=>reply({events:[event("in","3")]},1000);
    assert.equal((await fetchLiveGames("nba"))[0].state,"in");
    let turn=0;
    globalThis.fetch=async()=>reply({events:turn++===0?[event("in","3"),event("in","3","2")]:[event("post","17")]},1000);
    assert.deepEqual((await fetchLiveGames("nhl")).map(g=>g.id),["2"]);
  }finally{globalThis.fetch=original;}
});
test("mixed dates preserve unrelated verified lives and finals; withhold stale/conflicting identities", async () => {
  const original = globalThis.fetch;
  let turn = 0;
  try {
    // Yesterday's board stays stale even when read again uncached; today's is fresh.
    const [yesterday] = scoreboardDays();
    globalThis.fetch = async (url) => (turn++, String(url).includes(`dates=${yesterday}`))
      ? reply({events:[event("in","3","1"),event("post","17","2"),event("in","4","3")]},3600000)
      : reply({events:[event("in","8","4"),event("post","17","3"),event("post","19","5")]},1000);
    const games=await fetchLiveGames("nba");
    assert.deepEqual(games.map(g=>[g.id,g.state,g.away.score]),[["2","post",17],["4","in",8],["5","post",19]]);
  } finally { globalThis.fetch=original; }
});
test("exact Room summary: stale nonterminal response rejected, final remains usable",async()=>{
  const original=globalThis.fetch;
  try{
    const raw=(state:"in"|"post", score:string)=>({header:{id,competitions:event(state,score).competitions}});
    globalThis.fetch=async()=>reply(raw("in","3"),3600000);
    await assert.rejects(fetchGameSummary("nfl",{id}),/Stale live game summary/);
    globalThis.fetch=async()=>reply(raw("post","17"),3600000);
    const final=await fetchGameSummary("nfl",{id});
    assert.equal(final?.eventId,id);
    assert.equal(final?.state,"post");
    assert.equal(final?.away.score,17);
    assert.equal(final?.home.score,10);
    globalThis.fetch=async()=>reply(raw("in","3"),1000);
    assert.equal((await fetchGameSummary("nfl",{id}))?.state,"in");
    const wrong=raw("post","17");wrong.header.id="999";
    globalThis.fetch=async()=>reply(wrong,1000);
    assert.equal(await fetchGameSummary("nfl",{id}),null);
  }finally{globalThis.fetch=original;}
});

test("an old cached scoreboard is read once more uncached, so games that started since show live", async () => {
  const original = globalThis.fetch;
  const calls: (RequestInit | undefined)[] = [];
  try {
    // The cached copy predates tip-off (game upcoming); ESPN now has it in progress.
    const status = { type: { state: "pre", name: "STATUS_SCHEDULED", completed: false, shortDetail: "7:00 PM" } };
    const base = event("in", "0");
    const pre = { ...base, status, competitions: [{ ...base.competitions[0], status }] };
    globalThis.fetch = async (_url, init) => {
      calls.push(init);
      return init?.cache === "no-store" ? reply({ events: [event("in", "3")] }, 1000) : reply({ events: [pre] }, 3 * 3600000);
    };
    const games = await fetchLiveGames("nhl");
    assert.deepEqual(games.map((g) => [g.id, g.state]), [[id, "in"]]);
    assert.equal(calls.filter((c) => c?.cache === "no-store").length, 2, "each stale day is re-read once");
    // A fresh cached copy is used as is: no extra upstream read.
    calls.length = 0;
    globalThis.fetch = async (_url, init) => (calls.push(init), reply({ events: [event("in", "3")] }, 1000));
    await fetchLiveGames("nhl");
    assert.equal(calls.length, 2);
    // If the uncached read fails, the cached copy is kept and the old rules still apply.
    globalThis.fetch = async (_url, init) => init?.cache === "no-store" ? new Response("", { status: 502 }) : reply({ events: [event("post", "17")] }, 3600000);
    assert.equal((await fetchLiveGames("nhl"))[0].state, "post");
  } finally { globalThis.fetch = original; }
});
test("exact Room summary: a stale cached in-progress copy is read once more uncached; a stale final is not", async () => {
  const original = globalThis.fetch;
  const raw = (state: "in" | "post", score: string) => ({ header: { id, competitions: event(state, score).competitions } });
  const calls: (RequestInit | undefined)[] = [];
  try {
    globalThis.fetch = async (_url, init) => (calls.push(init), init?.cache === "no-store" ? reply(raw("in", "5"), 1000) : reply(raw("in", "3"), 3600000));
    const fresh = await fetchGameSummary("nhl", { id });
    assert.equal(fresh?.away.score, 5, "the uncached read replaces the old copy");
    assert.equal(calls.filter((c) => c?.cache === "no-store").length, 1);
    calls.length = 0;
    globalThis.fetch = async (_url, init) => (calls.push(init), reply(raw("post", "17"), 3600000));
    assert.equal((await fetchGameSummary("nhl", { id }))?.state, "post");
    assert.equal(calls.length, 1, "a final is never re-read");
    globalThis.fetch = async (_url, init) => init?.cache === "no-store" ? new Response("", { status: 502 }) : reply(raw("in", "3"), 3600000);
    await assert.rejects(fetchGameSummary("nhl", { id }), /Stale live game summary/, "a failed re-read still refuses the old copy");
  } finally { globalThis.fetch = original; }
});
