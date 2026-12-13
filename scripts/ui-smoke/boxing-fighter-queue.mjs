// Boxing fighter queue checks (audit, Dec 13). A match with a doubtful record is labelled before
// review, and approving it asks for confirmation first; a clean match approves in one tap. Synthetic
// fighters only.
import assert from "node:assert/strict";
const pw = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const { chromium } = pw.default || pw;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";
const day = (d) => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
const row = (id, name, profile) => ({
  id,
  name,
  status: "pending",
  wikidata_id: `Q${id}`,
  wikidata_label: name,
  wikidata_description: "fixture boxer",
  wiki_url: null,
  profile,
  file_page: null,
  thumb_url: null,
  license: null,
  author: null,
  restrictions: null,
  checked_at: new Date().toISOString(),
});
const rows = [
  row("1", "Fixture Clean", {
    record: { wins: 12, losses: 1, draws: 0, ko: 7, nc: 0 },
    fights: [{ no: 13, result: "W", opponent: "Fixture A", method: "UD", date: day(60), record: "12–1" }],
  }),
  row("2", "Fixture Doubtful", {
    record: { wins: 0, losses: 0, draws: 0, ko: 2, nc: 0 },
    fights: [],
  }),
];

const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, reducedMotion: "reduce" });
await ctx.addInitScript(() => {
  const uid = "00000000-0000-0000-0000-000000000001";
  localStorage.setItem(`vq-app-refresh:${uid}`, "gold-2026-10-22-v2");
  localStorage.setItem(`vq-push-prompt:${uid}`, String(Date.now() + 7 * 86400000));
  localStorage.setItem(
    "sb-127-auth-token",
    JSON.stringify({
      access_token: "smoke",
      refresh_token: "smoke",
      token_type: "bearer",
      expires_in: 86400,
      expires_at: Math.floor(Date.now() / 1000) + 86400,
      user: { id: uid, aud: "authenticated", role: "authenticated", email: "smoke@example.com", app_metadata: {}, user_metadata: { vq_welcome_version: 1 } },
    }),
  );
});
const reviews = [];
await ctx.route("**/rest/v1/rpc/is_admin", (r) => r.fulfill({ json: true }));
await ctx.route("**/rest/v1/rpc/boxing_fighter_queue", (r) => r.fulfill({ json: { rows, unmatched: 0 } }));
await ctx.route("**/rest/v1/rpc/boxing_fighter_review", (r) => {
  reviews.push(r.request().postDataJSON());
  return r.fulfill({ json: null });
});
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(`${base}/admin/boxing-fighters`, { waitUntil: "networkidle" });

const clean = page.locator("article.hq-row", { hasText: "Fixture Clean" });
const doubtful = page.locator("article.hq-row", { hasText: "Fixture Doubtful" });
await doubtful.waitFor({ timeout: 15000 });
assert.equal(await clean.locator(".hq-checks").count(), 0, "clean match carries no warning");
const note = await doubtful.locator(".hq-checks").innerText();
assert.match(note, /Needs a closer look/);
assert.match(note, /KO count \(2\) is higher than wins \(0\)/);
assert.match(note, /no fight-by-fight table/);

// Cancelling the confirmation saves nothing.
page.once("dialog", (d) => d.dismiss());
await doubtful.getByRole("button", { name: "Approve" }).click();
await page.waitForTimeout(500);
assert.equal(reviews.length, 0, "cancelled approval must not call the review RPC");
// Confirming approves.
page.once("dialog", (d) => {
  assert.match(d.message(), /2 checks failed/);
  return d.accept();
});
await doubtful.getByRole("button", { name: "Approve" }).click();
await page.waitForTimeout(500);
assert.deepEqual(reviews.at(-1), { p_id: "2", p_action: "approve" });
// A clean match approves without a prompt.
let prompted = false;
page.once("dialog", (d) => {
  prompted = true;
  return d.dismiss();
});
await clean.getByRole("button", { name: "Approve" }).click();
await page.waitForTimeout(500);
assert.equal(prompted, false, "clean match should not ask for confirmation");
assert.deepEqual(reviews.at(-1), { p_id: "1", p_action: "approve" });
assert.deepEqual(errors, []);
await browser.close();
console.log("Boxing fighter queue: doubtful records are labelled and need a confirmed approval; clean matches approve directly.");
