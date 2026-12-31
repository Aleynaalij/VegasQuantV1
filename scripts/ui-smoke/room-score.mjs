// One score per game room (production audit, Dec 12): the NHL and college header showed the stored
// sports_games score (refreshed every 15 minutes) while the live panel below showed ESPN's newer one.
// The stored score here is 1-0 and the live feed says 1-1: every score in the room must read 1-1.
// Synthetic fixtures only; runs against the app on :3100 with the stub.
import assert from "node:assert/strict";
import fs from "node:fs";
const pw = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const { chromium } = pw.default || pw;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";
for (const sport of ["nhl", "ncaab"]) {
  for (const width of [390, 1440]) {
    const p = JSON.parse(
      fs.readFileSync(`tests/fixtures/sports/${sport}/page.json`, "utf8"),
    );
    const g = p.games[0];
    Object.assign(g, {
      start_time: new Date(Date.now() - 40 * 60000).toISOString(),
      status: "STATUS_IN_PROGRESS",
      away_score: 1,
      home_score: 0,
    });
    p.games = [g];
    p.markets = [];
    // The results row opens as AWAITING_FINAL when the game starts; it must not cover the live status.
    p.results = [{ game_id: g.id, status: "AWAITING_FINAL", reason: "", checked_at: new Date().toISOString() }];
    const ctx = await browser.newContext({
      viewport: { width, height: 900 },
      reducedMotion: "reduce",
    });
    await ctx.route("**/rest/v1/rpc/sports_game", (r) =>
      r.fulfill({ json: p }),
    );
    await ctx.route("**/rest/v1/sports_book_quotes*", (r) =>
      r.fulfill({ json: [] }),
    );
    const team = (side, score) => ({
      abbreviation: g[side].abbreviation,
      name: g[side].name,
      score,
      periods: [],
    });
    let mode = "live";
    let requests = 0;
    await ctx.route("**/api/live/game*", (r) => {
      requests++;
      if (mode === "down")
        return r.fulfill({ status: 503, json: { summary: null } });
      if (mode === "null") return r.fulfill({ json: { summary: null } });
      return r.fulfill({
        json: {
          summary: {
            sport,
            eventId: mode === "wrong" ? "99999" : g.provider_id,
            sourceReceivedAt: new Date(
              Date.now() - (mode === "stale" ? 60000 : 0),
            ).toISOString(),
            state: mode === "final" ? "post" : "in",
            detail: mode === "final" ? "Final" : "2nd 4:12",
            period: 2,
            clock: "4:12",
            halftime: false,
            away: team(
              "away",
              mode === "final"
                ? 2
                : mode === "wrong" || mode === "stale"
                  ? 9
                  : 1,
            ),
            home: team("home", 1),
            remaining: 0.5,
            teamStats: [],
            box: [],
            players: [],
            plays: [],
          },
        },
      });
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${base}/${sport}/games/${g.slug}`, {
      waitUntil: "networkidle",
    });
    await page.locator(".gh-score b").first().waitFor();
    // The live feed has answered: the header now reads the same score as the hub.
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll(".sport-game-head .sport-score")]
          .map((e) => e.textContent)
          .join("-") === "1-1",
      null,
      { timeout: 10000 },
    );
    const header = await page
      .locator(".sport-game-head .sport-score")
      .allInnerTexts();
    const bar = await page.locator(".gh-score b").allInnerTexts();
    assert.deepEqual(header, ["1", "1"], `${sport} header`);
    assert.deepEqual(bar, ["1", "1"], `${sport} hub bar`);
    assert.match(
      await page.locator(".sport-game-head .sport-status").innerText(),
      /Live · 2nd 4:12/,
      sport,
    );
    // The feed then fails mid-game: the hub keeps its last summary and says "Feed delayed"; the
    // header keeps the same score and says the same, not "Live" with an old clock.
    mode = "down";
    await page.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    await page.waitForFunction(
      () =>
        document
          .querySelector(".sport-game-head .sport-status")
          ?.textContent?.includes("Feed delayed"),
      null,
      { timeout: 10000 },
    );
    assert.deepEqual(
      await page.locator(".sport-game-head .sport-score").allInnerTexts(),
      ["1", "1"],
      `${sport} delayed header`,
    );
    assert.doesNotMatch(
      await page.locator(".sport-game-head .sport-status").innerText(),
      /Live ·/,
      sport,
    );
    // A successful exact-game final is retained over 503, null and delayed live replay.
    const update = async (next) => {
      mode = next;
      const n = requests;
      await page.evaluate(() =>
        document.dispatchEvent(new Event("visibilitychange")),
      );
      const deadline = Date.now() + 10000;
      while (requests === n && Date.now() < deadline)
        await new Promise((r) => setTimeout(r, 50));
      assert.ok(requests > n, "expected a fresh summary request");
    };
    await update("final");
    const readScore = () =>
      page.locator(".sport-game-head .sport-score").allInnerTexts();
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll(".sport-game-head .sport-score")]
          .map((e) => e.textContent)
          .join("-") === "2-1",
    );
    assert.match(
      await page.locator(".sport-game-head .sport-status").innerText(),
      /Final/i,
    );
    for (const next of ["down", "null", "stale", "wrong"]) {
      // Restore the known final between each invalid response.
      await update("final");
      await page
        .locator(".gh-score em")
        .filter({ hasText: /^Final$/ })
        .waitFor();
      await update(next);
      await page
        .locator(".gh-score em")
        .filter({ hasText: /Final.*stats delayed/i })
        .waitFor();
      assert.deepEqual(await readScore(), ["2", "1"], sport + " " + next);
      assert.match(
        await page.locator(".sport-game-head .sport-status").innerText(),
        /Final/i,
      );
      assert.deepEqual(await page.locator(".gh-score b").allInnerTexts(), [
        "2",
        "1",
      ]);
    }
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
      sport + " overflow " + width,
    );
    assert.deepEqual(errors, [], sport);
    await ctx.close();
  }
}
await browser.close();
console.log(
  "Game room: header and live hub show one score (live feed over the stored score) for NHL and college.",
);
