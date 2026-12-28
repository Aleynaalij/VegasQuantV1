// Podcast-first Home (Mike/Elo design contract, Dec 28), on the burgundy presentation.
// Needs a dev server with VQ_BURGUNDY_PREVIEW=1 and VQ_DESIGN_FIXTURES=1, and the synthetic stub.
//  1. The real entry point (/): no greeting, no sport/Fear pill row and no headline carousel above
//     Tonight's Board; with no approved clip there is no hero and the board leads; no Lays tab.
//  2. /design-preview/home: the synthetic clip autoplays muted inline, plays and
//     pauses, shows its real length, and links the full episode; denied playback is explained;
//     media that fails to load keeps a stable reserved frame; long names truncate; members without a price read
//     "No price yet"; the last row clears the fixed bottom nav; nothing overflows the page.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";
const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const webm = fixture("podcast-synthetic.webm");
const vtt = fixture("podcast-synthetic.vtt");
const portrait=fixture("podcast-portrait-synthetic.webm");

// One synthetic upcoming NBA game with long names, so the real Home has a board row to check.
// Home reads tonight's NBA list in the browser, so the list request is answered here.
const iso = (h) => new Date(Date.now() + h * 3600000).toISOString();
const nbaGame = {
  id: "00000000-0000-4000-8000-000401995001", slug: "home-podcast-first-fixture",
  away_team: "Sample Northwestern Longname Wildcats", home_team: "Sample Southern Extended Name Hawks",
  away_abbreviation: "SNW", tipoff: iso(2), tipoff_tbd: false, status: "STATUS_SCHEDULED",
};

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

async function open(width, path, { media = "ok", denyPlay = false, role = "guest", reducedMotion = "no-preference", saveData = false } = {}) {
  const phone = width < 600;
  const ctx = await browser.newContext({
    viewport: { width, height: phone ? 860 : 1000 },
    isMobile: phone,
    hasTouch: phone,
    reducedMotion,
  });
  if (role === "guest") await ctx.addInitScript(() => sessionStorage.setItem("vq-prompt-shown", "fixture"));
  else await ctx.addInitScript(signIn);
  if (saveData) await ctx.addInitScript(() => Object.defineProperty(navigator, "connection", {value:{saveData:true}, configurable:true}));
  if (denyPlay)
    await ctx.addInitScript(() => {
      HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException("denied", "NotAllowedError"));
    });
  const external = [];
  await ctx.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("podcast-synthetic.webm"))
      return media !== "fail"
        ? route.fulfill({ body: media==="portrait"?portrait:webm, contentType: "video/webm" })
        : route.fulfill({ status: 404, body: "" });
    if (url.pathname.endsWith("podcast-synthetic.vtt"))
      return route.fulfill({ body: vtt, contentType: "text/vtt" });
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
  assert.equal(await page.locator("[data-podcast-first] .hp-game .vq-team-badge").count(), await page.locator("[data-podcast-first] .hp-game").count(), `${who}: exactly one original emblem per Board row`);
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
      console.log(`ok ${who}: role-correct tabs, no Lays`);
      await ctx.close();
    }
    // 2. Fixtures: the clip and its edge cases.
    {
      const { ctx, page, external } = await open(width, "/design-preview/home");
      const who = `fixture @${width}`;
      await common(page, width, who);
      assert.equal(await page.locator(".hp-hero").count(), 0, `${who}: no clip by default`);
      await page.getByRole("button", { name: "synthetic clip" }).click();
      const hero = page.locator(".hp-hero");
      await hero.waitFor();
      const video = hero.locator("video");
      await hero.getByRole("button", { name: "Pause clip" }).waitFor({timeout:10000});
      assert.equal(await video.evaluate(v=>v.muted&&!v.paused&&v.playsInline),true,`${who}: muted inline autoplay`);
      const frameBox=await hero.locator(".hp-frame").boundingBox();
      assert.ok(Math.abs(frameBox.width/frameBox.height-16/9)<.06,`${who}: permanent 16:9 frame`);
      assert.match(await hero.innerText(), /Synthetic Show · Featured by VQ/i);
      assert.match(await hero.locator(".hp-time").innerText(), /0:\d{2} \/ 0:08/);
      assert.equal(await hero.getByRole("link", { name: /Watch Full Episode/ }).getAttribute("href"), "#synthetic-episode");
      assert.equal(await video.locator("track[kind=captions]").count(), 1, `${who}: captions track`);
      await hero.locator(".hp-cue").waitFor({timeout:5000});
      assert.match(await hero.innerText(),/Synthetic creator/);
      await hero.getByRole("button",{name:"Unmute clip"}).click();
      assert.equal(await video.evaluate(v=>v.muted),false);
      await hero.getByRole("button",{name:"Mute clip",exact:true}).click();
      assert.equal(await video.evaluate(v=>v.muted),true);
      await hero.getByRole("button", { name: "Pause clip" }).click();
      await hero.getByRole("button", { name: "Play clip",exact:true }).waitFor({ timeout: 10000 });
      await page.waitForTimeout(350);
      assert.equal(await video.evaluate(v=>v.paused),true,"explicit pause stays paused");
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
      await page.locator(".hp-more").scrollIntoViewIfNeeded();
      await page.waitForTimeout(250);
      assert.deepEqual(external, [], `${who}: redesigned Home uses locally rendered player imagery`);
      console.log(`ok ${who}: clip muted autoplay, explicit pause/unmute, length, full episode, captions, long names, no-price, nav clearance`);
      await ctx.close();
    }
    // A synthetic approved-shaped clip is present on the *initial* page load, without a click.
    {
      const {ctx,page}=await open(width,"/design-preview/home?clip=synthetic");
      const video=page.locator(".hp-hero video");
      assert.equal(await page.locator('.hp-game .vq-team-badge[data-emblem="nhl:BOS"]').count(),1,"canonical NHL code binds to emblem");
      assert.equal(await page.locator('.hp-game .vq-team-badge[data-emblem="ncaab:espn:900005"]').count(),1,"college source team ID binds to emblem");
      await page.getByRole("button",{name:"Pause clip",exact:true}).waitFor({timeout:10000});
      assert.equal(await video.evaluate(v=>v.muted&&!v.paused&&v.playsInline),true);
      const mounted = await video.elementHandle();
      await page.getByRole("button",{name:"no clip",exact:true}).click();
      await video.waitFor({state:"detached"});
      assert.equal(await mounted.evaluate(v=>v.paused),true,"unmount pauses media");
      await page.getByRole("button",{name:"synthetic clip",exact:true}).click();
      await page.getByRole("button",{name:"Pause clip",exact:true}).waitFor();
      const navigating = await video.elementHandle();
      await page.getByRole("navigation",{name:"Main navigation"}).getByRole("link",{name:"Home",exact:true}).click();
      await page.waitForURL(new URL("/",base).href);
      await video.waitFor({state:"detached"});
      assert.equal(await navigating.evaluate(v=>v.paused),true,"navigation away pauses media");
      await ctx.close();
    }
    {
      const {ctx,page}=await open(width,"/design-preview/home?clip=synthetic",{saveData:true});
      await page.getByRole("button",{name:"Play clip",exact:true}).waitFor();
      const video=page.locator(".hp-hero video");
      assert.equal(await video.evaluate(v=>v.paused&&v.muted),true,"data saver prevents autoplay");
      await page.getByRole("button",{name:"Play clip",exact:true}).click();
      await page.getByRole("button",{name:"Pause clip",exact:true}).waitFor();
      await ctx.close();
    }
    // Denied playback keeps the page usable and says why.
    {
      const { ctx, page } = await open(width, "/design-preview/home", { denyPlay: true });
      await page.getByRole("button", { name: "synthetic clip" }).click();
      await page.getByText(/blocked playback/).waitFor({ timeout: 10000 });
      await page.getByRole("button",{name:"Play clip",exact:true}).waitFor();
      console.log(`ok denied @${width}: blocked playback explained`);
      await ctx.close();
    }
    // Failed/portrait media: stable reserved frame and Board remain usable.
    {
      const { ctx, page } = await open(width, "/design-preview/home", { media: "fail" });
      await page.getByRole("button", { name: "synthetic clip" }).click();
      await page.getByText("Clip unavailable",{exact:true}).waitFor();
      assert.equal(await page.locator(".hp-board-head").count(), 1);
      assert.equal(await page.locator(".hp-frame").count(),1);
      console.log(`ok failed-media @${width}: reserved frame, board stays`);
      await ctx.close();
    }
    {
      const {ctx,page}=await open(width,"/design-preview/home",{media:"portrait"});
      await page.getByRole("button",{name:"synthetic clip"}).click();
      await page.getByText("Clip unavailable",{exact:true}).waitFor();
      assert.equal(await page.locator(".hp-hero video").count(),0);
      assert.equal(await page.locator(".hp-board-head").count(),1);
      await ctx.close();
    }
    {
      const {ctx,page}=await open(width,"/design-preview/home",{reducedMotion:"reduce"});
      await page.getByRole("button",{name:"synthetic clip"}).click();
      await page.getByRole("button",{name:"Play clip",exact:true}).waitFor();
      assert.equal(await page.locator(".hp-hero video").evaluate(v=>v.paused&&v.muted),true);
      await ctx.close();
    }
  }
} finally {
  await browser.close();
}



