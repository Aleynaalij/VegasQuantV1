// Soccer parity: Burgundy entry point, synthetic member/report/price data only.
// All external traffic is blocked (no live provider or production access).
import assert from "node:assert/strict";
import fs from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3102";
assert.equal(new URL(base).hostname, "127.0.0.1");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || process.env.PLAYWRIGHT_EXECUTABLE,
  headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const version = fs.readFileSync("src/components/app-refresh-notice.tsx", "utf8").match(/const VERSION = "([^"]+)"/)[1];
const ids = ["eng.1","esp.1","fra.1","ita.1","ger.1","uefa.champions","por.1","ned.1","eng.fa","ita.coppa_italia","uefa.europa","tur.1","ksa.1","sco.1","bra.1"];
const now = Date.parse("2026-12-30T14:00:00Z");
const iso = h => new Date(now + h*3600000).toISOString();
const day = t => new Intl.DateTimeFormat("sv-SE",{timeZone:"America/New_York"}).format(t);
const days = week => Array.from({length:7},(_,i) => new Date(Date.parse(day(now))+(7*week+i)*86400000).toISOString().slice(0,10));
const club = (id,name) => ({id:"soccer:espn:"+id,provider_id:id,name,short_name:name,abbreviation:name.slice(0,3)});
const fixture = (league, live = false) => {
  const n=ids.indexOf(league);
  // These three pairs have exact observed fixture IDs; times/quotes below remain synthetic.
  const event=league==="ita.1"?"401875057":league==="sco.1"?"401878296":league==="fra.1"?"401876367":String(499000100+n);
  const home=league==="ita.1"?club("2925","Cagliari"):league==="sco.1"?club("263","Aberdeen"):league==="fra.1"?club("6997","Brest"):club(String(900+n),"Home "+league);
  const away=league==="ita.1"?club("3263","Genoa"):league==="sco.1"?club("269","Motherwell"):league==="fra.1"?club("176","Marseille"):club(String(990+n),"Away "+league);
  return {id:league+":"+(live?String(499000900+n):event),provider_id:live?String(499000900+n):event,sport:"soccer",slug:"synthetic-"+n+(live?"-live":""),home,away,start_time:iso(live?-0.5:2),start_time_tbd:false,status:live?"STATUS_SECOND_HALF":"STATUS_SCHEDULED",completed:false,home_score:live?1:null,away_score:live?0:null,season:2026,season_type:1,venue:"Synthetic ground",neutral_site:false,source:{url:"https://fixture.invalid",sha256:"0".repeat(64),retrieved_at:iso(-0.1)},updated_at:iso(-0.1),detail:live?"72'":""};
};
const binding = league => {
  const game=fixture(league), id="00000000-0000-4000-8000-"+String(ids.indexOf(league)).padStart(12,"0");
  const q=(market,outcomes,book="FanDuel",hours=-0.1)=>({game_id:id,observed_at:iso(hours),payload:{book,market,outcomes}});
  return {id,game,rows:[
    q("h2h",[{name:"home",price:123},{name:"draw",price:245},{name:"away",price:210}]),
    q("totals",[{name:"Over",price:-120,point:2.5},{name:"Under",price:110,point:2.5}]),
    q("player_goal_scorer_anytime",[{name:"Yes",description:"Synthetic "+league+" Scorer",price:180,provider_updated_at:iso(-1.5)}]),
    // France control mirrors its positive scorer/SOT and empty-assists coverage, but uses
    // strictly synthetic prices. A newer, worse book must not supply the best-book time.
    ...(league==="fra.1"?[
      q("player_goal_scorer_anytime",[{name:"Yes",description:"Synthetic "+league+" Scorer",price:160}],"DraftKings",-0.025),
      q("player_shots_on_target",[{name:"Over",point:0.5,description:"Synthetic "+league+" Scorer",price:115,provider_updated_at:iso(-1.7)}],"FanDuel",-0.2),
      q("player_assists",[]),
    ]:[]),
  ]};
};
const report = (league,live) => {
  const g=fixture(league,live);
  const score=(name,i)=>({date:iso(-24*(i+1)).slice(0,10),home:name,away:"Opponent "+i,hg:2,ag:1});
  const side=t=>({name:t.name,recent:Array.from({length:5},(_,i)=>score(t.name,i)),overall:{n:17,wins:10,draws:4,losses:3,scored:1.6,allowed:0.8,btts:.35,over15:.5,over25:.4},venue:{n:8,wins:5,draws:2,losses:1,scored:2,allowed:1,btts:.5,over15:.7,over25:.5}});
  const match={league,event:g.provider_id,kickoff:g.start_time,state:live?"live":"upcoming",status:live?"72'":"Scheduled",venue:g.venue,
    home:{name:g.home.name,teamId:g.home.provider_id,score:live?1:null},away:{name:g.away.name,teamId:g.away.provider_id,score:live?0:null},retrieved_at:iso(-.1),
    meetings:[{event:"499001111",kickoff:iso(-200),competition:"Synthetic other competition",home:{name:g.home.name,score:3},away:{name:g.away.name,score:2},finish:null}],
    stats:live?[{label:"On target",home:"4",away:"2"},{label:"Corners",home:"5",away:"0"}]:[],
    events:live?[{minute:"52'",kind:"goal",side:"home",player:"Synthetic Goal",assist:"Synthetic Assist"},{minute:"59'",kind:"yellow-card",side:"away",player:"Synthetic Card",assist:null}]:[]
  };
  const cups=["uefa.champions","uefa.europa","eng.fa","ita.coppa_italia"];
  const unavailable=live || cups.includes(league);
  return {report:{id:g.id,start:g.start_time,home:side(g.home),away:side(g.away),missing:0,through:iso(-24).slice(0,10),meetings:Array.from({length:5},(_,i)=>({...score(g.home.name,i),id:league+":past"+i,away:g.away.name})),model:unavailable?null:{p:[.51,.24,.25],h:1.6,a:1.1,btts:null,over15:.72,over:null,n:350},reason:unavailable?(live?"Forecast closed":"No validated home-advantage model for this format"):null},match};
};
async function context(width,member) {
  const history={allowed:true,reads:0,reportHold:null};
  const phone=width<600;
  const ctx=await browser.newContext({viewport:{width,height:900},isMobile:phone,hasTouch:phone,reducedMotion:"reduce",serviceWorkers:"block"});
  await ctx.addInitScript(({member,version})=>{
    sessionStorage.setItem("vq-prompt-shown","fixture");
    if(!member)return;
    const uid="00000000-0000-4000-8000-000000000001";
    localStorage.setItem("vq-app-refresh:"+uid,version);
    localStorage.setItem("sb-127-auth-token",JSON.stringify({access_token:"smoke",refresh_token:"smoke",token_type:"bearer",expires_in:86400,expires_at:Math.floor(Date.now()/1000)+86400,user:{id:uid,aud:"authenticated",role:"authenticated",app_metadata:{},user_metadata:{vq_welcome_version:1}}}));
  },{member,version});
  await ctx.route("**/*",r=>{const u=new URL(r.request().url());return u.hostname==="127.0.0.1"?r.continue():r.abort()});
  await ctx.route("**/rest/v1/rpc/membership_status*",r=>r.fulfill({json:{allowed:member,admin:false}}));
  await ctx.route("**/rest/v1/rpc/sports_home*",r=>r.fulfill({json:{version:1,sport:"soccer",access:member,games:[],markets:[],facts:[]}}));
  await ctx.route("**/rest/v1/rpc/competition_board*",r=>{
    const league=r.request().postDataJSON().l;
    // Scotland has match report data but no prices, as may occur on a quiet book slate.
    return r.fulfill({json:!member?null:league==="sco.1"?[]:[binding(league)]});
  });
  await ctx.route("**/api/soccer/fixtures?*",r=>{
    const u=new URL(r.request().url()),league=u.searchParams.get("league"),week=Number(u.searchParams.get("week"));
    return r.fulfill({json:{league,days:days(week),missing:league==="bra.1"?[days(week)[0]]:[],games:week===0?[fixture(league),fixture(league,true)]:[]}});
  });
  await ctx.route("**/api/soccer/competition?*",async r=>{
    const q=new URL(r.request().url()).searchParams,league=q.get("league");
    if(!member)return r.fulfill({status:403,json:null});
    const held=history.reportHold;
    if(held && held.league===league && held.event===q.get("event"))await held.until;
    const payload=league==="bra.1"?{status:503,json:null}:{json:report(league,q.get("event")===fixture(league,true).provider_id)};
    // A canonical fixture may acquire its quote UUID while the report is held.
    // The old request is deliberately aborted; the current exact request still resolves.
    try{ return await r.fulfill(payload); }catch(e){ if(!r.request().failure())throw e; }
  });
  await ctx.route("**/api/soccer/lineups?*",r=>r.fulfill({json:{state:"pending"}}));
  await ctx.route("**/rest/v1/rpc/competition_player_form*",r=>{
    const {l,home,away}=r.request().postDataJSON();
    if(l==="fra.1"){
      // The synthetic fixture-row comparison below explicitly opens France player quotes.
      assert.equal(home,fixture(l).home.provider_id);
      assert.equal(away,fixture(l).away.provider_id);
      return r.fulfill({json:[]});
    }
    history.reads++;
    assert.equal(l,"sco.1","only the explicitly opened selected Scotland history is queried");
    assert.equal(home,fixture("sco.1").home.provider_id);
    assert.equal(away,fixture("sco.1").away.provider_id);
    if(!history.allowed)return r.fulfill({status:403,json:{code:"42501",message:"Synthetic denial"}});
    return r.fulfill({json:Array.from({length:5},(_,i)=>({
      club:home,event:String(499003000+i),date:iso(-24*(i+1)),opponent:"Recorded opponent "+i,
      players:Array.from({length:11},(_,j)=>({id:String(98000+j),club:home,name:"Recorded player "+j,start:true,goals:0,assists:i===0?null:0,shots:i===0?null:1,minutes:90,estimated:false}))
    }))});
  });
  return {ctx,history};
}
try {
  for(const width of [390,430,1440]){
    const {ctx,history}=await context(width,true), p=await ctx.newPage(), errors=[];
    p.on("pageerror",e=>errors.push(e.message));
    try{
      await p.clock.setFixedTime(new Date(now));
      await p.goto(base+"/soccer?league=ita.1",{waitUntil:"domcontentloaded"});
      const picker=p.getByRole("combobox",{name:"Competition",exact:true});
      await picker.waitFor({timeout:60000});
      assert.equal(await picker.locator("option").count(),15);
      const leagues=width===1440?ids.slice(1):["ita.1","sco.1","uefa.champions","bra.1",...(width===390?["fra.1"]:[])];
      let previous="ita.1";
      for(const league of leagues){
        const expected=fixture(league),switching=league!==previous;
        let release=()=>{};
        if(switching){
          const until=new Promise(resolve=>{release=resolve;});
          history.reportHold={league,event:expected.provider_id,until};
        }
        const desk=p.locator(`.soccer-desk[data-competition="${league}"]`);
        const matchday=desk.locator(`.sd-matchday[data-competition="${league}"][data-fixture-event="${expected.provider_id}"]`);
        const form=matchday.locator(".sd-form"),fore=matchday.locator(".sd-fore"),book=matchday.locator(".sd-books"),fixtureRow=desk.locator(".soccer-match[data-state='upcoming']").first();
        try {
          await picker.selectOption(league);
          await p.waitForURL(u=>u.searchParams.get("league")===league);
          // URL updates before the App Router commits; never match previous league's generic headings.
          await desk.waitFor({state:"visible",timeout:30000});
          assert.equal(await desk.getByRole("combobox",{name:"Competition",exact:true}).inputValue(),league);
          assert.equal(await p.locator(".soccer-desk[data-competition]").count(),1,"only the selected competition is interactive");
          if(switching)assert.equal(await p.locator(`.soccer-desk[data-competition="${previous}"]`).count(),0,"previous league unmounted");
          await matchday.waitFor({state:"visible",timeout:30000});
          await fore.getByText(expected.home.name,{exact:true}).first().waitFor({state:"visible"});
          await fore.getByText(expected.away.name,{exact:true}).first().waitFor({state:"visible"});
          assert.ok((await fore.innerText()).includes(expected.home.name) && (await fore.innerText()).includes(expected.away.name),league+" exact fixture identity");
          if(switching){
            // The matching report is intentionally held, not timed with a sleep.
            await form.getByText("Loading match research…",{exact:true}).waitFor({state:"visible"});
            assert.equal(await form.locator(".sd-wdl").count(),0,"no previous form on the new fixture while loading");
            assert.equal(await form.getByText("Head-to-head · up to five in this competition",{exact:true}).count(),0,"no previous H2H on the new fixture while loading");
          }
        } finally {
          history.reportHold=null;
          release();
        }
        previous=league;
        if(league==="bra.1"){
          await form.getByText(/Match research unavailable/).waitFor({timeout:30000});
          assert.equal(await form.locator(".sd-wdl").count(),0);
          continue;
        }
        await form.getByText("Head-to-head · up to five in this competition",{exact:true}).waitFor({timeout:30000});
        const h2h=form.locator("details").filter({has:p.getByText("Head-to-head · up to five in this competition",{exact:true})});
        await h2h.locator("summary").click();
        await h2h.locator("p").first().waitFor();
        assert.equal(await h2h.locator("p").count(),5);
        const meetings=await h2h.locator("p").allTextContents();
        assert.ok(meetings.every(row=>row.includes(expected.home.name)&&row.includes(expected.away.name)),league+" exact H2H identity: "+JSON.stringify(meetings));
        const season=form.locator("details").filter({has:p.getByText("All venues · this season",{exact:true})});
        await season.locator("summary").click();
        // Labels share their row with two team values; assert actual visible opened data.
        const wdl=season.locator(".epl-row").filter({hasText:"W–D–L"});
        await wdl.waitFor();
        assert.equal(await season.evaluate(el=>el.open),true,"season record disclosure opened");
        assert.deepEqual(await wdl.locator("b").allTextContents(),["10–4–3","10–4–3"]);
        if(["uefa.champions","uefa.europa","eng.fa","ita.coppa_italia"].includes(league))await fore.getByText(/No validated home-advantage model/).waitFor();
        else await fore.getByText("51.0%",{exact:true}).waitFor();
        if(league==="sco.1"){
          await book.getByText(/No recent match-result prices/).waitFor();
          assert.equal(await fixtureRow.locator(".soccer-three").count(),0);
          const players=p.locator(".sd-players");
          assert.equal(history.reads,0,"no eager selected player history read");
          const entry=players.locator(".sd-player-history > summary");
          await entry.waitFor({state:"visible"});
          await entry.getByText("Explore recorded player form",{exact:true}).waitFor({state:"visible"});
          await entry.locator("svg.sd-player-chevron").waitFor({state:"visible"});
          const disclosure=await entry.evaluate(el=>{
            const style=getComputedStyle(el),icon=el.querySelector("svg.sd-player-chevron"),label=el.querySelector("span");
            const sample=document.createElement("span");
            sample.style.setProperty("color","var(--sd-gold)","important");
            el.append(sample);
            const gold=getComputedStyle(sample).color;
            sample.remove();
            const box=el.getBoundingClientRect(),iconBox=icon.getBoundingClientRect(),iconStyle=getComputedStyle(icon);
            return {height:box.height,width:box.width,color:style.color,labelColor:getComputedStyle(label).color,
              gold,border:style.borderTopStyle,iconColor:iconStyle.color,stroke:iconStyle.stroke,
              markerWidth:iconBox.width,markerHeight:iconBox.height,markerHidden:icon.getAttribute("aria-hidden"),
              theme:document.documentElement.dataset.theme,display:style.display};
          });
          assert.ok(disclosure.height>=44 && disclosure.width>=44 &&
            disclosure.color===disclosure.gold && disclosure.labelColor===disclosure.gold &&
            disclosure.iconColor===disclosure.gold && disclosure.stroke===disclosure.gold &&
            disclosure.border==="solid" && disclosure.markerWidth>=16 && disclosure.markerHeight>=16 &&
            disclosure.markerHidden==="true","player form disclosure "+league+" @"+width+": "+JSON.stringify(disclosure));
          await entry.click();
          const selection=players.getByRole("combobox",{name:"Player",exact:true});
          await selection.locator("option").filter({hasText:"Recorded player 0"}).waitFor({state:"attached"});
          await selection.selectOption(fixture("sco.1").home.provider_id+":98000");
          const rows=players.locator(".sd-player-table tbody tr");
          await rows.first().waitFor();
          assert.equal(await rows.count(),5);
          assert.deepEqual(await rows.first().locator("td").allTextContents().then(v=>v.slice(1)),["90","0","—","—"]);
          assert.equal(history.reads,1,"one selected-club history read, not one per player");
          await selection.selectOption(fixture("sco.1").home.provider_id+":98001");
          assert.equal(history.reads,1,"changing the selected player does not fetch");
          await entry.click();
          await players.locator(".sd-player-table").waitFor({state:"detached"});
          history.allowed=false;
          await entry.click();
          await players.getByText("Membership required to read player history.",{exact:true}).waitFor();
          assert.equal(await players.locator(".sd-player-table").count(),0,"denied reopen must not display old rows");
          assert.equal(history.reads,2);
          await p.locator(".sd-strip-rail button").filter({hasText:"Live"}).first().click();
          const corners=p.locator(".sd-context .epl-row").filter({hasText:"Corners"});
          await corners.waitFor();
          assert.deepEqual(await corners.locator("b").allTextContents(),["5","0"]);
          assert.equal(await p.locator(".sd-player-table").count(),0,"player selection clears on fixture change");
          await p.locator(".sd-context").getByText("Goals, assists & cards",{exact:true}).click();
          await p.locator(".sd-context").getByText(/Synthetic Assist/).waitFor();
          assert.equal(await p.locator(".sd-fore").getByText("51.0%",{exact:true}).count(),0);
        }else{
          await fixtureRow.locator(".soccer-three").getByText("+123",{exact:true}).waitFor();
          await fixtureRow.locator(".soccer-total").getByText("Over 2.5",{exact:true}).waitFor();
          await p.locator(".sd-props").getByText("Synthetic "+league+" Scorer",{exact:false}).first().waitFor();
          const card=matchday.locator(".sd-prop").filter({hasText:"Synthetic "+league+" Scorer"});
          const quoteTime=card.locator(".sd-prop-meta time");
          await quoteTime.waitFor({state:"visible"});
          assert.equal(await quoteTime.getAttribute("datetime"),iso(-0.1),"best selected scorer snapshot time");
          assert.equal(await quoteTime.innerText(),"Wed 8:54 AM ET");
          assert.match(await quoteTime.locator("..").innerText(),/FanDuel.*Checked/);
          if(league==="fra.1" && width===390){
            // The very same fixture/player/market/book in the ordinary fixture-row disclosure.
            const fixtureProps=fixtureRow.locator("details.soccer-props");
            await fixtureProps.locator("summary").click();
            const fixtureScorer=fixtureProps.locator(".soccer-prop-list").filter({has:p.getByRole("heading",{name:"Anytime goalscorer",exact:true})}).locator("li").filter({hasText:"Synthetic fra.1 Scorer"});
            const scorerTime=fixtureScorer.locator(".soccer-prop-who time");
            await scorerTime.waitFor({state:"visible"});
            assert.equal(await scorerTime.getAttribute("datetime"),await quoteTime.getAttribute("datetime"));
            assert.match(await fixtureScorer.innerText(),/FanDuel/);
            assert.equal(await card.locator(".sd-prop-price b").innerText(),"+180");
            assert.equal(await fixtureScorer.locator(".soccer-prop-price b").innerText(),"+180");
            const filters=matchday.getByRole("group",{name:"Prop market",exact:true});
            await filters.getByRole("button",{name:"1+ shots on target",exact:true}).click();
            await card.getByText("Wed 8:48 AM ET",{exact:true}).waitFor({state:"visible"});
            assert.equal(await quoteTime.getAttribute("datetime"),iso(-0.2),"changing the market changes the check time");
            assert.equal(await quoteTime.innerText(),"Wed 8:48 AM ET");
            const fixtureSot=fixtureProps.locator(".soccer-prop-list").filter({has:p.getByRole("heading",{name:"Shots on target",exact:true})}).locator("li").filter({hasText:"Synthetic fra.1 Scorer"});
            assert.equal(await fixtureSot.locator(".soccer-prop-who time").getAttribute("datetime"),await quoteTime.getAttribute("datetime"));
            await filters.getByRole("button",{name:"1+ assists",exact:true}).click();
            await matchday.getByText("No recent prices for this player market in this competition.",{exact:true}).waitFor();
            assert.equal(await matchday.locator(".sd-prop, .sd-add").count(),0,"no selectable assist or fake check time");
            assert.equal(await fixtureProps.getByRole("heading",{name:"Player assists",exact:true}).count(),0);
            await filters.getByRole("button",{name:"Anytime goal",exact:true}).click();
            const add=card.locator(".sd-add");
            await add.waitFor({state:"visible"});
            assert.equal(await add.isEnabled(),true);
            // Advance only the click's Date.now (not the component render or polling clock).
            // The already-rendered control must reject a stale leg at kickoff.
            const slipBefore=await p.evaluate(()=>localStorage.getItem("vq-lay-slip-v1:00000000-0000-4000-8000-000000000001"));
            await add.evaluate((button,kickoff)=>{
              const real=Date.now;
              try{Date.now=()=>kickoff;button.click();}finally{Date.now=real;}
            },Date.parse(expected.start_time));
            assert.equal(await add.getAttribute("aria-pressed"),"false","stale-at-tap must not add to the synthetic slip");
            assert.equal(await p.evaluate(()=>localStorage.getItem("vq-lay-slip-v1:00000000-0000-4000-8000-000000000001")),slipBefore);
            await fixtureProps.locator("summary").click();
          }
        }
        // Remove only the two document-level masks while measuring; intentional component rails
        // may scroll internally, but no content may force the whole page wider than the viewport.
        const measured=await p.evaluate(()=>{
          const roots=[document.documentElement,document.body],prev=roots.map(x=>x.style.overflowX);
          const initial={document:document.documentElement.scrollWidth,body:document.body.scrollWidth};
          try{
            roots.forEach(x=>x.style.overflowX="visible");
            const viewport=innerWidth,documentWidth=document.documentElement.scrollWidth,bodyWidth=document.body.scrollWidth;
            const describe=el=>{
              const box=el.getBoundingClientRect(),style=getComputedStyle(el);
              return {tag:el.tagName,class:typeof el.className==="string"?el.className.slice(0,140):"",
                x:Math.round(box.left*10)/10,right:Math.round(box.right*10)/10,width:Math.round(box.width*10)/10,
                scrollWidth:el.scrollWidth,clientWidth:el.clientWidth,overflowX:style.overflowX,position:style.position,
                minWidth:style.minWidth,whiteSpace:style.whiteSpace};
            };
            const offenders=documentWidth>viewport+1 ? [...document.body.querySelectorAll("*")].filter(el=>{
              const box=el.getBoundingClientRect(),style=getComputedStyle(el);
              if(!box.width||!box.height||style.visibility==="hidden"||style.display==="none")return false;
              const extendsPage=box.right>viewport+1 || box.left< -1 ||
                (style.overflowX==="visible" && el.scrollWidth>el.clientWidth+1 && box.left+el.scrollWidth>viewport+1);
              if(!extendsPage)return false;
              // A child inside a horizontally contained rail is expected to extend beyond its rail.
              for(let a=el.parentElement;a&&a!==document.body;a=a.parentElement){
                const r=a.getBoundingClientRect();
                if(/^(auto|scroll|hidden|clip)$/.test(getComputedStyle(a).overflowX) &&
                    r.left>=-1 && r.right<=viewport+1)return false;
              }
              return true;
            }).map(el=>({element:describe(el),parent:el.parentElement?describe(el.parentElement):null})).sort((a,b)=>
              Math.max(b.element.right,b.element.x+b.element.scrollWidth)-Math.max(a.element.right,a.element.x+a.element.scrollWidth)).slice(0,25):[];
            return {viewport,visualViewport:visualViewport?.width,clientWidth:document.documentElement.clientWidth,documentWidth,bodyWidth,initial,offenders};
          }finally{roots.forEach((x,i)=>x.style.overflowX=prev[i]);}
        });
        assert.ok(measured.documentWidth<=measured.viewport+1,league+" @"+width+" overflow: "+JSON.stringify(measured));
        assert.deepEqual(errors,[]);
      }
      console.log("ok synthetic member: "+leagues.length+" competitions @"+width);
    }finally{await ctx.close()}
    const {ctx:guest,history:guestHistory}=await context(width,false), q=await guest.newPage();
    try{
      await q.clock.setFixedTime(new Date(now));
      await q.goto(base+"/soccer?league=ita.1",{waitUntil:"domcontentloaded"});
      await q.locator(".sd-form").getByText(/Members see recent form/).waitFor({timeout:30000});
      assert.equal(await q.locator(".soccer-lines, .sd-chances, .sd-wdl, .sd-prop, .sd-context, .sd-players").count(),0);
      await q.locator("#soccer-research").getByText(/Player research is part of membership/).waitFor();
      assert.equal(guestHistory.reads,0,"guest makes no player history request");
      console.log("ok guest denial @"+width);
    }finally{await guest.close()}
  }
}finally{await browser.close()}
