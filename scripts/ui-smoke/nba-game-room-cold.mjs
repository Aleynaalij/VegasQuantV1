// Elo, Dec 27 (#546 8130463134): "Live" needs fresh exact-game evidence.
// Cold NBA Game Room, stored in progress:
//   first load 503       → never "Live"; awaiting live score, feed unavailable
//   200 omitting game    → never "Live"; latest stored score, waiting for live feed
//   200 with exact game  → "Live · Q3 5:00"
//   503 again            → "Last known · Q3 5:00", feed unavailable, no price
// Control: a stored final stays "Final" while the feed is down.
// Overflow: a stale strip with more than 12 games never says "N more games live".
// Synthetic fixtures only, against the local stub app on :3100.
import assert from "node:assert/strict";
import fs, { mkdirSync } from "node:fs";
import { seedSchedule } from "./seed-schedule.mjs";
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
const nbaGame = (slug, provider, status, away, home, tip) => ({
  id: `00000000-0000-4000-8000-${provider.padStart(12, "0")}`, provider_id: provider, slug,
  away_team: "Boston Celtics", home_team: "Miami Heat", away_abbreviation: "BOS", home_abbreviation: "MIA",
  tipoff: iso(tip), tipoff_tbd: false, venue: "Sample Arena", season: 2027, season_type: 2,
  status, away_score: away, home_score: home, source: "fixture", updated_at: iso(-0.2),
});
const inPlay = nbaGame("bos-mia-cold-fixture", "401990001", "STATUS_IN_PROGRESS", 50, 48, -1);
const final = nbaGame("bos-mia-final-fixture", "401990002", "STATUS_FINAL", 101, 99, -5);
await seedSchedule(inPlay);
await seedSchedule(final);
const team = (name, abbreviation, score) => ({ name, abbreviation, score });
const other = { id: "401990099", start: iso(-1), state: "in", detail: "Q2 1:00", away: team("Denver Nuggets", "DEN", 30), home: team("Utah Jazz", "UTA", 28) };
const exact = { id: inPlay.provider_id, start: inPlay.tipoff, state: "in", detail: "Q3 5:00", away: team("Boston Celtics", "BOS", 72), home: team("Miami Heat", "MIA", 70) };

for (const width of [390, 1440]) {
  const label = `@${width}`;
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce", serviceWorkers: "block" });
  await ctx.addInitScript(() => sessionStorage.setItem("vq-prompt-shown", "fixture"));
  let phase = "down";
  await ctx.route("**/api/live?*", (r) => {
    const sport = new URL(r.request().url()).searchParams.get("sport");
    if (sport !== "nba") return r.fulfill({ json: { sport, games: [] } });
    if (phase === "down") return r.fulfill({ status: 503, json: { sport, games: [], unavailable: true } });
    return r.fulfill({ json: { sport, games: phase === "exact" ? [other, exact] : [other], retrievedAt: new Date().toISOString() } });
  });
  await ctx.route("**/api/live/game*", (r) => r.fulfill({ status: 503, json: { unavailable: true } }));
  await ctx.route("**/api/live/box*", (r) => r.fulfill({ json: { players: {} } }));
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const status = p.locator(".nba-matchup-ticket > b");
  const ticket = p.locator(".nba-matchup-ticket");
  const refresh = async (next) => {
    phase = next;
    const done = p.waitForResponse((r) => r.url().includes("/api/live?sport=nba"));
    await p.evaluate(() => window.dispatchEvent(new Event("focus")));
    await done;
  };

  // Cold start: the first live read fails.
  await p.goto(`${base}/nba/games/${inPlay.slug}`, { waitUntil: "domcontentloaded" });
  await ticket.getByText("Live feed unavailable", { exact: false }).waitFor({ timeout: 20000 });
  assert.equal((await status.innerText()).trim(), "Awaiting live score", `${label} cold 503 is not Live`);
  assert.doesNotMatch(await ticket.innerText(), /\bLive ·|\bLIVE\b/, `${label} cold 503 no Live`);

  // A successful read that omits this game.
  await refresh("omitted");
  await ticket.getByText("Latest stored score · waiting for live feed").waitFor();
  assert.equal((await status.innerText()).trim(), "Awaiting live score", `${label} omitted is not Live`);
  assert.doesNotMatch(await ticket.innerText(), /Live feed unavailable/, `${label} omitted is not a failure`);

  // The exact game in a fresh read: now Live.
  await refresh("exact");
  await p.waitForFunction(() => /^Live · Q3 5:00$/.test(document.querySelector(".nba-matchup-ticket > b")?.textContent?.trim() || ""));
  assert.match(await ticket.innerText(), /72[\s\S]*70|70[\s\S]*72/, `${label} live score shown`);

  // The feed fails after being live: last known, never Live, no current price.
  await refresh("down");
  await p.waitForFunction(() => /^Last known · Q3 5:00$/.test(document.querySelector(".nba-matchup-ticket > b")?.textContent?.trim() || ""));
  assert.match(await ticket.innerText(), /Live feed unavailable/, `${label} stale notice`);
  assert.equal(await p.locator(".live-books").count(), 0, `${label} no in-game price on a stale score`);
  assert.equal(await p.getByText(/in-game sportsbook prices/i).count(), 0, `${label} no in-game prices note`);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${label} no overflow`);
  await ticket.screenshot({ path: `artifacts/ui-smoke/nba-game-room-stale-${width}.png` });

  // Control: a stored final with the feed down stays Final.
  phase = "down";
  await p.goto(`${base}/nba/games/${final.slug}`, { waitUntil: "domcontentloaded" });
  await ticket.waitFor({ timeout: 20000 });
  await p.waitForFunction(() => document.querySelector(".nba-matchup-ticket > b")?.textContent?.trim() === "Final");
  assert.match(await ticket.innerText(), /101[\s\S]*99|99[\s\S]*101/, `${label} stored final score`);

  assert.deepEqual(errors, [], `${label} page errors`);
  console.log(`ok NBA Game Room ${label}: cold 503 and omitted 200 never Live; exact fresh game Live; 503 after Live is Last known with no price; stored Final kept`);
  await ctx.close();
}

// Stale overflow on the shared strip (NHL desk): more than 12 live games, then a failed refresh.
const nhl = JSON.parse(fs.readFileSync("tests/fixtures/sports/nhl/page.json", "utf8"));
for (const width of [390, 1440]) {
  const label = `overflow @${width}`;
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce", serviceWorkers: "block" });
  let down = false;
  const many = Array.from({ length: 15 }, (_, i) => ({
    id: `40299${String(i).padStart(4, "0")}`, start: iso(-1), state: "in", detail: `2nd ${10 + i}:00`,
    away: team(`Away ${i}`, `A${i}`, 1), home: team(`Home ${i}`, `H${i}`, 0),
  }));
  await ctx.route("**/api/live?*", (r) => down
    ? r.fulfill({ status: 503, json: { games: [], unavailable: true } })
    : r.fulfill({ json: { sport: "nhl", games: many, retrievedAt: new Date().toISOString() } }));
  await ctx.route("**/api/live/box*", (r) => r.fulfill({ json: { players: {} } }));
  await ctx.route("**/rest/v1/rpc/sports_*", (r) => r.fulfill({ json: structuredClone(nhl) }));
  await ctx.route("**/rest/v1/sports_games*", (r) => r.fulfill({ json: [] }));
  const p = await ctx.newPage();
  await p.goto(`${base}/nhl?tab=schedule`, { waitUntil: "domcontentloaded" });
  const strip = p.getByRole("region", { name: "Live scores", exact: true });
  await strip.getByText(/3 more games live\./).waitFor({ timeout: 20000 });
  down = true;
  const done = p.waitForResponse((r) => r.url().includes("/api/live?sport=nhl"));
  await p.evaluate(() => window.dispatchEvent(new Event("focus")));
  await done;
  await strip.getByText(/3 more games were live at the last update\./).waitFor();
  assert.doesNotMatch(await strip.innerText(), /more games live\./, `${label} no current-live overflow claim`);
  assert.equal(await strip.locator(".live-pill:not(.is-final):not(.is-stale)").count(), 0, `${label} no LIVE pills`);
  console.log(`ok live strip ${label}: stale overflow reads "were live at the last update"`);
  await ctx.close();
}
await browser.close();
