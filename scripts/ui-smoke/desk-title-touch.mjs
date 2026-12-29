// Real desk landing routes on the local Burgundy synthetic stub only. No member account or live provider.
import assert from "node:assert/strict";
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||"playwright");
const base=process.env.UI_SMOKE_URL||"http://127.0.0.1:3102";
assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(base),"desk UI smoke must use local synthetic server");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||process.env.PLAYWRIGHT_EXECUTABLE,headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
const routes=[["nba","NBA Desk"],["nfl","NFL Desk"],["nhl","NHL Desk"],["ncaab","NCAAB Desk"],["soccer","Soccer Desk"],["boxing","Boxing Desk"],["ufc","UFC Desk"]];
try {
 for(const width of [390,430,1440]){
  const phone=width<600;
  const ctx=await browser.newContext({viewport:{width,height:phone?860:1000},isMobile:phone,hasTouch:phone,reducedMotion:"reduce"});
  await ctx.addInitScript(origin=>{if(location.origin===origin)sessionStorage.setItem("vq-prompt-shown","fixture")},new URL(base).origin);
  await ctx.route("**/*",route=>{const u=new URL(route.request().url());return u.origin===new URL(base).origin||u.hostname==="127.0.0.1"?route.continue():route.abort()});
  const page=await ctx.newPage();
  try{
    for(const [sport,name] of routes){
      const res=await page.goto(base+"/"+sport,{waitUntil:"domcontentloaded",timeout:180000});
      assert.equal(res?.status(),200,`${sport} @${width}`);
      const shell=page.locator(`.shell[data-vq-sport-desk="${sport}"]`);
      const title=shell.locator(`[data-vq-desk-title="${sport}"]`);
      await title.getByRole("heading",{name,exact:true,level:1}).waitFor({timeout:60000});
      assert.equal(await title.getByRole("heading",{name,exact:true,level:1}).count(),1);
      assert.equal(await shell.getByRole("heading",{name,exact:true,level:1}).count(),1,`${name}: unique accessible desk heading`);
      const g=await page.evaluate(sport=>{
        const shell=document.querySelector(`.shell[data-vq-sport-desk="${sport}"]`);
        const row=shell.querySelector(`[data-vq-desk-title="${sport}"]`),h=row.querySelector("h1"),rail=shell.querySelector(".sports-rail"),bar=shell.querySelector(".topbar"),tabs=shell.querySelector(".desk-tabs-bar");
        const r=row.getBoundingClientRect(),a=h.getBoundingClientRect(),b=rail.getBoundingClientRect(),t=bar.getBoundingClientRect(),z=tabs?.getBoundingClientRect();
        const viewport=document.querySelector('meta[name="viewport"]')?.content||"";
        // Read true page width rather than allowing an overflow:hidden rule to mask wide content.
        const roots=[document.documentElement,document.body],prior=roots.map(el=>el.style.overflowX);
        roots.forEach(el=>el.style.overflowX="visible");const documentWidth=document.documentElement.scrollWidth;roots.forEach((el,i)=>el.style.overflowX=prior[i]);
        return {width:innerWidth,documentWidth,titleTop:r.top,titleBottom:r.bottom,titleHeight:r.height,titleLeft:a.left,titleRight:a.right,headingSize:parseFloat(getComputedStyle(h).fontSize),railBottom:b.bottom,railTop:b.top,headerBottom:t.bottom,tabsTop:z&&z.height?z.top:null,viewport,touch:getComputedStyle(document.documentElement).touchAction,coarse:matchMedia("(pointer:coarse)").matches,scale:visualViewport?.scale};
      },sport);
      assert.equal(g.width,width,`${name} @${width}: true device-width viewport`);
      assert.ok(g.documentWidth<=width+1,`${name} @${width}: actual horizontal overflow ${JSON.stringify(g)}`);
      assert.ok(g.headingSize>=22&&g.titleHeight>=42,`${name}: visible substantial title ${JSON.stringify(g)}`);
      assert.ok(g.titleLeft>=0&&g.titleRight<=width+1,`${name}: heading within viewport`);
      assert.ok(g.railTop>=g.headerBottom-2&&g.titleTop>=g.railBottom+4,`${name}: independent title row below sticky rail ${JSON.stringify(g)}`);
      if(g.tabsTop!==null)assert.ok(g.tabsTop>=g.titleBottom-1,`${name}: title does not overlap tabs`);
      assert.match(g.viewport,/width=device-width/);assert.doesNotMatch(g.viewport,/maximum-scale|user-scalable\s*=\s*no/i);
      if(phone){
        assert.ok(g.coarse&&g.scale===1,`${name}: initial mobile scale 1`);
        assert.equal(g.touch,"manipulation","browser mode preserves native pinch zoom");
        const rails=await page.evaluate(()=>{
          const rail=document.querySelector(".sports-rail"),before=window.scrollX;
          const max=rail.scrollWidth-rail.clientWidth;rail.scrollTo({left:max,behavior:"instant"});
          const moved=rail.scrollLeft;rail.scrollTo({left:0,behavior:"instant"});
          const input=[...document.querySelectorAll(".shell input, .shell textarea, .shell select")].filter(el=>!["checkbox","radio","range","hidden","file","button","submit"].includes(el.type)&&el.getBoundingClientRect().width>0).map(el=>parseFloat(getComputedStyle(el).fontSize));
          // Synthetic CSS probe when no text input is visible on a guest desk.
          const probe=document.createElement("input");probe.type="search";document.querySelector("#main-content").append(probe);
          const probeSize=parseFloat(getComputedStyle(probe).fontSize);probe.remove();
          return {max,moved,pageX:window.scrollX,before,input,probeSize};
        });
        assert.ok(rails.max>0&&rails.moved>0&&rails.pageX===rails.before,`${name}: rail remains independently scrollable`);
        assert.ok(rails.probeSize>=16&&rails.input.every(n=>n>=16),`${name}: readable inputs avoid iOS input zoom`);
      }
      console.log(`ok ${name} @${width}: title/rail/tabs and overflow`);
    }
    if(phone){
      const cdp=await ctx.newCDPSession(page);
      await cdp.send("Emulation.setEmulatedMedia",{features:[{name:"display-mode",value:"standalone"}]});
      const app=await page.evaluate(()=>({standalone:matchMedia("(display-mode: standalone)").matches,touch:getComputedStyle(document.documentElement).touchAction}));
      if(app.standalone)assert.equal(app.touch,"pan-x pan-y","standalone touch app pans without disabling OS zoom");
      else console.log("Chromium display-mode emulation unavailable; standalone CSS checked statically, device behavior unclaimed");
      await cdp.detach();
    }
  }finally{await ctx.close()}
 }
}finally{await browser.close()}
