// Official embed lifecycle in the real Zone UI; all YouTube traffic is intercepted, no actual video.
import assert from "node:assert/strict";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base=process.env.UI_SMOKE_URL || "http://127.0.0.1:3102";
assert.equal(new URL(base).hostname,"127.0.0.1");
const id="VQTEST00001",start=Date.parse("2026-12-31T01:15:00Z"),end=Date.parse("2026-12-31T03:15:00Z");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||process.env.PLAYWRIGHT_EXECUTABLE,headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
try {
  for(const width of [390,430,951,1440]){
    const phone=width<600,ctx=await browser.newContext({viewport:{width,height:900},isMobile:phone,hasTouch:phone,reducedMotion:"reduce",serviceWorkers:"block"});
    let embeds=0;
    try {
      await ctx.addInitScript(()=>{
        sessionStorage.setItem("vq-prompt-shown","fixture");
        localStorage.setItem("sb-127-auth-token",JSON.stringify({access_token:"smoke",refresh_token:"smoke",token_type:"bearer",expires_in:86400,expires_at:Math.floor(Date.now()/1000)+86400,user:{id:"00000000-0000-0000-0000-000000000001",aud:"authenticated",role:"authenticated",app_metadata:{},user_metadata:{vq_welcome_version:1}}}));
      });
      await ctx.route("**/*",r=>{const u=new URL(r.request().url());return u.hostname==="127.0.0.1"?r.continue():r.abort()});
      await ctx.route("https://www.youtube-nocookie.com/embed/**",r=>{
        const u=new URL(r.request().url());embeds++;
        assert.equal(u.pathname,"/embed/"+id);
        assert.equal(u.searchParams.has("autoplay"),false);assert.equal(u.searchParams.get("playsinline"),"1");
        return r.fulfill({contentType:"text/html",body:"<!doctype html><title>Mock official player</title><p>Synthetic embed only</p>"});
      });
      const p=await ctx.newPage();
      await p.clock.install({time:new Date(start-60000)});
      await p.goto(base+"/design-preview/zone-live?broadcast=fixture",{waitUntil:"domcontentloaded"});
      const card=p.getByRole("region",{name:"Hazie Thoughts × High Codes"});
      await card.waitFor({state:"visible",timeout:60000});
      await card.getByText("Scheduled",{exact:true}).waitFor();
      assert.equal(await card.locator("iframe").count(),0);assert.equal(embeds,0);
      const watch=card.getByRole("link",{name:"Watch on YouTube"});
      assert.equal(await watch.getAttribute("href"),"https://www.youtube.com/watch?v="+id);
      assert.equal(await watch.getAttribute("target"),"_blank");assert.equal(await watch.getAttribute("rel"),"noopener noreferrer");
      const ordered=await p.evaluate(()=>{const daily=document.querySelector(".zd-daily"),live=document.querySelector(".zlive"),composer=document.querySelector(".zone-composer");return !!daily&&!!live&&!!composer&&Boolean(daily.compareDocumentPosition(live)&Node.DOCUMENT_POSITION_FOLLOWING)&&Boolean(live.compareDocumentPosition(composer)&Node.DOCUMENT_POSITION_FOLLOWING)});
      assert.ok(ordered,"daily cards preserve order, public broadcast above composer");
      await p.clock.fastForward(61000);
      const play=card.getByRole("button",{name:"Load YouTube player"});
      await play.waitFor({state:"visible"});
      assert.equal(embeds,0,"no third-party iframe before explicit click");
      await play.click();
      const iframe=card.locator("iframe");await iframe.waitFor({state:"visible"});
      await p.frameLocator("iframe[title='Hazie Thoughts × High Codes on YouTube']").getByText("Synthetic embed only").waitFor();
      assert.equal(embeds,1);assert.equal(await iframe.getAttribute("referrerpolicy"),"strict-origin-when-cross-origin");
      assert.equal((await iframe.getAttribute("allow")).split(";").map(x=>x.trim()).includes("autoplay"),false,"no autoplay permission");
      await card.getByText("Press Play in the YouTube player. YouTube controls playback and ads.",{exact:true}).waitFor({state:"visible"});
      assert.equal(await iframe.getAttribute("src"),"https://www.youtube-nocookie.com/embed/"+id+"?playsinline=1");
      const box=await iframe.evaluate(el=>{const r=el.getBoundingClientRect();return {w:r.width,h:r.height,left:r.left,right:r.right,viewport:innerWidth,documentWidth:document.documentElement.scrollWidth}});
      assert.ok(box.w>=200&&box.h>=200&&box.left>=-1&&box.right<=box.viewport+1&&box.documentWidth<=box.viewport+1,"iframe fits @"+width+" "+JSON.stringify(box));
      assert.ok(await watch.isVisible(),"external fallback remains visible during playback");
      await p.clock.fastForward(end-start+2000);
      await card.waitFor({state:"detached"});assert.equal(await p.locator(".zlive iframe").count(),0);
      assert.ok(await p.locator(".zd-main > .zone-composer").evaluate(el=>el.parentElement.firstElementChild===el),"expiry restores composer as first feed child");
      await p.goto(base+"/design-preview/zone-live",{waitUntil:"domcontentloaded"});
      const composer=p.locator(".zd-main > .zone-composer");
      await composer.waitFor({state:"visible",timeout:60000});
      assert.equal(await p.locator(".zlive").count(),0,"disabled-default absent for signed-in member");
      assert.ok(await composer.evaluate(el=>el.parentElement.firstElementChild===el && Boolean(document.querySelector(".zd-daily").compareDocumentPosition(el)&Node.DOCUMENT_POSITION_FOLLOWING)),"disabled-default daily cards still precede composer directly");
      console.log("ok live broadcast scheduled/active/click/embed/expiry @"+width);
    }finally{await ctx.close()}
  }
  // Public video is not made contingent on a VQ membership. Disabled default is hidden.
  const guest=await browser.newContext({viewport:{width:390,height:900},serviceWorkers:"block"});
  try {
    await guest.addInitScript(()=>sessionStorage.setItem("vq-prompt-shown","fixture"));
    await guest.route("**/*",r=>new URL(r.request().url()).hostname==="127.0.0.1"?r.continue():r.abort());
    const p=await guest.newPage();
    await p.clock.install({time:new Date(start+1000)});
    await p.goto(base+"/design-preview/zone-live?broadcast=fixture",{waitUntil:"domcontentloaded"});
    await p.getByRole("region",{name:"Hazie Thoughts × High Codes"}).waitFor({state:"visible",timeout:60000});
    assert.equal(await p.locator(".zlive iframe").count(),0);
    await p.goto(base+"/design-preview/zone-live",{waitUntil:"domcontentloaded"});
    await p.getByText("Join the conversation",{exact:true}).waitFor({state:"visible",timeout:60000});
    assert.equal(await p.locator(".zlive").count(),0);
    console.log("ok guest public broadcast and disabled default");
  }finally{await guest.close()}
}finally{await browser.close()}
