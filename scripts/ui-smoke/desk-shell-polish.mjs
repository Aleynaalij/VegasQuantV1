// Desk visual pass (Elo/Mike, Dec 28). Runs in the burgundy step (dev server with
// VQ_BURGUNDY_PREVIEW=1, the presentation production serves) against the local stub.
//  - UFC: with a card, the main event comes before News/Calendar, and a flag that fails to load
//    is dropped instead of printing its alt text over the fighter's initials.
//  - College hoops: when the schedule fails, the stat strip reads "—" (no endless shimmer) and the
//    retry notice is the only failure message in the games list.
import assert from "node:assert/strict";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";
const slow = 180000; // a dev server compiles each route on first visit
assert.equal(new URL(base).hostname, "127.0.0.1");
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_EXECUTABLE,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
try {
  for (const width of [390, 1440]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    await ctx.addInitScript(() => sessionStorage.setItem("vq-prompt-shown", "fixture"));
    // Every external request (flags included) fails, as a blocked CDN would.
    await ctx.route("**/*", (route) =>
      new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort(),
    );
    const page = await ctx.newPage();
    page.setDefaultTimeout(20000);

    await page.goto(base + "/ufc", { timeout: slow });
    const main = page.locator(".finish-profile, [aria-label^='Main event']").first();
    await main.waitFor();
    const news = page.locator(".combat-updates");
    await news.waitFor();
    const [mainTop, newsTop] = await Promise.all([
      main.evaluate((e) => e.getBoundingClientRect().top),
      news.evaluate((e) => e.getBoundingClientRect().top),
    ]);
    assert.ok(mainTop < newsTop, `/ufc @${width}: main event (${mainTop}) before news (${newsTop})`);
    // The main event's flags are on screen, so they load (and here fail) right away; lazy flags
    // further down are only requested when scrolled near, and are checked the same way there.
    await page.locator(".ufc-corner").first().scrollIntoViewIfNeeded();
    await page.waitForFunction(() => !document.querySelector(".ufc-corner .ufc-flag"), null, { timeout: 15000 });
    const bout = page.locator(".ufc-segment li").first();
    await bout.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => !document.querySelector(".ufc-segment li .ufc-flag"), null, { timeout: 15000 }).catch(async () => {
      // A row whose fighters carry no flag at all has nothing to drop.
      assert.equal(await bout.locator(".ufc-flag").count(), 0, `/ufc @${width}: first bout's failed flags dropped`);
    });
    console.log(`ok /ufc @${width}: main event leads, failed flags dropped`);

    await page.goto(base + "/ncaab", { timeout: slow });
    await page.getByText(/schedule could not load/).waitFor();
    const stats = page.locator(".desk-hero-stats dd");
    assert.equal(await page.locator(".desk-hero-stats .desk-hero-wait").count(), 0, `/ncaab @${width}: no endless loading`);
    assert.deepEqual(await stats.allInnerTexts(), ["—", "—", "—"]);
    assert.equal(await page.getByText("Games will show here once the schedule loads.").count(), 0);
    console.log(`ok /ncaab @${width}: failed schedule reads — with one retry notice`);
    await ctx.close();
  }
} finally {
  await browser.close();
}

