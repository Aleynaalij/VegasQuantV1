// Real /community and /admin/live-broadcast entry points using only a loopback, synthetic RPC.
import assert from "node:assert/strict";
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||"playwright");
const base=process.env.UI_SMOKE_URL||"http://127.0.0.1:3103";
assert.equal(new URL(base).hostname,"127.0.0.1");
const id="VQTEST00001",start=Date.parse("2027-01-01T01:15:00Z"),end=Date.parse("2027-01-01T03:15:00Z"),actor="00000000-0000-4000-8000-0000000000ad";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||process.env.PLAYWRIGHT_EXECUTABLE,headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
const sign=uid=>{sessionStorage.setItem("vq-prompt-shown","fixture");localStorage.setItem("sb-127-auth-token",JSON.stringify({access_token:"smoke",refresh_token:"smoke",token_type:"bearer",expires_in:86400,expires_at:Math.floor(Date.now()/1000)+86400,user:{id:uid,aud:"authenticated",role:"authenticated",app_metadata:{},user_metadata:{vq_welcome_version:1}}}));};
async function context(width,member,admin=false){
  const ctx=await browser.newContext({viewport:{width,height:900},isMobile:width<600,hasTouch:width<600,reducedMotion:"reduce",serviceWorkers:"block"});
  if(member)await ctx.addInitScript(sign,admin?actor:"00000000-0000-4000-8000-00000000000b");
  else await ctx.addInitScript(()=>sessionStorage.setItem("vq-prompt-shown","fixture"));
  await ctx.route("**/*",r=>new URL(r.request().url()).hostname==="127.0.0.1"?r.continue():r.abort());
  await ctx.route("**/rest/v1/rpc/is_admin*",r=>r.fulfill({json:admin}));
  return ctx;
}
async function publicLifecycle(width,member){
  const ctx=await context(width,member);
  let now=start-60000, mode="disabled", reads=0, embeds=0, revision=1, videoId=id, hold=null;
  await ctx.route("**/rest/v1/rpc/zone_live_broadcast_read*",async r=>{
    reads++;
    const payload=mode==="error"?{status:503,json:{code:"synthetic_failure"}}:{json:mode==="disabled"?null:{video_id:videoId,revision,starts_at_ms:start,ends_at_ms:mode==="short"?now+1000:end,checked_at_ms:now}};
    const delayed=hold;
    if(delayed){hold=null;delayed.seen();await delayed.until;}
    try{return await r.fulfill(payload);}catch(e){if(!r.request().failure())throw e;}
  });
  await ctx.route("https://www.youtube-nocookie.com/embed/**",r=>{
    embeds++;assert.equal(r.request().url(),"https://www.youtube-nocookie.com/embed/"+id+"?playsinline=1");
    return r.fulfill({contentType:"text/html",body:"<!doctype html><title>Synthetic player</title><p>Native Play test placeholder</p>"});
  });
  try {
    const p=await ctx.newPage();
    await p.clock.install({time:new Date(now)});
    const first=p.waitForResponse(r=>r.url().includes("/rpc/zone_live_broadcast_read"));
    await p.goto(base+"/community",{waitUntil:"domcontentloaded"});await first;
    const card=p.getByRole("region",{name:"Hazie Thoughts × High Codes"});
    await (member?p.locator(".zone-composer"):p.getByText("Join the conversation",{exact:true})).waitFor({state:"visible",timeout:60000});
    assert.equal(await card.count(),0,"disabled by default");
    mode="active";now=start-29000;
    await p.clock.fastForward(31000);await card.waitFor({state:"visible",timeout:30000});
    await card.getByText("Scheduled",{exact:true}).waitFor();
    assert.equal(await card.locator("iframe").count(),0);
    const watch=card.getByRole("link",{name:"Watch on YouTube"});
    assert.equal(await watch.getAttribute("href"),"https://www.youtube.com/watch?v="+id);
    now=start+1000;await p.clock.fastForward(30000);
    const load=card.getByRole("button",{name:"Load YouTube player"});await load.waitFor({state:"visible"});
    assert.equal(embeds,0);
    await load.click();await p.frameLocator("iframe[title='Hazie Thoughts × High Codes on YouTube']").getByText("Native Play test placeholder").waitFor();
    assert.equal(embeds,1);const frame=card.locator("iframe");
    assert.ok(!(await frame.getAttribute("allow")).includes("autoplay"));
    assert.equal(await frame.getAttribute("referrerpolicy"),"strict-origin-when-cross-origin");
    const fit=await frame.evaluate(el=>{const b=el.getBoundingClientRect();return {w:b.width,h:b.height,left:b.left,right:b.right,viewport:innerWidth,scroll:document.documentElement.scrollWidth};});
    assert.ok(fit.w>=200&&fit.h>=200&&fit.left>=-1&&fit.right<=fit.viewport+1&&fit.scroll<=fit.viewport+1,JSON.stringify(fit));
    // A stop/re-publish can occur entirely between polls. Exact revision changes still remove
    // the loaded player even for the same video URL/window and require another explicit load.
    revision++;now+=11000;await p.clock.fastForward(11000);await load.waitFor({state:"visible"});
    assert.equal(await card.locator("iframe").count(),0,"new revision remounts the player");
    await load.click();await p.frameLocator("iframe[title='Hazie Thoughts × High Codes on YouTube']").getByText("Native Play test placeholder").waitFor();
    assert.equal(embeds,2);
    // Synthetic iPhone background/resume: visibility invalidates any stale receipt immediately,
    // then re-reads instead of restoring a player from before the app slept.
    async function visibility(hidden){await p.evaluate(hidden=>{
      Object.defineProperty(document,"hidden",{configurable:true,value:hidden});
      document.dispatchEvent(new Event("visibilitychange"));
    },hidden);}
    await visibility(true);await card.waitFor({state:"detached"});
    await visibility(false);await load.waitFor({state:"visible"});assert.equal(await card.locator("iframe").count(),0);

    if(width===390 && member){
      // Hold an older response, then simulate another resume. The current receipt must bind
      // to the new exact event; releasing an aborted older read never resurrects its iframe.
      let seen,release;const observed=new Promise(r=>{seen=r;}),until=new Promise(r=>{release=r;});
      hold={seen,until};await visibility(true);await visibility(false);
      let deadline;try{await Promise.race([observed,new Promise((_,reject)=>{deadline=setTimeout(()=>reject(Error("held read not observed")),30000);})]);}finally{clearTimeout(deadline);}
      videoId="VQTEST00002";revision++;await visibility(true);await visibility(false);
      await card.locator('a[href="https://www.youtube.com/watch?v=VQTEST00002"]').waitFor({state:"visible"});
      assert.equal(await card.getByRole("link",{name:"Watch on YouTube"}).getAttribute("href"),"https://www.youtube.com/watch?v="+videoId);
      release();
      // A later refresh keeps the new receipt, even if the old transport finishes.
      now+=11000;await p.clock.fastForward(11000);
      assert.equal(await card.getByRole("link",{name:"Watch on YouTube"}).getAttribute("href"),"https://www.youtube.com/watch?v="+videoId);
      assert.equal(await card.locator("iframe").count(),0);
      videoId=id;revision++;
    }
    // Immediate DB stop: no stale iframe or previous environment pilot after next visible poll.
    mode="disabled";now+=11000;await p.clock.fastForward(11000);await card.waitFor({state:"detached"});
    assert.equal(await p.locator(".zlive iframe").count(),0);
    // A future fresh configuration needs a new explicit load; it may not resurrect loaded state.
    mode="active";revision++;now+=31000;await p.clock.fastForward(31000);await load.waitFor({state:"visible"});assert.equal(await card.locator("iframe").count(),0);
    mode="error";now+=11000;await p.clock.fastForward(11000);await card.waitFor({state:"detached"});
    mode="short";revision++;now+=31000;await p.clock.fastForward(31000);await card.waitFor({state:"visible"});
    await p.clock.fastForward(2000);await card.waitFor({state:"detached"});
    if(width===390&&member){mode="active";revision++;await p.goto(base+"/");await p.goto(base+"/community",{waitUntil:"domcontentloaded"});await load.waitFor({state:"visible"});assert.equal(await card.locator("iframe").count(),0,"fresh Zone entry after navigation requires explicit load");}
    assert.ok(reads>=6);console.log("ok real Zone runtime disabled/scheduled/click/native/stop/error/expiry @"+width+" "+(member?"member":"guest"));
  }finally{await ctx.close();}
}
try {
  for(const width of [390,430,951,1440])await publicLifecycle(width,true);
  await publicLifecycle(390,false);
  const regular=await context(390,true,false);
  try{
    let privateReads=0;await regular.route("**/rest/v1/rpc/zone_live_broadcast_admin_read*",r=>{privateReads++;return r.fulfill({status:403,json:null});});
    const p=await regular.newPage();await p.goto(base+"/admin/live-broadcast",{waitUntil:"domcontentloaded"});
    await p.getByText("A verified MFA admin account is required.",{exact:false}).waitFor({state:"visible"});
    assert.equal(await p.getByRole("button",{name:"Review schedule"}).count(),0);assert.equal(privateReads,0);
  }finally{await regular.close();}
  const owner=await context(390,true,true);
  try{
    let revision=0,current=null,history=[],writes=0;
    await owner.route("**/rest/v1/rpc/zone_live_broadcast_admin_read*",r=>r.fulfill({json:{revision,current,history}}));
    await owner.route("**/rest/v1/rpc/zone_live_broadcast_schedule*",r=>{
      const payload=r.request().postDataJSON();assert.deepEqual(payload,{p_expected_revision:0,p_video_id:id,p_starts_at:"2027-01-01T01:15:00Z",p_ends_at:"2027-01-01T03:15:00Z",p_approved:true});
      writes++;current={revision:++revision,previous_revision:0,action:"schedule",actor_id:actor,recorded_at:"2027-01-01T01:10:00Z",video_id:id,starts_at:payload.p_starts_at,ends_at:payload.p_ends_at,approved:true};history=[current];return r.fulfill({json:current});
    });
    await owner.route("**/rest/v1/rpc/zone_live_broadcast_stop*",r=>{
      assert.deepEqual(r.request().postDataJSON(),{p_expected_revision:1});writes++;
      current={revision:++revision,previous_revision:1,action:"stop",actor_id:actor,recorded_at:"2027-01-01T01:20:00Z",video_id:null,starts_at:null,ends_at:null,approved:false};history=[current,...history];return r.fulfill({json:current});
    });
    const p=await owner.newPage();await p.clock.install({time:new Date(start-60000)});
    await p.goto(base+"/admin/live-broadcast",{waitUntil:"domcontentloaded"});
    await p.getByRole("button",{name:"Review schedule"}).waitFor({timeout:60000});
    await p.getByLabel("Exact YouTube video ID").fill(id);await p.getByLabel(/Starts at/).fill("2027-01-01T01:15:00Z");await p.getByLabel(/Ends at/).fill("2027-01-01T03:15:00Z");
    await p.getByRole("button",{name:"Review schedule"}).click();
    const approve=p.getByRole("button",{name:"Publish approved broadcast"});await approve.waitFor();
    assert.ok(await approve.isDisabled());assert.equal(writes,0);
    await p.getByRole("checkbox",{name:/I verified the Hazie Thoughts creator/}).check();await approve.click();
    await p.getByRole("button",{name:"Stop broadcast now"}).waitFor();assert.equal(writes,1);
    await p.getByRole("button",{name:"Stop broadcast now"}).click();
    await p.getByText("Revision 2 · Stopped",{exact:true}).waitFor();assert.equal(writes,2);
    await p.getByText(/#1 · schedule/).waitFor();await p.getByText(/#2 · stop/).waitFor();
    console.log("ok real admin gate, review/confirm exact schedule, stop and append-only audit (synthetic)");
  }finally{await owner.close();}
}finally{await browser.close();}
