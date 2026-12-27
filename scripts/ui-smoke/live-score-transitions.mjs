// #583 paired client proof (Elo, Dec 27): the mounted "Live now" strip across score refreshes.
//   live      : three games in progress and one final
//   partial   : a 200 that omits two games (a stale board and a contradictory duplicate, which
//               the server now withholds): their LIVE cards disappear, never inferred as final;
//               the unrelated live game and final stay
//   down      : 503: nothing is labelled LIVE; the game still in progress reads NOT CURRENT
//               with the time of its last score; the final stays FINAL
//   recovered : a 200 again: LIVE returns with the new score and the unavailable notice clears
// A stubbed /api/live stands in for ESPN; nothing here is real data. App on :3100 with the stub.
import assert from "node:assert/strict";
import fs, { mkdirSync } from "node:fs";
const pw = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const { chromium } = pw.default || pw;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";
assert.equal(new URL(base).hostname, "127.0.0.1", "Run only against the local fixture app");
mkdirSync("artifacts/ui-smoke", { recursive: true });
const iso = (h) => new Date(Date.now() + h * 3600000).toISOString();
const nhl = JSON.parse(fs.readFileSync("tests/fixtures/sports/nhl/page.json", "utf8"));
const g0 = nhl.games[0];
const t = (name, abbreviation, score) => ({ name, abbreviation, score });
const game = (id, state, detail, away, home, start = -1) => ({ id, start: iso(start), state, detail, away, home });
const A = (s) => game("401", "in", "2nd 10:41", t(g0.away.name, g0.away.abbreviation, s), t(g0.home.name, g0.home.abbreviation, 1));
const B = game("404", "in", "3rd 4:02", t("Boston Bruins", "BOS", 3), t("Toronto Maple Leafs", "TOR", 3));
const C = game("402", "post", "Final/OT", t("Chicago Blackhawks", "CHI", 4), t("Detroit Red Wings", "DET", 5), -5);
const D = (s) => game("405", "in", "1st 2:15", t("Seattle Kraken", "SEA", s), t("Vancouver Canucks", "VAN", 0));
const phases = {
  live: { status: 200, games: [A(2), B, C, D(1)] },
  partial: { status: 200, games: [C, D(1)] },
  down: { status: 503 },
  recovered: { status: 200, games: [A(3), C, D(2)] },
};
const page = () => {
  const p = structuredClone(nhl);
  p.games[0].start_time = iso(-1);
  return p;
};

for (const width of [390, 1440]) {
  const label = `@${width}`;
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce", serviceWorkers: "block" });
  let phase = "live";
  await ctx.route("**/api/live?*", (r) => {
    const q = new URL(r.request().url()).searchParams;
    if (q.get("sport") !== "nhl" || q.get("scope")) return r.fulfill({ json: { games: [] } });
    const x = phases[phase];
    return x.status === 503
      ? r.fulfill({ status: 503, json: { sport: "nhl", games: [], unavailable: true } })
      : r.fulfill({ json: { sport: "nhl", games: x.games, retrievedAt: new Date().toISOString(), source: "ESPN" } });
  });
  await ctx.route("**/api/live/box*", (r) => r.fulfill({ json: { players: {} } }));
  await ctx.route("**/rest/v1/rpc/sports_*", (r) => r.fulfill({ json: page() }));
  await ctx.route("**/rest/v1/sports_games*", (r) => r.fulfill({ json: [] }));
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`${base}/nhl?tab=schedule`, { waitUntil: "domcontentloaded" });
  await p.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
  const strip = p.getByRole("region", { name: "Live scores", exact: true });
  const card = (abbr) => strip.locator(".live-card, li").filter({ hasText: abbr }).first();
  const pills = async () => (await strip.locator(".live-pill").allInnerTexts()).map((x) => x.trim());
  const refresh = async (next) => {
    phase = next;
    const done = p.waitForResponse((r) => r.url().includes("/api/live?sport=nhl"));
    await p.evaluate(() => window.dispatchEvent(new Event("focus")));
    await done;
  };

  // 1. Live: three in progress, one final.
  await strip.waitFor({ timeout: 20000 });
  await p.waitForFunction(() => document.querySelectorAll('[aria-label="Live scores"] .live-pill').length === 4);
  assert.deepEqual((await pills()).sort(), ["FINAL", "LIVE", "LIVE", "LIVE"], `${label} live`);
  assert.match(await strip.locator(".live-now-title").innerText(), /Live now/i, `${label} live title`);

  // 2. A 200 that withholds the stale and the contradictory game replaces the snapshot.
  await refresh("partial");
  await p.waitForFunction(() => document.querySelectorAll('[aria-label="Live scores"] .live-pill').length === 2);
  const partial = await strip.innerText();
  assert.doesNotMatch(partial, /BOS|TOR|Bruins|Maple Leafs/, `${label} contradictory game removed, not kept live`);
  assert.doesNotMatch(partial, /2nd 10:41/, `${label} stale game removed`);
  assert.deepEqual((await pills()).sort(), ["FINAL", "LIVE"], `${label} unaffected live and final kept`);
  assert.match(partial, /SEA|Kraken/, `${label} unrelated live kept`);
  assert.match(partial, /CHI|Blackhawks/, `${label} final kept`);
  assert.equal(await strip.getAttribute("data-stale"), null, `${label} partial is not a failure`);

  // 3. 503: nothing reads LIVE; the in-progress game is marked NOT CURRENT with its last score time.
  await refresh("down");
  await p.waitForFunction(() => document.querySelector('[aria-label="Live scores"]')?.hasAttribute("data-stale"));
  assert.deepEqual((await pills()).sort(), ["FINAL", "NOT CURRENT"], `${label} no LIVE after 503`);
  assert.equal(await strip.locator(".live-beacon").count(), 0, `${label} no live beacon`);
  assert.match(await strip.locator(".live-now-title").innerText(), /Live scores unavailable/i, `${label} title`);
  assert.match(await strip.innerText(), /last refresh failed\. Games still in progress show their last score from \d{1,2}:\d{2} (AM|PM) ET, which may be behind/, `${label} note`);
  const stalePill = strip.locator(".live-pill.is-stale");
  const look = await stalePill.evaluate((e) => {
    const s = getComputedStyle(e);
    return { bg: s.backgroundColor, color: s.color, dot: e.querySelector("i") !== null };
  });
  assert.equal(look.dot, false, `${label} no blinking dot`);
  assert.doesNotMatch(look.bg, /rgb\(255, 90, 95\)|rgba\(235, 79, 97/, `${label} not styled as live`);
  assert.equal(await strip.getByText(/in-game sportsbook prices/).count(), 0, `${label} no in-game prices on stale scores`);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${label} no overflow`);
  await strip.screenshot({ path: `artifacts/ui-smoke/live-score-unavailable-${width}.png` });

  // 4. Recovery: LIVE returns with fresh scores, the notice clears.
  await refresh("recovered");
  await p.waitForFunction(() => !document.querySelector('[aria-label="Live scores"]')?.hasAttribute("data-stale"));
  assert.deepEqual((await pills()).sort(), ["FINAL", "LIVE", "LIVE"], `${label} recovered`);
  assert.match(await strip.locator(".live-now-title").innerText(), /Live now/i, `${label} recovered title`);
  assert.doesNotMatch(await strip.innerText(), /refresh failed|NOT CURRENT/i, `${label} notice cleared`);
  assert.match(await strip.innerText(), /SEA[\s\S]*2|Kraken[\s\S]*2/, `${label} new score shown`);

  assert.deepEqual(errors, [], `${label} page errors`);
  console.log(`ok live-score transitions ${label}: live → withheld 200 (stale/contradictory removed, unrelated live+final kept) → 503 (no LIVE, NOT CURRENT with time) → recovered`);
  await ctx.close();
}
await browser.close();
