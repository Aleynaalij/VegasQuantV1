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
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 900 },
    reducedMotion: "reduce",
  });
  await ctx.route("**/rest/v1/rpc/sports_game", (r) => r.fulfill({ json: p }));
  await ctx.route("**/rest/v1/sports_book_quotes*", (r) =>
    r.fulfill({ json: [] }),
  );
  const team = (side, score) => ({
    abbreviation: g[side].abbreviation,
    name: g[side].name,
    score,
    periods: [],
  });
  let feedDown = false;
  await ctx.route("**/api/live/game*", (r) =>
    feedDown
      ? r.fulfill({ status: 503, json: { summary: null } })
      : r.fulfill({
          json: {
            summary: {
              sport,
              state: "in",
              detail: "2nd 4:12",
              period: 2,
              clock: "4:12",
              halftime: false,
              away: team("away", 1),
              home: team("home", 1),
              remaining: 0.5,
              teamStats: [],
              box: [],
              players: [],
              plays: [],
            },
          },
        }),
  );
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
  feedDown = true;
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
  assert.deepEqual(errors, [], sport);
  await ctx.close();
}
await browser.close();
console.log(
  "Game room: header and live hub show one score (live feed over the stored score) for NHL and college.",
);
