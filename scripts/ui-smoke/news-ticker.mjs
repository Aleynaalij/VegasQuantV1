// Home news ticker (Mike, Dec 29): only the approved home_headlines() feed, a seamless loop that
// pauses on hover/focus/button, still under reduced motion, hidden when the feed is empty or fails.
// Synthetic headlines only.
import assert from "node:assert/strict";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";
const rows = [
  ["nba", "Fixture Falcons trade for a synthetic star guard", "/nba"],
  ["nfl", "Sample City fires its general manager in a test", "/nfl"],
  ["soccer", "Example United win 3-0 in a fixture match", "/soccer"],
  ["nba", "Big matchup: Test Hawks at Mock Owls", "/nba"],
].map(([sport, headline, link], i) => ({
  id: `00000000-0000-4000-8000-00000000000${i}`, kind: i === 3 ? "matchup" : "custom", sport, headline, link,
  dek: null, player: null, athlete_id: null, team_abbr: null, opp_abbr: null, source_url: null,
}));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || process.env.PLAYWRIGHT_EXECUTABLE || undefined });
const open = async (width, { feed = rows, status = 200, motion = "no-preference" } = {}) => {
  const page = await browser.newPage({ viewport: { width, height: width < 600 ? 844 : 900 }, reducedMotion: motion });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/rest/v1/rpc/home_headlines", (r) => r.fulfill({ status, json: status === 200 ? feed : { message: "down" } }));
  await page.goto(base + "/design-preview/home", { waitUntil: "networkidle", timeout: 180000 });
  await page.locator(".hp-game").first().waitFor({ timeout: 60000 });
  return { page, errors };
};
try {
  for (const width of [390, 1440]) {
    const { page, errors } = await open(width);
    const ticker = page.locator(".news-ticker");
    await ticker.waitFor();
    const live = ticker.locator(".nt-set:not([aria-hidden]) .nt-item:not([aria-hidden])");
    assert.equal(await live.count(), 4, `${width}: every approved story once`);
    assert.equal(await live.first().locator("b").innerText(), "NBA", `${width}: sport tag`);
    assert.match(await live.first().innerText(), /Fixture Falcons trade for a synthetic star guard$/);
    assert.equal(await live.nth(2).locator("b").innerText(), "SOCCER");
    assert.equal(await live.first().getAttribute("href"), "/nba", `${width}: in-app link`);
    // The matchup drops its "Big matchup:" lead, as on the headline cards.
    assert.match(await live.nth(3).innerText(), /Test Hawks at Mock Owls$/);
    assert.doesNotMatch(await live.nth(3).innerText(), /Big matchup/);
    // The loop's copy is hidden from screen readers and skipped by Tab.
    // (A wide strip repeats the stories to fill it, so the copy holds 4 per pass.)
    const copies = await ticker.locator('.nt-set[aria-hidden="true"] a[tabindex="-1"]').count();
    assert.ok(copies >= 4 && copies % 4 === 0, `${width}: hidden copy holds whole passes (${copies})`);
    const run = ticker.locator(".nt-run");
    const state = () => run.evaluate((e) => getComputedStyle(e).animationPlayState);
    assert.equal(await run.evaluate((e) => getComputedStyle(e).animationName), "nt-marquee");
    assert.equal(await state(), "running");
    // Mike, Dec 30: no pause button; hover and focus hold it.
    assert.equal(await ticker.locator("button").count(), 0, `${width}: no pause button`);
    await ticker.hover();
    assert.equal(await state(), "paused", `${width}: hover stops it`);
    await page.mouse.move(0, 0);
    assert.equal(await state(), "running");
    await live.first().focus();
    assert.equal(await state(), "paused", `${width}: keyboard focus stops it`);
    const box = await ticker.boundingBox();
    if (width === 390) {
      // Inset like the clip card and the board, never edge to edge (Dec 30: the live page has 8px side padding).
      const card = await page.locator(".hr-board").boundingBox();
      assert.equal(Math.round(box.height), 28, "phone: compact (Mike, Dec 30)");
      assert.ok(box.x >= 8 && Math.round(390 - box.x - box.width) === Math.round(box.x), `phone: inset ${box.x}px each side`);
      if (card) assert.equal(Math.round(box.x), Math.round(card.x), "phone: lines up with Tonight's Board");
    } else {
      assert.deepEqual([Math.round(box.width), Math.round(box.height)], [1368, 32], "desktop: full width, compact");
      const board = await page.locator(".hr-board").boundingBox();
      assert.ok(board.y >= box.y + box.height, "desktop: the ticker spans above Tonight's Board");
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${width}: no overflow`);
    assert.deepEqual(errors, []);
    await page.close();
  }
  {
    const { page } = await open(390, { motion: "reduce" });
    const ticker = page.locator(".news-ticker");
    await ticker.waitFor();
    assert.equal(await ticker.locator(".nt-run").evaluate((e) => getComputedStyle(e).animationName), "none", "reduced motion: still");
    await page.close();
  }
  // A short feed still fills the desktop strip: repeats until one set is at least as wide.
  {
    const { page } = await open(1440, { feed: rows.slice(2, 3) });
    const ticker = page.locator(".news-ticker");
    await ticker.waitFor();
    await page.waitForTimeout(300);
    const [setW, winW] = await ticker.evaluate((t) => [t.querySelector(".nt-set").scrollWidth, t.querySelector(".nt-window").clientWidth]);
    assert.ok(setW >= winW, `short feed: set ${setW}px covers the ${winW}px strip`);
    assert.equal(await ticker.locator(".nt-set:not([aria-hidden]) .nt-item:not([aria-hidden])").count(), 1, "short feed: the story is read once");
    await page.close();
  }
  // A failed refresh after a good load hides the ticker, so withdrawn stories never linger.
  {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.clock.install();
    let down = false;
    await page.route("**/rest/v1/rpc/home_headlines", (r) => r.fulfill(down ? { status: 500, json: { message: "down" } } : { json: rows }));
    await page.goto(base + "/design-preview/home", { waitUntil: "networkidle", timeout: 180000 });
    await page.locator(".news-ticker").waitFor();
    down = true;
    await page.clock.runFor(5 * 60_000 + 1000);
    await page.locator(".news-ticker").waitFor({ state: "detached", timeout: 15000 });
    await page.close();
  }
  for (const [label, opts] of [["empty feed", { feed: [] }], ["failed feed", { status: 500 }]]) {
    const { page, errors } = await open(390, opts);
    await page.waitForTimeout(800);
    assert.equal(await page.locator(".news-ticker").count(), 0, `${label}: no ticker`);
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log("News ticker: approved stories only, tags and in-app links, seamless loop, pause on hover/focus, no pause button, reduced motion, mockup geometry, hidden when empty or down; phone and desktop pass.");
} finally {
  await browser.close();
}
