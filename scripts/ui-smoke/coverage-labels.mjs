// LAUNCH-HARDENING-02 (Elo, Dec 27): desk coverage labels say how many open games have a current
// line from what the page loaded: loading, members gate, failed read, no slate, genuine zero and
// partial coverage each read differently; nothing claims "every game". Synthetic fixtures against
// the local stub app (port 3100 in CI); never a deployed app.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";
assert.equal(new URL(base).hostname, "127.0.0.1", "Run only against the local fixture app");
const out = "artifacts/ui-smoke";
mkdirSync(out, { recursive: true });

const template = JSON.parse(readFileSync("tests/fixtures/sports/ncaab/page.json", "utf8"));
const iso = (minutes) => new Date(Date.now() + minutes * 60000).toISOString();
const id = (n) => `00000000-0000-4000-8000-0000000005${String(n).padStart(2, "0")}`;

/** A synthetic sports_home page: `games` open games, the first `covered` with a current moneyline. */
function sportPage(sport, { access = true, games = 2, covered = 1 } = {}) {
  const list = Array.from({ length: games }, (_, i) => ({
    ...template.games[0], id: id(i + 1), sport, slug: `fixture-${sport}-${i + 1}`,
    provider_id: String(90000 + i), start_time: iso(360 + i * 60), status: "STATUS_SCHEDULED", completed: false,
  }));
  const markets = !access ? [] : list.slice(0, covered).flatMap((g, i) =>
    ["away", "home"].map((side, j) => ({
      ...template.markets[0], id: id(50 + i * 2 + j), game_id: g.id, sport, side,
      selection: side === "away" ? g.away.name : g.home.name, odds: side === "away" ? 120 : -140,
      observed_at: iso(-5), expires_at: iso(30),
    })),
  );
  return { ...template, sport, games: list, markets, selections: [], results: [], facts: [], access, generated_at: iso(0) };
}

const browser = await chromium.launch(process.env.PLAYWRIGHT_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE } : {});

async function label(path, sport, answer, viewport) {
  const ctx = await browser.newContext({ viewport, reducedMotion: "reduce", serviceWorkers: "block" });
  await ctx.addInitScript(() => sessionStorage.setItem("vq-prompt-shown", "fixture"));
  await ctx.route("**/rest/v1/rpc/sports_home*", (r) =>
    r.request().postDataJSON()?.p_sport === sport ? answer(r) : r.continue(),
  );
  const page = await ctx.newPage();
  await page.goto(base + path, { waitUntil: "domcontentloaded" });
  const note = page.locator(".desk-coverage").first();
  await note.waitFor({ state: "attached", timeout: 20000 });
  // Wait past "Checking…" unless that is the state under test.
  await page.waitForFunction(() => !/Checking which/.test(document.querySelector(".desk-coverage")?.textContent || ""), null, { timeout: 15000 }).catch(() => {});
  const text = (await note.textContent()).replace(/\s+/g, " ").trim();
  const body = await page.locator("main").first().innerText();
  await page.screenshot({ path: `${out}/coverage-${sport}-${viewport.width}.png` });
  await ctx.close();
  return { text, body };
}

try {
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const w = viewport.width;
    const json = (body) => (r) => r.fulfill({ json: body });
    for (const sport of ["ncaab", "nhl"]) {
      // Framed NHL opens on Prop Finder (its own coverage line); game lines live on its Games (schedule) tab.
      const path = sport === "nhl" ? "/nhl?tab=schedule" : "/" + sport;
      let r = await label(path, sport, json(sportPage(sport)), viewport);
      assert.match(r.text, /^FanDuel moneylines for 1 of 2 open games\. Newest captured /, `${sport} ${w}: partial`);
      if (sport === "ncaab") assert.match(r.text, /Only lines Vegas Quant has verified are counted; an uncounted game may still be posted at sportsbooks\./);
      else assert.doesNotMatch(r.text, /may still be posted/);
      r = await label(path, sport, json(sportPage(sport, { covered: 2 })), viewport);
      assert.match(r.text, /^FanDuel moneylines for 2 of 2 open games\./, `${sport} ${w}: full`);
      assert.doesNotMatch(r.text, /may still be posted/);
      const started = sportPage(sport, { covered: 2 });
      started.games[1] = { ...started.games[1], start_time: iso(-30), status: "STATUS_IN_PROGRESS" };
      r = await label(path, sport, json(started), viewport);
      assert.match(r.text, /^FanDuel moneylines for 1 of 1 open game\./, `${sport} ${w}: started game not eligible`);
      r = await label(path, sport, json(sportPage(sport, { covered: 0 })), viewport);
      assert.match(r.text, /^No verified current FanDuel moneylines in Vegas Quant for 2 open games\./, `${sport} ${w}: genuine zero`);
      r = await label(path, sport, json(sportPage(sport, { games: 0, covered: 0 })), viewport);
      assert.match(r.text, /^No open games on this slate\./, `${sport} ${w}: no slate`);
      r = await label(path, sport, json(sportPage(sport, { access: false })), viewport);
      assert.equal(r.text, "FanDuel moneylines are for members. The schedule stays open to everyone.", `${sport} ${w}: guest`);
      r = await label(path, sport, (route) => route.fulfill({ status: 503, json: { message: "Synthetic outage" } }), viewport);
      assert.equal(r.text, "FanDuel moneylines couldn’t be loaded right now, so coverage is unknown.", `${sport} ${w}: unavailable`);
      assert.doesNotMatch(r.body, /every game/i, `${sport} ${w}: no blanket claim`);
      console.log(`ok ${sport} ${w}: partial, full, zero, no slate, guest and unavailable read differently`);
    }
    let r = await label("/soccer", "soccer", json(sportPage("soccer")), viewport);
    assert.match(r.text, /^Sportsbook match odds for 1 of 2 open matches\./, `soccer ${w}: partial`);
    r = await label("/soccer", "soccer", json(sportPage("soccer", { access: false })), viewport);
    assert.equal(r.text, "Sportsbook match odds are for members. The schedule stays open to everyone.", `soccer ${w}: guest`);
    console.log(`ok soccer ${w}: counts matches; guest gate`);
  }
} finally {
  await browser.close();
}
