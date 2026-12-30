// Podcast-first Home (Mike/Elo design contract, Dec 28), on the burgundy presentation.
// Needs a dev server with VQ_BURGUNDY_PREVIEW=1 and VQ_DESIGN_FIXTURES=1, and the synthetic stub.
//  1. The real entry point (/): no greeting, no sport/Fear pill row and no headline carousel above
//     Tonight's Board; with no approved clip there is no hero and the board leads; no Lays tab.
//  2. /design-preview/home: the synthetic 16:9 clip starts according to device preference with captions showing,
//     credits its show, pauses for good when paused, falls back on denial, keeps the board
//     still; reduced motion means no autoplay; denied playback is explained; media that fails to
//     load keeps its card with an honest note; long names truncate; members without a price read
//     "Price unverified"; the last row clears the fixed bottom nav; nothing overflows the page.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";
const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const webm = fixture("podcast-synthetic.webm");
const vtt = fixture("podcast-synthetic.vtt");
const secondWebm = fixture("podcast-playlist-second.webm");

// One synthetic upcoming NBA game with long names, so the real Home has a board row to check.
// Home reads tonight's NBA list in the browser, so the list request is answered here.
// Real-route Board smoke uses a deliberately late, fixed Eastern clock on the current
// local day. The old wall-clock +2h fixture crossed into tomorrow after 10 PM ET,
// so a correct Tonight's Board could be empty. Exercise both sides of midnight instead.
// Only Date is fixed; timers, playback, and design-fixture journeys run normally.
const etDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
const [year, month, day] = etDay.format(new Date()).split("-").map(Number);
// 03:15 UTC next day = 22:15 EST / 23:15 EDT; +30m remains today in either case.
const boardClock = Date.UTC(year, month - 1, day + 1, 3, 15);
const iso = (h) => new Date(boardClock + h * 3600000).toISOString();
const nbaGame = {
  id: "00000000-0000-4000-8000-000401995001", slug: "home-podcast-first-fixture",
  away_team: "Sample Northwestern Longname Wildcats", home_team: "Sample Southern Extended Name Hawks",
  away_abbreviation: "SNW", tipoff: iso(0.5), tipoff_tbd: false, status: "STATUS_SCHEDULED",
};
const nextDayGame = {
  ...nbaGame, id: "00000000-0000-4000-8000-000401995002",
  slug: "home-podcast-first-tomorrow", tipoff: iso(2),
};
assert.equal(etDay.format(new Date(boardClock)), etDay.format(new Date(nbaGame.tipoff)));
assert.notEqual(etDay.format(new Date(boardClock)), etDay.format(new Date(nextDayGame.tipoff)));

// Synthetic stored sports_home fixture, no provider calls.
const nhlLive={id:"00000000-0000-4000-8000-000401893015",provider_id:"401893015",slug:"edm-wsh-401893015",sport:"nhl",start_time:iso(-0.1),status:"STATUS_IN_PROGRESS",away:{name:"Edmonton Oilers",short_name:"Oilers",abbreviation:"EDM",provider_id:"6"},home:{name:"Washington Capitals",short_name:"Capitals",abbreviation:"WSH",provider_id:"23"},away_score:2,home_score:2,source:{retrieved_at:iso(-0.01)}};
const nhlFuture={...nhlLive,id:"00000000-0000-4000-8000-000401893016",provider_id:"401893016",slug:"tb-car-401893016",start_time:iso(0.5),status:"STATUS_SCHEDULED",away:{name:"Tampa Bay Lightning",short_name:"Lightning",abbreviation:"TB",provider_id:"20"},home:{name:"Carolina Hurricanes",short_name:"Hurricanes",abbreviation:"CAR",provider_id:"7"},away_score:null,home_score:null};
const nhlFinal={...nhlLive,id:"00000000-0000-4000-8000-000401893017",provider_id:"401893017",slug:"nyr-bos-401893017",status:"STATUS_FINAL",away:{name:"New York Rangers",short_name:"Rangers",abbreviation:"NYR"},home:{name:"Boston Bruins",short_name:"Bruins",abbreviation:"BOS"},away_score:3,home_score:1};
const nhlTbd={...nhlFuture,id:"00000000-0000-4000-8000-000401893018",provider_id:"401893018",slug:"tor-mtl-401893018",start_time_tbd:true,away:{name:"Maple Leafs",short_name:"Maple Leafs",abbreviation:"TOR"},home:{name:"Canadiens",short_name:"Canadiens",abbreviation:"MTL"}};
const nhlBadQuote={...nhlFuture,id:"00000000-0000-4000-8000-000401893019",provider_id:"401893019",slug:"van-sea-401893019",away:{name:"Vancouver Canucks",short_name:"Canucks",abbreviation:"VAN"},home:{name:"Seattle Kraken",short_name:"Kraken",abbreviation:"SEA"}};
const nhlOldQuote={...nhlFuture,id:"00000000-0000-4000-8000-000401893020",provider_id:"401893020",slug:"ana-lak-401893020",away:{name:"Anaheim Ducks",short_name:"Ducks",abbreviation:"ANA",provider_id:"25"},home:{name:"Los Angeles Kings",short_name:"Kings",abbreviation:"LAK",provider_id:"26"}};
const nhlMarkets=[nhlFuture,nhlTbd,nhlFinal,nhlLive,nhlBadQuote,nhlOldQuote].flatMap(g=>["away","home"].map((side,i)=>({id:g.id+"-"+side,game_id:g.id,sport:"nhl",market:"h2h",period:"full_game",book:"FanDuel",side,selection:g.id===nhlBadQuote.id?g[side==="away"?"home":"away"].name:g[side].name,odds:i?-120:105,observed_at:g.id===nhlOldQuote.id?iso(-25):iso(-0.01),expires_at:g.id===nhlOldQuote.id?iso(-24.5):iso(0.02),line:null,player:null,athlete_id:null,direction:null})));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || process.env.PLAYWRIGHT_EXECUTABLE,
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--autoplay-policy=no-user-gesture-required"],
});

const signIn = () => {
  sessionStorage.setItem("vq-prompt-shown", "fixture");
  localStorage.setItem("sb-127-auth-token", JSON.stringify({
    access_token: "smoke", refresh_token: "smoke", token_type: "bearer", expires_in: 86400,
    expires_at: Math.floor(Date.now() / 1000) + 86400,
    user: { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated",
      app_metadata: {}, user_metadata: { vq_welcome_version: 1 } },
  }));
};

async function open(width, path, { media = "ok", denyPlay = false, holdPlay = false, role = "guest", motion = "reduce", audioPref = "muted", denySound = false, delaySecond = 0, saveData = false, browserInstance = browser, observePlay = false } = {}) {
  const phone = width < 600;
  const ctx = await browserInstance.newContext({
    viewport: { width, height: phone ? 860 : 1000 },
    isMobile: phone,
    hasTouch: phone,
    reducedMotion: motion,
  });
  if (role === "guest") await ctx.addInitScript(() => sessionStorage.setItem("vq-prompt-shown", "fixture"));
  else await ctx.addInitScript(signIn);
  if(audioPref)await ctx.addInitScript(pref=>localStorage.setItem("vq-home-podcast-audio-v1",pref),audioPref);
  if(saveData)await ctx.addInitScript(()=>Object.defineProperty(navigator,"connection",{configurable:true,value:{saveData:true}}));
  if(observePlay)await ctx.addInitScript(()=>{
    const nativePlay=HTMLMediaElement.prototype.play;
    const attempts=[],gestures=[];
    for(const type of ["pointerdown","mousedown","touchstart","keydown","click"]){
      document.addEventListener(type,event=>{if(event.isTrusted)gestures.push(type)},true);
    }
    HTMLMediaElement.prototype.play=function(){
      attempts.push({muted:this.muted,active:navigator.userActivation.hasBeenActive,
        transient:navigator.userActivation.isActive,trustedGestures:[...gestures]});
      return nativePlay.call(this);
    };
    // Observe entirely inside the page before any Playwright locator or evaluate can
    // manufacture CDP activation. Console observation never simulates a gesture.
    const poll=setInterval(()=>{
      const status=document.querySelector(".hp-note")?.textContent??"";
      if(attempts.length&&/Playing with sound|Tap speaker for sound|Browser blocked playback/.test(status)){
        clearInterval(poll);
        console.log("VQ_COLD_PODCAST "+JSON.stringify({attempts,status,pref:localStorage.getItem("vq-home-podcast-audio-v1"),trustedGestures:gestures}));
      }
    },50);
  });
  if(denySound)await ctx.addInitScript(()=>{
    const nativePlay=HTMLMediaElement.prototype.play;window.__podcastPlayModes=[];
    HTMLMediaElement.prototype.play=function(){window.__podcastPlayModes.push(this.muted);if(!this.muted&&window.__podcastPlayModes.filter(v=>!v).length===1)return Promise.reject(new DOMException("sound denied","NotAllowedError"));return nativePlay.call(this)};
  });
  if (denyPlay)
    await ctx.addInitScript(() => {
      HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException("denied", "NotAllowedError"));
    });
  if (holdPlay) await ctx.addInitScript(() => {
    const nativePlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      return new Promise((resolve, reject) => { window.__resumePodcastPlay = () => nativePlay.call(this).then(resolve, reject); });
    };
  });
  const external = [];
  await ctx.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("podcast-playlist-second.webm"))
      return delaySecond ? new Promise(resolve=>setTimeout(resolve,delaySecond)).then(()=>route.fulfill({body:secondWebm,contentType:"video/webm"})) : route.fulfill({ body: secondWebm, contentType:"video/webm" });
    if (url.pathname.endsWith("podcast-replacement.webm"))
      return route.fulfill({ body: webm, contentType: "video/webm" });
    if (url.pathname.endsWith("podcast-synthetic.webm"))
      return media === "ok"
        ? route.fulfill({ body: webm, contentType: "video/webm" })
        : route.fulfill({ status: 404, body: "" });
    if (url.pathname.endsWith("podcast-synthetic.vtt"))
      return route.fulfill({ body: vtt, contentType: "text/vtt" });
    if (path === "/" && url.pathname === "/api/live" && url.searchParams.get("sport") === "nhl")
      return route.fulfill({json:{games:[{id:"401893999",start:nhlLive.start_time,state:"in",detail:"Wrong fixture",away:{name:"Oilers",abbreviation:"EDM",score:9},home:{name:"Capitals",abbreviation:"WSH",score:0}},{id:"401893015",start:nhlLive.start_time,state:"in",detail:"Reversed same fixture",away:{name:"Washington Capitals",abbreviation:"WSH",score:8},home:{name:"Edmonton Oilers",abbreviation:"EDM",score:1}}],retrievedAt:iso(0)}});
    if (path === "/" && url.pathname === "/rest/v1/rpc/sports_home" && route.request().postDataJSON()?.p_sport === "nhl")
      return route.fulfill({json:{version:1,sport:"nhl",access:role!=="guest",games:[nhlLive,nhlFuture,nhlFinal,nhlTbd,nhlBadQuote,nhlOldQuote],markets:nhlMarkets}});
    if (path === "/" && url.pathname === "/rest/v1/rpc/membership_status")
      return route.fulfill({json:{allowed:role!=="guest"}});
    if (url.pathname === "/rest/v1/rpc/is_admin") return route.fulfill({ json: role === "owner" });
    if (url.pathname === "/rest/v1/nba_games" && url.searchParams.has("tipoff") && !url.searchParams.has("slug"))
      return route.fulfill({ json: [nbaGame, nextDayGame] });

    if (url.origin === new URL(base).origin || url.hostname === "127.0.0.1") return route.continue();
    if (route.request().resourceType() === "image") external.push(url.hostname);
    return route.abort();
  });
  const page = await ctx.newPage();
  const coldReport=observePlay?page.waitForEvent("console",{predicate:m=>m.text().startsWith("VQ_COLD_PODCAST "),timeout:60000}):null;
  if (path === "/") await page.clock.setFixedTime(new Date(boardClock));
  const res = await page.goto(new URL(path, base).href, { waitUntil: "domcontentloaded", timeout: 180000 });
  assert.equal(res?.status(), 200, `${path} @${width}`);
  const coldEvidence=coldReport?JSON.parse((await coldReport).text().slice("VQ_COLD_PODCAST ".length)):null;
  await page.locator('[data-podcast-first] .hp-game').first().waitFor({ timeout: 60000 });
  if (path === "/") {
    const search = page.getByRole("searchbox", { name: "Find a team" });
    await search.fill("Sample Northwestern");
    // Both synthetic games share names; only tonight's may show. Mike, Dec 29: a row opens its
    // sport's desk, not the game page.
    const sample = page.locator(".hp-game", { hasText: "Sample Northwestern" });
    await sample.first().waitFor({ timeout: 60000 });
    assert.equal(await sample.count(), 1,
      `Home @${width}: next Eastern day's synthetic game never enters Tonight's Board`);
    assert.equal(await sample.getAttribute("href"), "/nba", `Home @${width}: a board game opens the NBA desk`);
    assert.equal(await page.locator('[data-podcast-first] .hp-game[href*="/games/"]').count(), 0,
      `Home @${width}: no board row links to a game page`);
    await search.fill("");
    await page.locator('[data-podcast-first] .hp-game').first().waitFor({ timeout: 60000 });
  }

  // Mike, Dec 28: Home is only the clip and Tonight's Board. Lines, streaks, The Dealer and goal
  // prices live on the sport desks; Let's Sweat left the header.
  const extra = await page.locator(".hr-lines, .hr-streaks, .hr-dealer, .hp-more, .h3-section:not(.hr-board *), .hl-section").evaluateAll((els) => els.map((e) => e.className));
  assert.deepEqual(extra, [], `${path} @${width}: Home is clip + board only`);
  assert.equal(await page.getByText(/Let.s Sweat/).count(), 0, `${path} @${width}: no Let's Sweat`);
  return { ctx, page, external, coldEvidence };
}

async function common(page, width, who) {
  const home = page.locator(".home3.hp");
  assert.equal(await home.count(), 1, `${who}: podcast-first Home renders`);
  for (const gone of [".h3-hello", ".h3-sports", ".hh-card", ".h3-headliner"])
    assert.equal(await home.locator(gone).count(), 0, `${who}: ${gone} is not on Home`);
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  const labels = (await nav.getByRole("link").allInnerTexts()).map((t) => t.trim());
  assert.ok(!labels.some((t) => /^lays$/i.test(t)), `${who}: no Lays tab (${labels})`);
  for (const want of ["Home", "The Zone", "Account"])
    assert.ok(labels.some((t) => t.includes(want)), `${who}: ${want} tab`);
  assert.equal(await nav.locator('a[aria-current="page"]').innerText().then((t) => t.trim()), "Home");
  const widths = await nav.locator(":scope > a").evaluateAll((as) => as.map((a) => Math.round(a.getBoundingClientRect().width)));
  if (width < 1100) {
    // Equal columns for the visible tabs.
    assert.ok(Math.max(...widths) - Math.min(...widths) <= 2, `${who}: equal tab columns ${widths}`);
  } else {
    // Desktop (Mike's mockup, Dec 29): text links in the 80px header, video left, board right.
    const lay = await page.evaluate(() => {
      const r = (s) => document.querySelector(s)?.getBoundingClientRect();
      const bar = r(".topbar"), hero = r(".hp-hero"), board = r(".hr-board");
      return { bar: bar && Math.round(bar.height), hero: hero && [hero.left, hero.right, hero.top], board: board && [board.left, board.top] };
    });
    assert.equal(lay.bar, 80, `${who}: 80px desktop header`);
    assert.ok(widths.every((w) => w > 0), `${who}: text tabs visible ${widths}`);
    if (lay.hero) assert.ok(lay.board[0] > lay.hero[1] && Math.abs(lay.board[1] - lay.hero[2]) < 2, `${who}: board beside the clip ${JSON.stringify(lay)}`);
  }
  assert.ok(
    (await page.evaluate(() => document.documentElement.scrollWidth)) <= width,
    `${who}: no horizontal page overflow`,
  );
  // Original badges only: no team or league artwork on the board.
  assert.equal(await page.locator("[data-podcast-first] .hp-game img").count(), 0, `${who}: no team images`);
  // Every row keeps its right column inside the row, whatever the names.
  const fit = await page.locator("[data-podcast-first] .hp-game").evaluateAll((rows) =>
    rows.map((r) => {
      const box = r.getBoundingClientRect();
      const side = r.querySelector(".hp-side").getBoundingClientRect();
      return side.right <= box.right + 0.5 && r.scrollWidth <= r.clientWidth + 1;
    }),
  );
  assert.ok(fit.every(Boolean), `${who}: rows fit (${fit})`);
}

try {
  // No autoplay-policy override and no click: native browser decision on a synthetic fixture
  // (not an assertion of audible sound on real media or a physical device).
  const nativeBrowser=await chromium.launch({
    executablePath:process.env.CHROMIUM_PATH||process.env.PLAYWRIGHT_EXECUTABLE,
    headless:true,args:["--no-sandbox","--disable-dev-shm-usage"],
  });
  try {
    const {ctx,coldEvidence:actual}=await open(390,"/design-preview/home?fixture=audio-playlist",
      {motion:"no-preference",audioPref:null,browserInstance:nativeBrowser,observePlay:true});
    console.log("native first-play evidence:",JSON.stringify(actual));
    assert.equal(actual.attempts[0].active,false,"first native play began without activation");
    assert.equal(actual.attempts[0].transient,false);
    assert.deepEqual(actual.trustedGestures,[]);
    assert.equal(actual.pref,null);
    const modes=actual.attempts.map(a=>a.muted);
    assert.ok(JSON.stringify(modes)==="[false]"||JSON.stringify(modes)==="[false,true]",JSON.stringify(actual));
    console.log("ok native default autoplay policy, zero user gesture:",JSON.stringify(actual));
    await ctx.close();
  } finally {await nativeBrowser.close();}
  for (const width of [390, 430, 1440]) {
    // 1. The real entry point, signed out, with no clip bound.
    {
      const { ctx, page, external } = await open(width, "/");
      const who = `/ @${width}`;
      await common(page, width, who);
      assert.equal(await page.locator(".hp-hero").count(), 0, `${who}: no hero without an approved clip`);
      const first = await page.locator(".home3.hp > *").first().getAttribute("class");
      assert.match(first || "", /hr-board/, `${who}: Tonight's Board leads when there is no clip`);
      assert.equal(await page.getByRole("link", { name: /Records/ }).count(), 0, `${who}: no Records for a guest`);
      const boardSearch=page.getByRole("searchbox",{name:"Find a team"});
      await boardSearch.fill("Oilers");
      const live=page.locator(".hp-game",{hasText:"Oilers"}); await live.waitFor();
      assert.match(await live.innerText(),/Oilers 2 – 2 Capitals/);
      assert.match(await live.innerText(),/Last reported/i);
      // In progress: the LIVE pill on the right (Mike, Dec 29), never a price. A schedule-only
      // score carries no period, so the pill reads just LIVE rather than a guessed half.
      assert.equal(await live.locator(".hp-side").innerText(),"LIVE");
      assert.equal(await live.locator(".hp-side .hp-live-pill").count(),1);
      assert.equal(await live.locator(".hp-price").count(),0);
      await boardSearch.fill("Lightning");
      const upcoming=page.locator(".hp-game",{hasText:"Lightning"});await upcoming.waitFor();
      assert.equal(await upcoming.locator(".hp-price").count(),0,"guest rejects even leaked protected fixture");
      assert.doesNotMatch(await upcoming.innerText(),/FD · Last seen|Price unverified/i);
      await boardSearch.fill("");
      assert.deepEqual(external, [], `${who}: no third-party images requested`);
      console.log(`ok ${who}: board leads, no greeting/pills/carousel, no Lays tab`);
      await ctx.close();
    }
    // Roles: a member sees no Records; the owner sees Records with its Owner tag, still equal tabs.
    for (const role of width === 430 ? ["member"] : ["member", "owner"]) {
      const { ctx, page } = await open(width, "/", { role });
      const who = `/ ${role} @${width}`;
      await common(page, width, who);
      const nav = page.getByRole("navigation", { name: "Main navigation" });
      if (role === "owner") {
        const records = nav.getByRole("link", { name: "Records, owner only" });
        await records.waitFor({ timeout: 20000 });
        assert.equal(await records.getAttribute("data-owner"), "true");
        assert.equal(await nav.locator(":scope > a").count(), 4, `${who}: Home, The Zone, Records, Account`);
        await common(page, width, who);
      } else {
        await page.waitForTimeout(1500);
        assert.equal(await nav.getByRole("link", { name: /Records/ }).count(), 0, `${who}: no Records`);
      }
      const boardSearch=page.getByRole("searchbox",{name:"Find a team"});
      await boardSearch.fill("Lightning");
      const upcoming=page.locator(".hp-game",{hasText:"Lightning"});
      await upcoming.locator(".hp-price").waitFor({timeout:20000});
      assert.match(await upcoming.locator(".hp-price").innerText(),/\+105/);
      const priceGeometry=async(row, who)=>{
        const g=await row.evaluate(e=>{
          const box=e.getBoundingClientRect(),main=e.querySelector(".hp-game-main").getBoundingClientRect(),price=e.querySelector(".hp-side").getBoundingClientRect();
          const text=e.querySelector(".hp-price");
          return {left:box.left,right:box.right,mainLeft:main.left,mainRight:main.right,mainWidth:main.width,priceLeft:price.left,priceRight:price.right,priceScroll:text.scrollWidth,priceWidth:text.clientWidth,docScroll:document.documentElement.scrollWidth,viewport:innerWidth};
        });
        assert.ok(g.mainWidth>=90&&g.mainRight<=g.priceLeft+1&&g.priceRight<=g.right+1,`${who}: price/matchup geometry ${JSON.stringify(g)}`);
        assert.ok(g.priceScroll<=g.priceWidth+1&&g.docScroll<=g.viewport+1,`${who}: price label does not overflow`);
      };
      assert.match(await upcoming.locator(".hp-price").innerText(),/FD · Last seen .+ ET/);
      assert.match(await upcoming.locator(".hp-price").innerText(),/% implied/i);
      await priceGeometry(upcoming,who);
      await boardSearch.fill("Ducks");
      const prior=page.locator(".hp-game",{hasText:"Ducks"});
      await prior.locator(".hp-price").waitFor({timeout:20000});
      assert.match(await prior.locator(".hp-price").innerText(),/FD · Last seen \d+\/\d+ .+ ET/,`${who}: prior ET date appears on retained observation`);
      await priceGeometry(prior,who);

      await boardSearch.fill("Canucks");
      const wrongQuote=page.locator(".hp-game",{hasText:"Canucks"});await wrongQuote.waitFor();
      assert.equal(await wrongQuote.locator(".hp-price").count(),0,"same game ID but reversed quote team is not current price");
      assert.match(await wrongQuote.innerText(),/Price unverified/i);
      await boardSearch.fill("Rangers");
      const final=page.locator(".hp-game",{hasText:"Rangers"});await final.waitFor();
      assert.match(await final.innerText(),/Rangers 3 – 1 Bruins/);
      assert.equal(await final.locator(".hp-price").count(),0);
      assert.doesNotMatch(await final.innerText(),/FD · Last seen|Price unverified/i);
      await boardSearch.fill("Maple Leafs");
      const tbd=page.locator(".hp-game",{hasText:"Maple Leafs"});await tbd.waitFor();
      assert.equal(await tbd.locator(".hp-price").count(),0);
      assert.match(await tbd.innerText(),/Time not confirmed/i);
      assert.doesNotMatch(await tbd.innerText(),/FD · Last seen|Price unverified/i);
      await boardSearch.fill("Lightning");
      // Mike, Dec 29: a price never expires before tip-off; it changes when the line moves.
      await page.clock.setFixedTime(new Date(boardClock+120000));
      await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
      await page.waitForTimeout(1500);
      assert.match(await upcoming.locator(".hp-price").innerText(),/\+105/,`${who}: the last price stays after its quote window`);
      // At tip-off (start is 30 minutes after the board clock) the pregame price leaves.
      await page.clock.setFixedTime(new Date(boardClock+31*60000));
      await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
      await upcoming.locator(".hp-price").waitFor({state:"hidden",timeout:20000});
      assert.doesNotMatch(await upcoming.innerText(),/FD · Last seen/);
      await boardSearch.fill("");
      console.log(`ok ${who}: role-correct tabs, no Lays and exact current market/score guards`);
      await ctx.close();
    }
    // 2. Fixtures: the clip and its edge cases.
    {
      const { ctx, page } = await open(width, "/design-preview/home", { motion: "no-preference" });
      const who = `fixture @${width}`;
      await common(page, width, who);
      assert.equal(await page.locator(".hp-hero").count(), 0, `${who}: no clip by default`);
      await page.getByRole("button", { name: "synthetic clip" }).click();
      const hero = page.locator(".hp-hero");
      await hero.waitFor();
      const boardTop = () => page.locator(".hp-board-head").evaluate((e) => Math.round(e.getBoundingClientRect().top + scrollY));
      const top0 = await boardTop();
      const video = hero.locator("video");
      // Muted inline autoplay with captions showing; nothing audible.
      await page.waitForFunction(() => { const v = document.querySelector(".hp-hero video"); return v && !v.paused && v.currentTime > 0.3; }, null, { timeout: 15000 });
      assert.equal(await video.evaluate((v) => v.muted && v.playsInline && !v.loop), true, `${who}: muted inline, no loop`);
      await hero.locator(".hp-cue").waitFor({ timeout: 10000 });
      assert.match(await hero.locator(".hp-cue").innerText(), /Synthetic caption/, `${who}: captions showing`);
      const [cueBox, barBox] = await Promise.all([hero.locator(".hp-cue").boundingBox(), hero.locator(".hp-scrub").boundingBox()]);
      assert.ok(cueBox.y + cueBox.height <= barBox.y, `${who}: captions clear the controls`);
      const frame = await hero.locator(".hp-frame").boundingBox();
      assert.ok(Math.abs(frame.width / frame.height - 16 / 9) < 0.02, `${who}: 16:9 frame (${frame.width}x${frame.height})`);
      assert.equal(await hero.locator(".hp-tag").count(),0,`${who}: no duplicate brand overlay`);
      assert.match(await hero.locator(".hp-meta").innerText(), /Synthetic Show/i);
      assert.doesNotMatch(await hero.locator(".hp-meta").innerText(), /\d+:\d\d clip/);
      const strip=await hero.locator(".hp-controls").boundingBox();
      assert.ok(strip.y >= frame.y + frame.height - 1 && strip.height >= 44 && strip.height <= 56,`${who}: reserved compact strip below frame`);
      assert.equal(await hero.locator(".hp-frame button, .hp-frame input, .hp-frame .hp-time").count(),0,`${who}: no controls overlay the media`);
      for(const control of await hero.locator(".hp-controls button, .hp-controls input").all()) {
        const box=await control.boundingBox(); assert.ok(box.width>=44 && box.height>=44 && box.x>=strip.x-1 && box.x+box.width<=strip.x+strip.width+1,`${who}: accessible control inside strip`);
      }
      assert.equal(await hero.locator(".hp-time").count(),1,`${who}: one time display`);
      assert.match(await hero.locator(".hp-time").innerText(), /\/ 0:08$/);
      assert.equal(await hero.getByRole("link", { name: /Watch Full Episode/ }).getAttribute("href"), "#synthetic-episode");
      // Pause sticks: no restart behind the member's back.
      await hero.getByRole("button", { name: "Pause clip" }).click();
      const at = await video.evaluate((v) => v.currentTime);
      await page.waitForTimeout(1500);
      assert.equal(await video.evaluate((v) => v.paused), true, `${who}: stays paused`);
      // Unmute only on request; play resumes where it stopped.
      await hero.getByRole("button", { name: "Unmute clip" }).click();
      assert.equal(await video.evaluate((v) => v.muted), false, `${who}: unmuted on request`);
      await hero.getByRole("button", { name: "Play clip" }).first().click();
      await page.waitForFunction((t) => { const v = document.querySelector(".hp-hero video"); return !v.paused && v.currentTime >= t; }, at, { timeout: 10000 });
      await hero.getByRole("button", { name: "Mute clip" }).click();
      assert.equal(await video.evaluate((v) => v.muted), true);
      assert.equal(await video.locator("track[kind=captions]").count(), 1, `${who}: captions track`);
      await hero.getByRole("button", { name: "Pause clip" }).click();
      const seek=hero.getByRole("slider", {name:"Clip position"});
      await seek.focus(); await seek.press("Home");
      await page.waitForFunction(()=>document.querySelector(".hp-hero video")?.currentTime < .15);
      assert.equal(await video.evaluate(v=>v.paused),true,`${who}: seeking while paused stays paused`);

      assert.equal(await boardTop(), top0, `${who}: board does not shift once media loads`);
      // The hero sits directly above the board, inside the column.
      // Dec 30: the Quantum Desks row opens the board column, above Tonight's Board's heading.
      const [h, b] = await Promise.all([hero.boundingBox(), page.locator(".hr-board").boundingBox()]);
      // Desktop (Mike's mockup, Dec 29): the board panel sits beside the hero instead.
      if (width >= 1100) assert.ok(b.x > h.x + h.width && b.y >= h.y && b.y - h.y <= 40, `${who}: board beside the hero`);
      else assert.ok(h.y + h.height <= b.y && b.y - (h.y + h.height) <= 40, `${who}: board follows the hero`);
      if (width < 1100) assert.ok(h.width <= 431, `${who}: one mobile column (${h.width})`);
      else assert.ok(h.width >= 640, `${who}: large desktop player (${h.width})`);
      // Long names truncate; a member without a current price is told so.
      const long = page.locator(".hp-game", { hasText: "Western Illinois" });
      assert.equal(await long.locator(".hp-matchup").evaluate((e) => getComputedStyle(e).textOverflow), "ellipsis");
      assert.match(await long.locator(".hp-side").innerText(), /Price unverified/i);
      // The last row scrolls clear of the fixed bottom nav (phones).
      if (width < 1100) {
        await page.getByRole("button", { name: /(Show|View) all \d+ games/i }).click();
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await page.waitForTimeout(300);
        const last = await page.locator(".hp-game").last();
        await last.scrollIntoViewIfNeeded();
        const navTop = await page.getByRole("navigation", { name: "Main navigation" }).evaluate((n) => n.getBoundingClientRect().top);
        const rowBottom = await last.evaluate((r) => r.getBoundingClientRect().bottom);
        assert.ok(rowBottom <= navTop, `${who}: last row ${rowBottom} clears nav ${navTop}`);
      }
      console.log(`ok ${who}: muted autoplay, captions, 16:9, attribution, pause sticks, unmute, stable board, long names, no-price, nav clearance`);
      await ctx.close();
    }
    // Co-brand production-style metadata, using only synthetic video bytes.
    {
      const {ctx,page}=await open(width,"/design-preview/home");
      await page.getByRole("button",{name:"co-brand fixture"}).click();
      const hero=page.locator(".hp-hero");
      await hero.getByRole("heading",{name:"Hazie Thoughts × High Codes · NBA"}).waitFor();
      await page.waitForFunction(()=>document.querySelector(".hp-hero video")?.readyState>=1);
      const title=await hero.locator("h2").evaluate(e=>({width:e.clientWidth,scroll:e.scrollWidth,text:e.textContent}));
      assert.ok(title.scroll<=title.width && title.text.includes("High Codes"));
      assert.equal(await hero.locator(".hp-cue, .hp-tag, .hp-meta small").count(),0);
      assert.equal(await hero.getByRole("button",{name:/Next clip/}).count(),0,`${width}: one available clip has no Next`);
      assert.equal(await hero.getByRole("link",{name:/More from Hazie Thoughts/}).getAttribute("href"),"https://www.youtube.com/@HazieThoughts");
      await ctx.close();
    }
    // Two approved synthetic sources: one mounted video, manual switch, exact source and clock, stable board.
    {
      const {ctx,page}=await open(width,"/design-preview/home",{motion:"no-preference"});
      await page.getByRole("button",{name:"playlist fixture"}).click();
      const hero=page.locator(".hp-hero");
      await page.waitForFunction(()=>{const v=document.querySelector(".hp-hero video");return v && !v.paused && v.currentTime>.2});
      const top=await page.locator(".hp-board-head").evaluate(e=>Math.round(e.getBoundingClientRect().top+scrollY));
      assert.equal(await hero.locator("video").count(),1);
      assert.equal(await hero.locator("video").evaluate(v=>v.currentSrc.endsWith("podcast-synthetic.webm")),true);
      await hero.getByRole("button",{name:"Unmute clip"}).click();
      await hero.locator("video").evaluate(v=>{v.currentTime=v.duration-.15});
      await page.waitForFunction(()=>document.querySelector(".hp-hero video")?.ended);
      assert.equal(await hero.locator("video").evaluate(v=>v.currentSrc.endsWith("podcast-synthetic.webm")),true,`${width}: ended clip never auto-cycles`);
      const next=hero.getByRole("button",{name:"Next clip, 1 of 2"});
      await next.focus(); await next.press("Enter");
      await hero.getByRole("heading",{name:"Hazie Thoughts × High Codes · NFL"}).waitFor();
      await page.waitForFunction(()=>{const v=document.querySelector(".hp-hero video");return v && !v.paused && v.currentSrc.endsWith("podcast-playlist-second.webm") && v.currentTime>.1});
      assert.equal(await hero.locator("video").count(),1);
      assert.equal(await hero.locator("video").evaluate(v=>!v.muted && v.playsInline && v.duration<4.1),true,`${width}: explicit sound preference follows Next`);
      assert.match(await hero.locator(".hp-time").innerText(),/\/ 0:04$/);
      const prev=hero.getByRole("button",{name:"Previous clip, 2 of 2"});
      assert.equal(await prev.evaluate(e=>e===document.activeElement),true,`${width}: keyboard focus restored`);
      assert.equal(await page.locator(".hp-board-head").evaluate(e=>Math.round(e.getBoundingClientRect().top+scrollY)),top);
      await hero.getByRole("button",{name:"Mute clip"}).click();
      await hero.getByRole("button",{name:"Pause clip"}).click();
      await prev.click();
      await page.waitForFunction(()=>{const v=document.querySelector(".hp-hero video");return v && v.readyState>=1 && v.currentSrc.endsWith("podcast-synthetic.webm")});
      assert.equal(await hero.locator("video").evaluate(v=>v.paused && v.muted && v.currentTime<.15),true,`${width}: explicit pause carries across clip switch`);
      assert.match(await hero.locator(".hp-time").innerText(),/0:00 \/ 0:08$/);
      assert.equal(await page.locator(".hp-board-head").evaluate(e=>Math.round(e.getBoundingClientRect().top+scrollY)),top);
      await ctx.close();
    }
    // Default audible autoplay when policy allows; explicit mute persists across reload and switches.
    {
      const {ctx,page,coldEvidence}=await open(width,"/design-preview/home?fixture=audio-playlist",{motion:"no-preference",audioPref:null,delaySecond:1200,observePlay:true});
      const hero=page.locator(".hp-hero");
      await page.waitForFunction(()=>{const v=document.querySelector(".hp-hero video");return v&&!v.paused&&!v.muted&&v.currentTime>.1});
      assert.equal(await hero.getByText("Playing with sound",{exact:true}).count(),1);
      assert.equal(coldEvidence.attempts[0].active,false,"fresh fixture starts without a user gesture");
      assert.deepEqual(coldEvidence.trustedGestures,[]);
      assert.deepEqual(coldEvidence.attempts.map(a=>a.muted),[false]);
      assert.equal(coldEvidence.pref,null);
      const geometry=()=>page.locator(".hp-board-head").evaluate(e=>Math.round(e.getBoundingClientRect().top+scrollY));
      const top=await geometry(),frame=await hero.locator(".hp-frame").boundingBox();
      await hero.getByRole("button",{name:"Mute clip"}).click();
      assert.equal(await page.evaluate(()=>localStorage.getItem("vq-home-podcast-audio-v1")),"muted");
      await hero.getByRole("button",{name:"Next clip, 1 of 2"}).click();
      await hero.getByText("Loading clip…",{exact:true}).waitFor();
      assert.equal(await geometry(),top,`${width}: Board stays fixed during delayed metadata`);
      const loadingFrame=await hero.locator(".hp-frame").boundingBox();
      assert.equal(Math.round(loadingFrame.height),Math.round(frame.height));
      await page.waitForFunction(()=>{const v=document.querySelector(".hp-hero video");return v&&!v.paused&&v.muted&&v.currentSrc.endsWith("podcast-playlist-second.webm")});
      assert.equal(await geometry(),top,`${width}: Board stays fixed after metadata`);
      await page.reload({waitUntil:"domcontentloaded"});
      await page.waitForFunction(()=>{const v=document.querySelector(".hp-hero video");return v&&!v.paused&&v.muted});
      await page.evaluate(()=>{Object.defineProperty(document,"visibilityState",{configurable:true,value:"hidden"});document.dispatchEvent(new Event("visibilitychange"))});
      await page.waitForFunction(()=>document.querySelector(".hp-hero video")?.paused);
      await page.evaluate(()=>{Object.defineProperty(document,"visibilityState",{configurable:true,value:"visible"});document.dispatchEvent(new Event("visibilitychange"))});
      await page.getByRole("button",{name:"Next clip, 1 of 2"}).click();
      await page.waitForFunction(()=>{const v=document.querySelector(".hp-hero video");return v&&v.readyState>=1&&v.currentSrc.endsWith("podcast-playlist-second.webm")});
      assert.equal(await hero.locator("video").evaluate(v=>v.paused&&v.muted),true,`${width}: hidden-page pause stays paused after visibility and Next`);
      await ctx.close();
    }
    // Browser policy denial tries sound once then muted, without persisting a mute choice.
    {
      const {ctx,page}=await open(width,"/design-preview/home?fixture=audio-playlist",{motion:"no-preference",audioPref:null,denySound:true});
      const hero=page.locator(".hp-hero");
      await hero.getByText("Tap speaker for sound",{exact:true}).waitFor();
      assert.deepEqual(await page.evaluate(()=>window.__podcastPlayModes),[false,true]);
      assert.equal(await hero.locator("video").evaluate(v=>!v.paused&&v.muted),true);
      assert.equal(await page.evaluate(()=>localStorage.getItem("vq-home-podcast-audio-v1")),null);
      const top=await page.locator(".hp-board-head").evaluate(e=>Math.round(e.getBoundingClientRect().top+scrollY));
      await hero.getByRole("button",{name:"Unmute clip"}).click();
      assert.equal(await hero.locator("video").evaluate(v=>!v.muted),true);
      assert.equal(await page.evaluate(()=>localStorage.getItem("vq-home-podcast-audio-v1")),"sound");
      assert.equal(await page.locator(".hp-board-head").evaluate(e=>Math.round(e.getBoundingClientRect().top+scrollY)),top);
      await ctx.close();
    }
    // Data saver blocks automatic playback even with default sound; explicit play remains available.
    {
      const {ctx,page}=await open(width,"/design-preview/home",{motion:"no-preference",audioPref:null,saveData:true});
      await page.getByRole("button",{name:"playlist fixture"}).click();
      const hero=page.locator(".hp-hero");
      await page.waitForFunction(()=>document.querySelector(".hp-hero video")?.readyState>=1);
      assert.equal(await hero.locator("video").evaluate(v=>v.paused),true);
      await hero.getByRole("button",{name:"Play clip",exact:true}).click();
      await page.waitForFunction(()=>{const v=document.querySelector(".hp-hero video");return v&&!v.paused&&!v.muted});
      await ctx.close();
    }
    // User switch under reduced motion does not force playback.
    {
      const {ctx,page}=await open(width,"/design-preview/home");
      await page.getByRole("button",{name:"playlist fixture"}).click();
      const hero=page.locator(".hp-hero");
      await hero.getByRole("button",{name:"Next clip, 1 of 2"}).click();
      await page.waitForFunction(()=>{const v=document.querySelector(".hp-hero video");return v && v.readyState>=1 && v.currentSrc.endsWith("podcast-playlist-second.webm")});
      assert.equal(await hero.locator("video").evaluate(v=>v.paused && v.muted),true,`${width}: reduced motion carries to next clip`);
      await ctx.close();
    }
    // Reduced motion: no autoplay; the member starts it.
    {
      const { ctx, page } = await open(width, "/design-preview/home");
      await page.getByRole("button", { name: "synthetic clip" }).click();
      const play = page.getByRole("button", { name: "Play clip, muted" });
      await play.waitFor();
      await page.waitForTimeout(800);
      assert.equal(await page.locator(".hp-hero video").evaluate((v) => v.paused && v.muted), true, `reduced motion @${width}: no autoplay`);
      await play.click();
      await page.getByRole("button", { name: "Pause clip" }).waitFor({ timeout: 10000 });
      console.log(`ok reduced-motion @${width}: waits for a tap`);
      await ctx.close();
    }
    // Denied playback keeps the page usable and says why.
    {
      const { ctx, page } = await open(width, "/design-preview/home", { denyPlay: true, motion: "no-preference" });
      await page.getByRole("button", { name: "synthetic clip" }).click();
      await page.getByRole("button", { name: "Play clip, muted" }).click();
      await page.getByText(/blocked playback/).waitFor({ timeout: 10000 });
      console.log(`ok denied @${width}: blocked playback explained`);
      await ctx.close();
    }
    // Pausing while a browser play promise is pending must win when the promise settles.
    {
      const { ctx, page } = await open(width, "/design-preview/home", { holdPlay:true, motion:"no-preference" });
      await page.getByRole("button", { name:"synthetic clip" }).click();
      await page.waitForFunction(()=>typeof window.__resumePodcastPlay === "function");
      await page.getByRole("button", { name:"Pause clip" }).click();
      await page.evaluate(()=>window.__resumePodcastPlay());
      await page.waitForTimeout(500);
      assert.equal(await page.locator(".hp-hero video").evaluate(v=>v.paused),true,`pending pause @${width}: remains paused`);
      assert.equal(await page.getByText(/blocked playback/).count(),0);
      await ctx.close();
    }
    // An approved clip whose media cannot load keeps its card (no jump) and says so.
    {
      const { ctx, page } = await open(width, "/design-preview/home", { media: "fail" });
      await page.getByRole("button", { name: "synthetic clip" }).click();
      await page.locator(".hp-hero[data-failed]").waitFor({ timeout: 15000 });
      const hero = page.locator(".hp-hero");
      assert.match(await hero.innerText(), /can.t play right now[\s\S]*Watch Full Episode/);
      const frame = await hero.locator(".hp-frame").boundingBox();
      assert.ok(Math.abs(frame.width / frame.height - 16 / 9) < 0.02, `failed-media @${width}: card keeps 16:9`);
      assert.equal(await page.locator(".hp-board-head").count(), 1);
      // A different clip must mount a fresh video and metadata listener after failure.
      await page.getByRole("button", { name: "replacement fixture" }).click();
      await page.waitForFunction(() => document.querySelector(".hp-hero video")?.readyState >= 1);
      await page.getByRole("button", { name: "Play clip, muted" }).click();
      await page.waitForFunction(() => { const v=document.querySelector(".hp-hero video"); return v && !v.paused && v.currentTime > .1; });
      assert.equal(await hero.locator("video").evaluate(v=>v.currentSrc.endsWith("podcast-replacement.webm")),true);
      console.log(`ok failed-media @${width}: card kept, board stays, replacement plays`);
      await ctx.close();
    }
  }
} finally {
  await browser.close();
}
