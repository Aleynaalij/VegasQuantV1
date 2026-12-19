// Browser-only fixture. The real renderer and signed-out API are covered in node tests.
// Reproduce with the fixture build (NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321):
// run stub.mjs; start Next on port 3101 with VQ_GLASS_HOME=1 and LIVE_SCORES_DISABLED=1;
// then run this script with Playwright/Chromium. Never point it at a deployed app.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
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
const browser = await chromium.launch(process.env.PLAYWRIGHT_EXECUTABLE
  ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE } : {});
try {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    reducedMotion: "reduce", acceptDownloads: true, serviceWorkers: "block",
  });
  await ctx.addInitScript(() => {
    sessionStorage.setItem("vq-prompt-shown", "fixture");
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
  let downloads = 0;
  let observedRequest;
  let delivered = 0;
  await ctx.route((url) => url.pathname === "/api/nba/cheat-sheet", async (route) => {
    const q = new URL(route.request().url()).searchParams;
    if (route.request().headers().authorization !== "Bearer smoke")
      return route.fulfill({ status: 401, json: { error: "Fixture session missing" } });
    if (q.get("format") !== "png")
      return route.fulfill({ json: { slate, rows: [change ? updated : row, otherRow] } });
    downloads++;
    observedRequest = Object.fromEntries(q);
    if (q.get("row") !== updated.id)
      return route.fulfill({ status: 409, json: { error: "Fixture quote changed." } });
    return route.fulfill({
      contentType: "image/png", body: fakePng,
      headers: { "Content-Disposition": 'attachment; filename="fixture.png"' },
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
  await page.getByRole("heading", { name: "Build My Cheat Sheet", exact: true }).waitFor();
  await page.getByText("Fixture Player", { exact: true }).first().waitFor();
  await page.locator("summary").filter({ hasText: "Customize" }).click();
  const filter = (label) => page.locator("label").filter({ hasText: new RegExp("^" + label + "\\s") }).locator("select");
  await filter("Market").selectOption("points");
  await filter("Sportsbook").selectOption(row.book);
  await filter("Game").selectOption(gameId);
  await filter("Side").selectOption("over");
  assert.equal(await page.getByText("Rebounds · Over 8.5").count(), 0);

  change = true;
  const download = () => page.getByRole("button", { name: "Download shareable PNG", exact: true });
  await download().click();
  await page.getByRole("alert").filter({ hasText: "A line or result changed" }).waitFor();
  assert.equal(observedRequest.row, row.id);
  assert.equal(delivered, 0, "A conflict must not download a file");
  await page.getByRole("button", { name: "Refresh sheet", exact: true }).click();
  await page.getByText("Sheet refreshed. Review the updated rows before downloading.").waitFor();
  assert.equal(await filter("Market").inputValue(), "points");
  assert.equal(await filter("Sportsbook").inputValue(), row.book);
  assert.equal(await filter("Game").inputValue(), gameId);
  assert.equal(await filter("Side").inputValue(), "over");
  await page.getByText(/Fixture Book · -115/).waitFor();
  assert.equal(downloads, 1, "Refresh must not implicitly re-request a PNG");
  const [file] = await Promise.all([page.waitForEvent("download"), download().click()]);
  assert.equal(file.suggestedFilename(), `Vegas-Quant-NBA-${slate}.png`);
  assert.deepEqual(await readFile(await file.path()), fakePng);
  assert.equal(observedRequest.row, updated.id);
  assert.equal(observedRequest.market, "points");
  assert.equal(observedRequest.side, "over");
  assert.equal(observedRequest.book, row.book);
  assert.equal(observedRequest.game, gameId);
  assert.equal(downloads, 2);
  console.log("Cheat sheet: Home link, mobile-sized filters, stale rejection, refresh, deliberate PNG download PASS.");
} finally {
  await browser.close();
}
