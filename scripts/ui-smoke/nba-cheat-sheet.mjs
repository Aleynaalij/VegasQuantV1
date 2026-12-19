// Browser-only fixture. The real renderer and signed-out API are covered in node tests.
// Reproduce with the fixture build (NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321):
// run stub.mjs; start Next on port 3101 with VQ_GLASS_HOME=1 and LIVE_SCORES_DISABLED=1;
// then run this script with Playwright/Chromium. Never point it at a deployed app.
import assert from "node:assert/strict";
import sharp from "sharp";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3101";
assert.equal(new URL(base).hostname, "127.0.0.1", "Run only against the local fixture app");
const gameId = "00000000-0000-0000-0000-000000000480";
const slate = "2026-12-18";
const fakePng = await sharp({
  create: { width: 900, height: 120, channels: 4, background: "#461728" },
}).png().toBuffer();
const row = {
  id: "old-snapshot", gameId, player: "Fixture Player", matchup: "FAL @ OWL",
  period: "full", market: "points", side: "over", line: 21.5, book: "Fixture Book",
  price: -110, observedAt: "2026-12-18T20:00:00Z", hits: 6, misses: 4,
  sample: 10, pushes: 0, status: "current",
};
const otherRow = { ...row, id: "rebounds", market: "rebounds", line: 8.5 };
const updated = { ...row, id: "new-snapshot", price: -115 };
// The NBA payload the browser builds rows from (any basis, alternate lines, any line).
const tip = "2026-12-19T00:30:00Z";
const ago = (n) => new Date(Date.parse(tip) - n * 86400000).toISOString();
const nba = {
  games: [{ id: gameId, matchup: "FAL @ OWL", away: "Fixture Falcons", home: "Fixture Owls", awayAbbr: "FAL", homeAbbr: "OWL", tipoff: tip }],
  players: [{
    id: "9001", name: "Fixture Guard", gameId, team: "OWL", opp: "FAL", home: true,
    log: [30, 22, 26, 18, 35, 24, 28].map((pts, i) => ({
      g: `old-${i}`, at: ago(i + 1), opp: i % 3 ? "ZZZ" : "FAL", home: i % 2 === 0,
      full: [pts, 8, 5, 3, 1, 1, 2], q1: [6, 2, 1],
    })),
  }],
  quotes: [{ athleteId: "9001", gameId, market: "points", side: "over", line: 21.5, book: "Fixture Book", price: -115, observedAt: ago(0.1), current: true }],
};
let nbaMode = false;
const browser = await chromium.launch(process.env.PLAYWRIGHT_EXECUTABLE
  ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE } : {});
try {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    reducedMotion: "reduce", serviceWorkers: "block",
  });
  await ctx.addInitScript(() => {
    sessionStorage.setItem("vq-prompt-shown", "fixture");
    // The one-time app refresh notice is acknowledged, as for a returning member.
    localStorage.setItem("vq-app-refresh:00000000-0000-0000-0000-000000000001", "gold-2026-10-22-v2");
    localStorage.setItem("sb-127-auth-token", JSON.stringify({
      access_token: "smoke", refresh_token: "smoke", token_type: "bearer",
      expires_at: Math.floor(Date.now() / 1000) + 86400, expires_in: 86400,
      user: {
        id: "00000000-0000-0000-0000-000000000001", role: "authenticated",
        aud: "authenticated", app_metadata: {}, user_metadata: { vq_welcome_version: 1 },
      },
    }));
  });
  let change = false;
  let jammed = false;
  let broken = false;
  let renders = 0;
  let observedRequest;
  let delivered = 0;
  await ctx.route((url) => url.pathname === "/api/nba/cheat-sheet", async (route) => {
    const q = new URL(route.request().url()).searchParams;
    if (route.request().headers().authorization !== "Bearer smoke")
      return route.fulfill({ status: 401, json: { error: "Fixture session missing" } });
    if (q.get("format") !== "png")
      return route.fulfill({
        json: nbaMode ? { slate, rows: [], nba } : { slate, rows: [change ? updated : row, otherRow] },
      });
    renders++;
    observedRequest = Object.fromEntries(q);
    if (broken) return route.fulfill({ status: 503, json: { error: "The cheat sheet could not load. Try again." } });
    // The server refuses a sheet whose rows changed since the browser loaded them.
    if (jammed || q.getAll("row").includes(row.id) && change)
      return route.fulfill({ status: 409, json: { error: "Fixture quote changed." } });
    return route.fulfill({
      contentType: "image/png", body: fakePng,
      headers: { "Content-Disposition": 'inline; filename="fixture.png"' },
    });
  });
  // Home's entry is the approved launch headline (no standalone button), as in production.
  await ctx.route((url) => url.pathname === "/rest/v1/rpc/home_headlines", (route) =>
    route.fulfill({ json: [{
      id: "00000000-0000-4000-8000-000000000481", kind: "custom", sport: "nba",
      headline: "Fixture Cheat Sheet Creator is live", dek: "Fixture dek.",
      link: "/nba/cheat-sheet", source_url: null,
    }] }));
  const page = await ctx.newPage();
  page.on("download", () => delivered++);
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await page.getByRole("link", { name: "Build cheat sheet" }).first().click();
  await page.waitForURL("**/nba/cheat-sheet");
  // One question per screen: tap an answer, Continue, and Generate on the last step.
  const ask = async (title, answer) => {
    await page.getByRole("heading", { name: title, exact: true }).waitFor();
    await page.getByRole("button", { name: answer }).click();
    assert.equal(await page.getByRole("button", { name: answer }).getAttribute("aria-pressed"), "true");
  };
  const next = (name = "Continue") => page.getByRole("button", { name, exact: true }).click();
  await page.getByRole("heading", { name: "NBA Cheat Sheets", exact: true }).waitFor();
  await page.getByRole("button", { name: /^Generate your cheat sheet/ }).click();
  await ask("What are you looking for?", /^Overs$/);
  await next();
  await ask("Which part of the game?", /^Full game$/);
  await next();
  await ask("Which lines do you want?", /^Main lines/);
  await next();
  await ask("What should we base it on?", /^Recent form/);
  await next();
  await ask("How strict should it be?", /^Show everything/);
  await next();
  await ask("Which games to include?", /^FAL @ OWL/);
  await next();
  await ask("Which props do you want?", /^Points/);
  await next();
  await ask("Where should we look?", /^Fixture Book/);
  // Lines move between the last answer and Generate: the server refuses the old rows once, the
  // builder quietly reloads them (keeping every answer) and lands on the sheet itself.
  change = true;
  await next("Generate");
  await page.getByRole("heading", { name: "Your Cheat Sheet", exact: true }).waitFor();
  const sheet = page.getByRole("img", { name: /^NBA cheat sheet/ });
  await sheet.waitFor();
  await page.getByText(/rebuilt with the latest/).waitFor();
  assert.equal(renders, 2, "One refused render, one quiet rebuild");
  assert.equal(observedRequest.row, updated.id);
  assert.equal(observedRequest.market, "points");
  assert.equal(observedRequest.side, "over");
  assert.equal(observedRequest.book, row.book);
  assert.equal(observedRequest.game, gameId);
  // Refresh kept every answer: still the one game, prop, side and book.
  await page.getByText(/Overs · Points · FAL @ OWL · Fixture Book/).waitFor();
  const shown = await sheet.evaluate((img) => [img.complete, img.naturalWidth]);
  assert.deepEqual(shown, [true, 900]);
  // The sheet is the result: no download step, and the players stay reachable as text.
  assert.equal(await page.getByRole("button", { name: /download/i }).count(), 0);
  assert.equal(await page.getByRole("link", { name: /download/i }).count(), 0);
  assert.equal(delivered, 0);
  await page.getByText("Players on this sheet").click();
  await page.getByText(/Fixture Player · Over 21\.5 Points · 6\/10 cleared/).waitFor();
  assert.equal(await page.getByText(/Over 8\.5 Rebounds/).count(), 0);

  // Lines that keep moving stop after one rebuild and ask, instead of looping.
  jammed = true;
  renders = 0;
  await page.getByRole("button", { name: "Edit answers" }).click();
  for (let i = 0; i < 5; i++) await next();
  // A changed answer (every game) makes a new sheet.
  await page.getByRole("heading", { name: "Which games to include?", exact: true }).waitFor();
  await page.getByRole("button", { name: /^FAL @ OWL/ }).click();
  await next();
  await next();
  await next("Generate");
  await page.getByRole("alert").filter({ hasText: "still moving" }).waitFor();
  assert.equal(renders, 2);
  jammed = false;
  await page.getByRole("button", { name: "Refresh sheet", exact: true }).click();
  await sheet.waitFor();

  // A failed render (not a changed line) offers Try again instead of a blank result.
  broken = true;
  renders = 0;
  await page.goto(base + "/nba/cheat-sheet", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /^100% Recent Form/ }).click();
  await page.getByRole("alert").filter({ hasText: "could not load" }).waitFor();
  assert.equal(renders, 1, "A failed render is not retried on its own");
  broken = false;
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await page.getByRole("img", { name: /No lines clear these answers tonight/ }).waitFor();

  // A strict sheet with nothing on it says how to widen it, and one tap regenerates.
  await page.getByRole("button", { name: /^Show everything/ }).click();
  await page.getByRole("img", { name: /2 lines/ }).waitFor();

  // A ready-made sheet built in the browser: 100% alternate lines, then any line with − and +.
  nbaMode = true;
  await page.goto(base + "/nba/cheat-sheet", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /^100% Alternate Lines/ }).click();
  await page.getByRole("img", { name: /^NBA cheat sheet/ }).waitFor();
  await page.getByRole("button", { name: "Adjust lines on this sheet" }).click();
  const items = page.locator(".cs-rows li");
  await items.filter({ hasText: "15+ Points" }).getByText("7/7", { exact: true }).waitFor();
  const texts = await items.allTextContents();
  const alt = items.nth(texts.findIndex((t) => t.includes("15+ Points")));
  // Seven rungs up, 15+ (14.5) becomes Over 21.5: the line a book prices, so its price shows.
  for (let i = 0; i < 7; i++) await alt.getByRole("button", { name: "Raise line by 1" }).click();
  await alt.getByText(/Over 21\.5 Points/).waitFor();
  await alt.getByText(/Fixture Book · -115/).waitFor();
  await alt.getByText("6/7", { exact: true }).waitFor();
  const [png] = await Promise.all([
    page.waitForRequest((r) => new URL(r.url()).searchParams.get("format") === "png"),
    page.getByRole("button", { name: "Update sheet", exact: true }).click(),
  ]);
  const sent = new URL(png.url()).searchParams;
  assert.equal(sent.get("lines"), "alt");
  assert.equal(sent.get("min"), "100");
  assert.match(sent.get("adj") ?? "", /~21\.5$/);
  await page.getByRole("img", { name: /^NBA cheat sheet/ }).waitFor();
  console.log("Cheat sheet: Home link, menu, step-by-step answers, lands on the generated sheet (no download step), one quiet rebuild on moved lines, no retry loop, Try again after a failed render, empty-sheet widening, alternate-line preset and line adjust PASS.");
} finally {
  await browser.close();
}
