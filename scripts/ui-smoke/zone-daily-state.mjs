// Mounted member routes against the synthetic stub only. No real accounts, data or RPC writes.
import assert from "node:assert/strict";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3102";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || process.env.PLAYWRIGHT_EXECUTABLE,
  headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const a = "00000000-0000-0000-0000-000000000001", b = "00000000-0000-0000-0000-000000000002";
const before = new Date("2027-01-03T04:59:00Z"), after = new Date("2027-01-03T05:00:01Z");
const future = "2027-01-03T20:00:00Z";
const session = id => ({ access_token:"smoke", refresh_token:"smoke", token_type:"bearer", expires_in:86400,
  expires_at: Math.floor(before.valueOf()/1000)+86400,
  user:{ id, aud:"authenticated", role:"authenticated", app_metadata:{}, user_metadata:{vq_welcome_version:1} } });
const cards = suffix => ({
  trivia:{id:suffix==="next-day"?"2027-01-03":"2027-01-02",prompt:"Synthetic trivia "+suffix,choices:["A","B","C","D"],closesAt:future},
  poll:{id:suffix==="next-day"?"poll-2027-01-03":"poll-2027-01-02",prompt:"Synthetic poll "+suffix,options:[{id:"a",name:"Alpha"},{id:"b",name:"Beta"}],closesAt:future,status:"open"}
});
let releaseOld, oldStarted = 0, active = "account-a", persisted = null;
const held = new Promise(resolve => { releaseOld = resolve; });
const ctx = await browser.newContext({ viewport:{width:390,height:860},isMobile:true,hasTouch:true,reducedMotion:"reduce" });
await ctx.addInitScript(s => { sessionStorage.setItem("vq-prompt-shown","fixture"); localStorage.setItem("sb-127-auth-token",JSON.stringify(s)); },session(a));
await ctx.route("**/*", async route => {
  const url = new URL(route.request().url());
  if (url.pathname === "/rest/v1/rpc/zone_daily_cards") {
    return route.fulfill({headers:{"access-control-allow-origin":"*"},json:persisted ?? cards(active)});
  }
  if (["/rest/v1/rpc/zone_trivia_answer","/rest/v1/rpc/zone_poll_vote"].includes(url.pathname)) {
    const body = route.request().postDataJSON();
    const isTrivia = url.pathname.endsWith("zone_trivia_answer");
    const id = isTrivia ? body.p_day : body.p_poll;
    const suffix=active;
    const original=cards(suffix);
    assert.equal(id, isTrivia?original.trivia.id:original.poll.id,"exact synthetic card identity");
    if (suffix==="account-a") { oldStarted++; await held; }
    const value=isTrivia
      ? {...original.trivia,answered:{choice:body.p_choice,correct:2,explanation:"Synthetic explanation "+suffix}}
      : {...original.poll,mine:body.p_option,counts:{a:7,b:5}};
    if (suffix===active) persisted={...(persisted??original),[isTrivia?"trivia":"poll"]:value};
    return route.fulfill({headers:{"access-control-allow-origin":"*"},json:value});
  }
  if (url.origin===new URL(base).origin || url.hostname==="127.0.0.1") return route.continue();
  return route.abort();
});
try {
  const page=await ctx.newPage();
  await page.clock.setFixedTime(before);
  await page.goto(new URL("/community",base).href,{waitUntil:"domcontentloaded",timeout:180000});
  const trivia=page.locator(".zd-trivia"),poll=page.locator(".zd-tot");
  await trivia.getByText("Synthetic trivia account-a").waitFor({timeout:60000});
  await poll.getByText("Synthetic poll account-a").waitFor({timeout:60000});
  await trivia.locator(".zd-choices button").nth(2).click();
  await poll.locator(".zd-tot-option").first().click();
  for(let i=0;i<100 && oldStarted<2;i++) await new Promise(r=>setTimeout(r,100));
  assert.equal(oldStarted,2,"old answer and vote both awaiting their original response");

  // Simulate a different browser tab signing in as B: exact same SDK auth channel, synthetic session.
  active="account-b"; persisted=null;
  await page.evaluate(s=>{
    localStorage.setItem("sb-127-auth-token",JSON.stringify(s));
    const channel=new BroadcastChannel("sb-127-auth-token");
    channel.postMessage({event:"SIGNED_IN",session:s});
    channel.close();
  },session(b));
  await trivia.getByText("Synthetic trivia account-b").waitFor({timeout:60000});
  await poll.getByText("Synthetic poll account-b").waitFor({timeout:60000});
  assert.equal(await trivia.locator(".zd-reveal").count(),0);
  assert.equal(await poll.locator(".zd-tot-pct").count(),0);
  releaseOld();
  await page.waitForTimeout(250);
  assert.equal(await trivia.locator(".zd-reveal").count(),0,"old answer cannot reveal in B");
  assert.equal(await trivia.getAttribute("data-fresh"),null,"old celebration cannot appear in B");
  assert.equal(await poll.locator(".zd-tot-pct,[data-mine]").count(),0,"old vote cannot reveal in B");

  await trivia.locator(".zd-choices button").nth(2).click();
  await trivia.locator(".zd-reveal").waitFor();
  assert.equal(await trivia.getAttribute("data-result"),"right");
  assert.equal(await trivia.locator("[data-answer]").count(),1);
  assert.equal(await trivia.locator("[data-miss]").count(),0);
  assert.equal(await trivia.evaluate(e=>getComputedStyle(e).animationName),"none","reduced-motion disables animation");
  await poll.locator(".zd-tot-option").first().click();
  await poll.locator(".zd-tot-pct").first().waitFor();
  assert.deepEqual(await poll.locator(".zd-tot-pct").allInnerTexts(),["58%","42%"]);
  await trivia.locator(".zd-burst").waitFor({state:"detached",timeout:10000});
  assert.equal(await trivia.getAttribute("data-fresh"),null,"effect expires");

  // Same viewer, next Eastern day: old answer/vote may not survive even until the next read.
  active="next-day"; persisted=null;
  await page.clock.setFixedTime(after);
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await trivia.getByText("Synthetic trivia next-day").waitFor({timeout:60000});
  await poll.getByText("Synthetic poll next-day").waitFor({timeout:60000});
  assert.equal(await trivia.locator(".zd-reveal").count(),0);
  assert.equal(await trivia.getAttribute("data-fresh"),null);
  assert.equal(await poll.locator(".zd-tot-pct,[data-mine]").count(),0);
  await trivia.locator(".zd-choices button").first().click();
  await trivia.locator(".zd-reveal").waitFor();
  assert.equal(await trivia.getAttribute("data-result"),"wrong");
  assert.equal(await trivia.locator("[data-answer]").count(),1);
  assert.equal(await trivia.locator("[data-miss]").count(),1);
  console.log("ok mounted synthetic account switch, stale writes, correct/wrong feedback, reduced motion and ET rollover");
} finally { releaseOld(); await ctx.close(); await browser.close(); }
