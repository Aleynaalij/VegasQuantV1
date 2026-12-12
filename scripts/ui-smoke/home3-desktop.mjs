// Local/synthetic Home layout only. Start Next with VQ_DESIGN_FIXTURES=1 before running.
import assert from "node:assert/strict";

const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH || process.env.PLAYWRIGHT_EXECUTABLE,
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
});
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";

try {
  for (const [width, touch, columns] of [
    [390, true, 0],
    [1024, true, 0],
    [1024, false, 2],
    [1280, false, 3],
    [1440, false, 3],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height: 960 },
      hasTouch: touch,
      isMobile: touch,
      reducedMotion: "reduce",
    });

    // Keep external artwork and analytics out of this layout check.
    await page.route("**/*", (route) => {
      const origin = new URL(route.request().url()).origin;
      return origin === new URL(base).origin ? route.continue() : route.abort();
    });
    const response = await page.goto(
      new URL("/design-preview/home", base).href,
      {
        waitUntil: "domcontentloaded",
        timeout: 90000,
      },
    );
    assert.equal(
      response?.status(),
      200,
      "synthetic design route must be enabled",
    );
    const headliner = page.locator(".h3-headliner");
    // The slot shows a loading placeholder until props arrive; wait for the real card.
    await page
      .locator(".h3-headliner:not(.h3-hl-loading)")
      .waitFor({ timeout: 20000 });
    const projection = page.locator('[aria-labelledby="h3-edges-title"]');
    const board = page.locator('[aria-labelledby="h3-board-title"]');
    const search = board.getByRole("searchbox", { name: "Find a team" });

    assert.equal(
      await headliner.count(),
      1,
      "persistent Headliner survives on both layouts",
    );
    assert.equal(await headliner.getAttribute("data-headliner"), "prop");
    assert.ok(
      (await projection.getByRole("link").count()) > 3,
      "fixture has a populated deck",
    );
    assert.ok((await board.locator(".h3-game").count()) > 1);

    const layout = await page.evaluate(() => {
      const section = (s) => document.querySelector(s);
      const deck = section(".h3-rail");
      const hero = section(".h3-headliner").getBoundingClientRect();
      const games = section(
        ".h3-workspace-board > section",
      ).getBoundingClientRect();
      const css = getComputedStyle(deck);
      return {
        workspace: getComputedStyle(section(".h3-workspace")).display,
        deck: css.display,
        columns: css.gridTemplateColumns.split(" ").length,
        deckWidth: deck.clientWidth,
        deckScroll: deck.scrollWidth,
        hero: { right: hero.right, top: hero.top, bottom: hero.bottom },
        games: { left: games.left, top: games.top },
        pageWidth: document.documentElement.clientWidth,
        scrollWidth: ((r) => { r.forEach((e) => (e.style.overflowX = "visible")); const w = document.documentElement.scrollWidth; r.forEach((e) => (e.style.overflowX = "")); return w; })([document.documentElement, document.body]),
      };
    });

    assert.ok(
      layout.scrollWidth <= layout.pageWidth + 1,
      `no page overflow at ${width}`,
    );
    if (touch) {
      assert.equal(layout.workspace, "contents");
      assert.equal(layout.deck, "flex");
      assert.ok(
        layout.games.top > layout.hero.bottom,
        "mobile reading order stays stacked",
      );
      if (width === 390)
        assert.ok(layout.deckScroll > layout.deckWidth, "phone retains swipe");
    } else {
      assert.equal(layout.workspace, "grid");
      assert.equal(layout.deck, "grid");
      assert.equal(layout.columns, columns);
      assert.ok(
        layout.deckScroll <= layout.deckWidth + 1,
        "desktop props use real grid, not swipe",
      );
      assert.ok(
        layout.games.left > layout.hero.right,
        "game board sits right of Headliner",
      );
      assert.ok(
        layout.games.top < layout.hero.bottom,
        "game board is visible beside Headliner",
      );
      await search.fill("Celtics");
      await board.getByRole("link", { name: /Celtics/i }).waitFor();
      assert.equal(
        await board.locator(".h3-game").count(),
        1,
        "desktop game search still works",
      );
    }
    console.log(
      `${width}px ${touch ? "touch stack" : `desktop ${columns}-column deck`}: PASS`,
    );
    await page.close();
  }
} finally {
  await browser.close();
}
