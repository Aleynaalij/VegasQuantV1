// Boxing desk states (production audit, Dec 12: a feed outage emptied the whole desk and blamed
// the sportsbooks). The schedule stays through an outage and says when it was last checked; an
// empty schedule and unpriced fights each say what they are. Synthetic fixtures only.
import assert from "node:assert/strict";
const pw = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const { chromium } = pw.default || pw;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";
const H = 3600000;
const iso = (ms) => new Date(Date.now() + ms).toISOString();
const bout = (id, start, seen) => ({
  id,
  away: `Fixture Away ${id}`,
  home: `Fixture Home ${id}`,
  starts_at: iso(start),
  live: false,
  seen_at: iso(seen),
});

async function desk(name, bouts, check) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, reducedMotion: "reduce" });
  await ctx.route("**/rest/v1/boxing_bouts*", (r) => r.fulfill({ json: bouts }));
  await ctx.route("**/rest/v1/rpc/boxing_fighters", (r) => r.fulfill({ json: [] }));
  await ctx.route("**/rest/v1/rpc/membership_status", (r) => r.fulfill({ json: { allowed: true } }));
  await ctx.route("**/rest/v1/fight_quotes*", (r) => r.fulfill({ json: [] }));
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/boxing`, { waitUntil: "networkidle" });
  await check(page);
  assert.deepEqual(errors, [], name);
  await ctx.close();
}

// The feed last answered 3 hours ago: the schedule stays, marked stale.
await desk("stale", [bout("101", 5 * H, -3 * H), bout("102", 30 * H, -3 * H)], async (page) => {
  await page.locator('[data-boxing-state="stale"]').waitFor({ timeout: 15000 });
  assert.match(await page.locator('[data-boxing-state="stale"]').innerText(), /Schedule last checked .* ET/);
  await page.getByText("Fixture Away 101", { exact: false }).first().waitFor();
});
await desk("stale live flag", [{ ...bout("103", -4 * H, -3 * H), live: true }], async (page) => {
  await page.locator('[data-boxing-state="stale"]').waitFor();
  assert.match(await page.locator("body").innerText(), /Status unconfirmed/i);
  assert.equal(await page.locator(".live-pill").count(), 0);
  assert.doesNotMatch(await page.locator("body").innerText(), /In the ring|Fighting now/i);
});
// Fresh schedule, no book has priced it yet.
await desk("unpriced", [bout("201", 5 * H, -60000)], async (page) => {
  await page.locator('[data-boxing-state="unpriced"]').waitFor({ timeout: 15000 });
  assert.equal(await page.locator('[data-boxing-state="stale"]').count(), 0);
});
// Nothing scheduled: says so, without blaming the books.
await desk("none", [], async (page) => {
  await page.locator('[data-boxing-state="none"]').waitFor({ timeout: 15000 });
  assert.match(await page.locator('[data-boxing-state="none"]').innerText(), /No fights are scheduled right now/);
});
await browser.close();
console.log("Boxing desk: stale schedule kept and labelled, unpriced fights and an empty schedule each say what they are.");
