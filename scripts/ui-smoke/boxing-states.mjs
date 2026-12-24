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

async function desk(name, bouts, check, fixedTime, calendar = []) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, reducedMotion: "reduce" });
  await ctx.route("**/api/combat*", (r) => r.fulfill({ json: { news: [], calendar, results: [], profiles: [] } }));
  await ctx.route("**/rest/v1/boxing_bouts*", (r) => r.fulfill({ json: bouts }));
  await ctx.route("**/rest/v1/rpc/boxing_fighters", (r) => r.fulfill({ json: [] }));
  await ctx.route("**/rest/v1/rpc/membership_status", (r) => r.fulfill({ json: { allowed: true } }));
  await ctx.route("**/rest/v1/fight_quotes*", (r) => r.fulfill({ json: [] }));
  const page = await ctx.newPage();
  if (fixedTime) await page.clock.setFixedTime(new Date(fixedTime));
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

// Dec. 24 fixture: both provider identities arrive in the same sync, while
// the independently reviewed Calendar and class labels refer to actual bouts.
const dubaiTime = "2026-12-24T11:00:00Z";
const dubai = (id, away, home, start = "2026-12-24T19:00:00Z") => ({
  id, away, home, starts_at: start, live: false, seen_at: "2026-12-24T10:59:00Z",
});
await desk("Dubai replacement and bout classes", [
  dubai("880001", "Seun Salami", "Nelvie Tiafack", "2026-12-24T12:00:00Z"),
  dubai("880002", "Sergio Sarabia", "Nelvie Tiafack", "2026-12-24T15:00:00Z"),
  dubai("880003", "Yokasta Valle", "Brook Sibrian"),
  dubai("880004", "Craig Morgan", "Jahmal Harvey"),
  dubai("880005", "Mikaela Mayer", "Chantelle Cameron"),
], async (page) => {
  await page.getByRole("tab", { name: /Schedule/ }).waitFor({ timeout: 15000 });
  await page.getByRole("tab", { name: /Schedule/ }).click();
  // DeskTabs retains previously visited panels in the DOM with the hidden attribute.
  // Verify both views, but count only the active schedule (not its hidden duplicates).
  const schedule = page.locator("#desk-panel-boxing-schedule");
  await schedule.waitFor({ state: "visible" });
  const cards = schedule.locator("li.ufc-bout");
  assert.equal(await cards.count(), 4);
  assert.doesNotMatch(await schedule.innerText(), /Seun Salami/);
  const night = page.locator("#desk-panel-boxing-tonight");
  if (await night.count()) {
    assert.doesNotMatch(await night.textContent(), /Seun Salami/);
    assert.match(await night.textContent(), /Sergio Sarabia/);
  }
  const held = cards.filter({ hasText: "Sergio Sarabia" });
  assert.match(await held.innerText(), /Prices unavailable/);
  await held.locator("button.ufc-bout-head").click();
  assert.match(await held.innerText(), /Prices unavailable while we verify the matchup/);
  for (const [name, division] of [
    ["Yokasta Valle", "Minimumweight"],
    ["Craig Morgan", "Lightweight"],
    ["Mikaela Mayer", "Super welterweight"],
  ]) {
    const card = cards.filter({ hasText: name });
    assert.match(await card.innerText(), new RegExp(division));
    await card.locator("button.ufc-bout-head").click();
    assert.match(await card.getByRole("link", { name: "Bout division: promoter source" }).getAttribute("href"), /^https:\/\/www\.mostvaluablepromotions\.com\//);
  }
}, dubaiTime);

await browser.close();
console.log("Boxing desk: stale schedule kept and labelled, unpriced fights and an empty schedule each say what they are.");
