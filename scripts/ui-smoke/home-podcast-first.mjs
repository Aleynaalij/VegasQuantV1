// Podcast-first Home (Mike/Elo design contract, Dec 28), on the burgundy presentation.
// Needs a dev server with VQ_BURGUNDY_PREVIEW=1 and VQ_DESIGN_FIXTURES=1, and the synthetic stub.
//  1. The real entry point (/): no greeting, no sport/Fear pill row and no headline carousel above
//     Tonight's Board; with no approved clip there is no hero and the board leads; no Lays tab.
//  2. /design-preview/home: the synthetic 16:9 clip starts muted and inline with captions showing,
//     credits its show, pauses for good when paused, unmutes only on request, keeps the board
//     still; reduced motion means no autoplay; denied playback is explained; media that fails to
//     load keeps its card with an honest note; long names truncate; members without a price read
//     "No price yet"; the last row clears the fixed bottom nav; nothing overflows the page.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";
const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const webm = fixture("podcast-synthetic.webm");
const vtt = fixture("podcast-synthetic.vtt");

// One synthetic upcoming NBA game with long names, so the real Home has a board row to check.
// Home reads tonight's NBA list in the browser, so the list request is answered here.
const iso = (h) => new Date(Date.now() + h * 3600000).toISOString();
const nbaGame = {
  id: "00000000-0000-4000-8000-000401995001", slug: "home-podcast-first-fixture",
  away_team: "Sample Northwestern Longname Wildcats", home_team: "Sample Southern Extended Name Hawks",
  away_abbreviation: "SNW", tipoff: iso(2), tipoff_tbd: false, status: "STATUS_SCHEDULED",
};

// Synthetic existing sports_home contract: one started game absent from live scoreboard,
 // one current two-sided FanDuel pair. Never call an actual provider in this smoke.
const nhlLive = {id:"00000000-0000-4000-8000-000401893015",provider_id:"401893015",slug:"edm-wsh-401893015",sport:"nhl",start_time:iso(-0.1),status:"STATUS_IN_PROGRESS",away:{name:"Edmonton Oilers",short_name:"Oilers",abbreviation:"EDM",provider_id:"6"},home:{name:"Washington Capitals",short_name:"Capitals",abbreviation:"WSH",provider_id:"23"},away_score:2,home_score:2,source:{retrieved_at:iso(-0.01)}};
const nhlFuture={...nhlLive,id:"00000000-0000-4000-8000-000401893016",provider_id:"401893016",slug:"tb-car-401893016",start_time:iso(1),status:"STATUS_SCHEDULED",away:{name:"Tampa Bay Lightning",short_name:"Lightning",abbreviation:"TB",provider_id:"20"},home:{name:"Carolina Hurricanes",short_name:"Hurricanes",abbreviation:"CAR",provider_id:"7"},away_score:null,home_score:null};
const nhlPrices=["away","home"].map((side,i)=>({id:"fixture-"+side,game_id:nhlFuture.id,sport:"nhl",market:"h2h",period:"full_game",book:"FanDuel",side,selection:nhlFuture[side].name,odds:i? -120:105,observed_at:iso(-0.01),expires_at:nhlFuture.start_time,line:null,player:null,athlete_id:null,direction:null}));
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

async function open(width, path, { media = "ok", denyPlay = false, holdPlay = false, role = "guest", motion = "reduce" } = {}) {
  const phone = width < 600;
  const ctx = await browser.newContext({
    viewport: { width, height: phone ? 860 : 1000 },
    isMobile: phone,
    hasTouch: phone,
    reducedMotion: motion,
  });
  if (role === "guest") await ctx.addInitScript(() => sessionStorage.setItem("vq-prompt-shown", "fixture"));
  else await ctx.addInitScript(signIn);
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
    if (url.pathname.endsWith("podcast-replacement.webm"))
      return route.fulfill({ body: webm, contentType: "video/webm" });
    if (url.pathname.endsWith("podcast-synthetic.webm"))
      return media === "ok"
        ? route.fulfill({ body: webm, contentType: "video/webm" })
        : route.fulfill({ status: 404, body: "" });
    if (url.pathname.endsWith("podcast-synthetic.vtt"))
      return route.fulfill({ body: vtt, contentType: "text/vtt" });
    if (path === "/" && url.pathname === "/api/live" && url.searchParams.get("sport") === "nhl")
      return route.fulfill({json:{games:[],retrievedAt:iso(0)}});
    if (path === "/" && url.pathname === "/rest/v1/rpc/sports_home" && route.request().postDataJSON()?.p_sport === "nhl")
      return route.fulfill({json:{version:1,sport:"nhl",access:role!=="guest",games:[nhlLive,nhlFuture],markets:role==="guest"?[]:nhlPrices}});
    if (path === "/" && url.pathname === "/rest/v1/rpc/membership_status")
      return route.fulfill({json:{allowed:role!=="guest"}});
    if (url.pathname === "/rest/v1/rpc/is_admin") return route.fulfill({ json: role === "owner" });
    if (url.pathname === "/rest/v1/nba_games" && url.searchParams.has("tipoff") && !url.searchParams.has("slug"))
      return route.fulfill({ json: [nbaGame] });
    if (url.origin === new URL(base).origin || url.hostname === "127.0.0.1") return route.continue();
    if (route.request().resourceType() === "image") external.push(url.hostname);
    return route.abort();
  });
  const page = await ctx.newPage();
  const res = await page.goto(new URL(path, base).href, { waitUntil: "domcontentloaded", timeout: 180000 });
  assert.equal(res?.status(), 200, `${path} @${width}`);
  await page.locator('[data-podcast-first] .hp-game').first().waitFor({ timeout: 60000 });
  // Mike, Dec 28: Home is only the clip and Tonight's Board. Lines, streaks, The Dealer and goal
  // prices live on the sport desks; Let's Sweat left the header.
  const extra = await page.locator(".hr-lines, .hr-streaks, .hr-dealer, .hp-more, .h3-section:not(.hr-board *), .hl-section").evaluateAll((els) => els.map((e) => e.className));
  assert.deepEqual(extra, [], `${path} @${width}: Home is clip + board only`);
  assert.equal(await page.getByText(/Let.s Sweat/).count(), 0, `${path} @${width}: no Let's Sweat`);
  return { ctx, page, external };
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
  // Equal columns for the visible tabs.
  const widths = await nav.locator(":scope > a").evaluateAll((as) => as.map((a) => Math.round(a.getBoundingClientRect().width)));
  assert.ok(Math.max(...widths) - Math.min(...widths) <= 2, `${who}: equal tab columns ${widths}`);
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
      const live=page.locator(".hp-game", {hasText:"Oilers"});
      await live.waitFor();
      assert.match(await live.innerText(), /Oilers 2 – 2 Capitals/);
      assert.match(await live.innerText(), /Last reported/);
      assert.equal(await live.locator(".hp-side").innerText(), "");
      const upcoming=page.locator(".hp-game", {hasText:"Lightning"});
      await upcoming.waitFor();
      assert.equal(await upcoming.locator(".hp-price").count(),0, "guest never sees protected price");
      assert.deepEqual(external, [], `${who}: no third-party images requested`);
      console.log(`ok ${who}: board leads, no greeting/pills/carousel, no Lays tab`);
      await ctx.close();
    }
    // Roles: a member sees no Records; the owner sees Records with its Owner tag, still equal tabs.
    for (const role of width === 430 ? [] : ["member", "owner"]) {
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
      const upcoming=page.locator(".hp-game", {hasText:"Lightning"});
      await upcoming.locator(".hp-price").waitFor({timeout:20000});
      assert.match(await upcoming.locator(".hp-price").innerText(), /\+105/);
      const live=page.locator(".hp-game", {hasText:"Oilers"});
      assert.equal(await live.locator(".hp-side").innerText(),"");
      console.log(`ok ${who}: role-correct tabs, no Lays`);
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
      assert.match(await hero.locator(".hp-tag").innerText(), /Synthetic Show · Featured by VQ/i);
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
      assert.equal(await boardTop(), top0, `${who}: board does not shift once media loads`);
      // The hero sits directly above the board, inside the column.
      const [h, b] = await Promise.all([hero.boundingBox(), page.locator(".hp-board-head").boundingBox()]);
      assert.ok(h.y + h.height <= b.y && b.y - (h.y + h.height) <= 40, `${who}: board follows the hero`);
      assert.ok(h.width <= 431, `${who}: one mobile column (${h.width})`);
      // Long names truncate; a member without a current price is told so.
      const long = page.locator(".hp-game", { hasText: "Western Illinois" });
      assert.equal(await long.locator(".hp-matchup").evaluate((e) => getComputedStyle(e).textOverflow), "ellipsis");
      assert.match(await long.locator(".hp-side").innerText(), /No price yet/);
      // The last row scrolls clear of the fixed bottom nav (phones).
      if (width < 1100) {
        await page.getByRole("button", { name: /Show all \d+ games/ }).click();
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
