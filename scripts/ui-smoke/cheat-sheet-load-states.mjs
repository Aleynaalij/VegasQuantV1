// LAUNCH-HARDENING-02: the shared NBA/NHL cheat sheet never sits on "Looking" when tonight's data
// fails. Browser-only fixture against the local stub app (port 3100 in CI); never a deployed app.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import sharp from "sharp";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";
assert.equal(new URL(base).hostname, "127.0.0.1", "Run only against the local fixture app");
const out = "artifacts/ui-smoke";
mkdirSync(out, { recursive: true });
const png = await sharp({ create: { width: 900, height: 120, channels: 4, background: "#461728" } }).png().toBuffer();
const gameId = "00000000-0000-0000-0000-000000000550";
const row = {
  id: "fixture-row", gameId, player: "Fixture Skater", matchup: "AAA @ BBB",
  period: "full", market: "points", side: "over", line: 0.5, book: "Fixture Book",
  price: -110, observedAt: "2026-12-26T20:00:00Z", hits: 10, misses: 0,
  sample: 10, pushes: 0, status: "current",
};
const tip = "2026-12-27T00:30:00Z";
const ago = (n) => new Date(Date.parse(tip) - n * 86400000).toISOString();
const nba = {
  games: [{ id: gameId, matchup: "AAA @ BBB", away: "Fixture A", home: "Fixture B", awayAbbr: "AAA", homeAbbr: "BBB", tipoff: tip }],
  players: [{
    id: "9001", name: "Fixture Guard", gameId, team: "BBB", opp: "AAA", home: true,
    log: Array.from({ length: 10 }, (_, i) => ({
      g: `g${i}`, at: ago(i + 1), opp: "AAA", home: i % 2 === 0,
      full: [25, 8, 5, 3, 1, 1, 2], q1: [7, 2, 2],
    })),
  }],
  quotes: [{ athleteId: "9001", gameId, market: "points", side: "over", line: 5.5, book: "Fixture Book", price: -115, observedAt: ago(0.1), current: true, period: "q1" }],
};

const browser = await chromium.launch(process.env.PLAYWRIGHT_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE } : {});

/** A page with a fixture session (or none) and a scripted cheat-sheet API. */
async function open(sport, { signedIn = true, viewport = { width: 390, height: 844 }, respond }) {
  const ctx = await browser.newContext({ viewport, reducedMotion: "reduce", serviceWorkers: "block" });
  await ctx.addInitScript((signed) => {
    sessionStorage.setItem("vq-prompt-shown", "fixture");
    localStorage.setItem("vq-app-refresh:00000000-0000-0000-0000-000000000001", "gold-2026-10-22-v2");
    if (signed)
      localStorage.setItem("sb-127-auth-token", JSON.stringify({
        access_token: "smoke", refresh_token: "smoke", token_type: "bearer",
        expires_at: Math.floor(Date.now() / 1000) + 86400, expires_in: 86400,
        user: { id: "00000000-0000-0000-0000-000000000001", role: "authenticated", aud: "authenticated", app_metadata: {}, user_metadata: { vq_welcome_version: 1 } },
      }));
  }, signedIn);
  const seen = { data: 0, png: 0 };
  await ctx.route((u) => u.pathname === `/api/${sport}/cheat-sheet`, async (route) => {
    const q = new URL(route.request().url()).searchParams;
    if (q.get("format") === "png") {
      seen.png++;
      return route.fulfill({ contentType: "image/png", body: png });
    }
    seen.data++;
    return respond(route, seen.data);
  });
  const page = await ctx.newPage();
  await page.goto(`${base}/${sport}/cheat-sheet`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: `${sport.toUpperCase()} Cheat Sheets`, exact: true }).waitFor();
  return { ctx, page, seen };
}
const payload = (sport) => (sport === "nba" ? { slate: "2026-12-26", rows: [], nba } : { slate: "2026-12-26", rows: [row] });
const fail = (status, error = "Fixture failure") => (route) => route.fulfill({ status, json: { error } });
const looking = (page) => page.getByText(/^Looking at /).first();
const noBuyAgain = async (page) => {
  assert.equal(await page.getByRole("link", { name: /research access|membership|subscribe|buy/i }).count(), 0, "a transient failure never offers buy-again");
};

try {
  for (const [sport, presetName] of [["nba", /^100% 1st Quarter/], ["nhl", /^100% Recent Form/]]) {
    // 1. Initial JSON 503 before the click: the preset stops with Try again and Back, no PNG, no upsell.
    {
      const { ctx, page, seen } = await open(sport, {
        respond: (route, n) => (n === 1 ? fail(503, "Research access could not be checked.")(route) : route.fulfill({ json: payload(sport) })),
      });
      await page.getByRole("alert").filter({ hasText: "temporary problem, not your membership" }).waitFor();
      await page.getByRole("button", { name: presetName }).click();
      await page.getByText("Your answers are kept. Nothing was built from missing data.").waitFor();
      assert.equal(await looking(page).count(), 0, `${sport}: no endless Looking`);
      await noBuyAgain(page);
      assert.equal(seen.png, 0, `${sport}: no PNG request without data`);
      assert.ok(await page.getByRole("button", { name: "Back" }).isVisible());
      await page.screenshot({ path: `${out}/cheat-sheet-${sport}-503-390.png`, fullPage: true });
      // Keyboard: Try again is reachable and works from the keyboard; exactly one more data request.
      await page.getByRole("button", { name: "Try again", exact: true }).focus();
      await page.keyboard.press("Enter");
      await page.getByRole("heading", { name: "Your Cheat Sheet", exact: true }).waitFor();
      await page.getByRole("img", { name: new RegExp(`^${sport.toUpperCase()} cheat sheet`) }).waitFor();
      assert.equal(seen.data, 2, `${sport}: exactly one retry`);
      assert.ok(seen.png >= 1);
      await ctx.close();
    }
    // 2. 503 after the click (the request is still out when the preset starts).
    {
      let release;
      const held = new Promise((r) => (release = r));
      const { ctx, page, seen } = await open(sport, {
        respond: async (route, n) => (n === 1 ? (await held, fail(503)(route)) : route.fulfill({ json: payload(sport) })),
      });
      await page.getByRole("button", { name: presetName }).click();
      await looking(page).waitFor();
      release();
      await page.getByRole("button", { name: "Try again", exact: true }).waitFor();
      assert.equal(await looking(page).count(), 0);
      assert.equal(seen.png, 0);
      await ctx.close();
    }
  }

  // 3. Held request + Back: Back returns to the menu; a late answer builds nothing until asked.
  {
    let release;
    const held = new Promise((r) => (release = r));
    const { ctx, page, seen } = await open("nba", {
      respond: async (route) => (await held, route.fulfill({ json: payload("nba") })),
    });
    await page.getByRole("button", { name: /^100% 1st Quarter/ }).click();
    await looking(page).waitFor();
    await page.getByRole("button", { name: "Back" }).click();
    await page.getByRole("heading", { name: "NBA Cheat Sheets", exact: true }).waitFor();
    release();
    await page.waitForTimeout(1500);
    assert.equal(seen.png, 0, "no sheet rendered after Back");
    assert.equal(await page.getByRole("heading", { name: "NBA Cheat Sheets", exact: true }).count(), 1);
    // The selection still works once data is in.
    await page.getByRole("button", { name: /^100% 1st Quarter/ }).click();
    await page.getByRole("heading", { name: "Your Cheat Sheet", exact: true }).waitFor();
    await ctx.close();
  }

  // 4. Genuine denial keeps its access link and offers no retry; sign-in keeps sign-in.
  {
    const { ctx, page, seen } = await open("nba", { respond: fail(403, "NBA research access is required.") });
    await page.getByRole("button", { name: /^100% 1st Quarter/ }).click();
    await page.getByRole("link", { name: "Check research access" }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Try again", exact: true }).count(), 0);
    assert.equal(await looking(page).count(), 0);
    assert.equal(seen.png, 0);
    await ctx.close();
  }
  {
    const { ctx, page, seen } = await open("nhl", { signedIn: false, respond: fail(401) });
    await page.getByRole("button", { name: /^100% Recent Form/ }).click();
    await page.getByRole("link", { name: "Sign in to build your cheat sheet" }).waitFor();
    assert.equal(await looking(page).count(), 0);
    assert.equal(seen.data, 0, "a guest makes no data request");
    await ctx.close();
  }

  // 5. Custom question that needs data: no endless "Loading tonight's slate"; Try again there too.
  {
    const { ctx, page, seen } = await open("nba", {
      respond: (route, n) => (n === 1 ? fail(503)(route) : route.fulfill({ json: payload("nba") })),
    });
    await page.getByRole("button", { name: /^Generate your cheat sheet/ }).click();
    for (let i = 0; i < 5; i++) await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByRole("heading", { name: "Which games to include?", exact: true }).waitFor();
    assert.equal(await page.getByText(/Loading tonight’s NBA slate/).count(), 0);
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await page.getByRole("button", { name: /^AAA @ BBB/ }).waitFor();
    assert.equal(seen.data, 2);
    await ctx.close();
  }

  // 6. An empty slate is not "your answers": it says there is nothing posted tonight.
  {
    const { ctx, page } = await open("nhl", {
      viewport: { width: 1440, height: 900 },
      respond: (route) => route.fulfill({ json: { slate: "2026-12-26", rows: [] } }),
    });
    await page.getByRole("button", { name: /^100% Recent Form/ }).click();
    await page.getByText(/No NHL lines are posted for tonight’s slate yet/).waitFor();
    assert.equal(await page.getByRole("group", { name: "Widen your sheet" }).count(), 0);
    await page.screenshot({ path: `${out}/cheat-sheet-nhl-empty-1440.png`, fullPage: true });
    await ctx.close();
  }
  console.log("Cheat sheet load states: 503 before/after click, Try again (keyboard, exactly one retry), held request + Back, 403 access link, guest sign-in, custom question retry, empty slate, no PNG without data, NBA and NHL, 390 and 1440 PASS.");
} finally {
  await browser.close();
}
