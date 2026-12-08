// VQ Slots and the Daily Luck sign-in game were retired (Mike, Dec 8). A signed-in member who
// follows an old /slots link lands on Home, and no game pop-up opens after the prompt queue settles.
// Runs against :3100 with the stub.
import assert from "node:assert/strict";
const pw = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const { chromium } = pw.default || pw;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";
const session = () =>
  localStorage.setItem("sb-127-auth-token", JSON.stringify({ access_token: "smoke", token_type: "bearer", expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400 * 400, refresh_token: "smoke", user: { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated", email: "smoke@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-10-01T00:00:00Z" } }));
const redirect = await fetch(`${base}/slots`, { redirect: "manual" });
assert.equal(redirect.status, 307);
assert.equal(new URL(redirect.headers.get("location"), base).pathname, "/");
for (const width of [390, 1280]) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript(session);
  // A finished profile, so the profile setup dialog stays closed.
  await ctx.route("**/rest/v1/community_profiles*", (r) => {
    const row = { username: "RetiredSlots", avatar: "a.jpg", region: null, visible: true };
    return r.fulfill({ json: (r.request().headers().accept || "").includes("vnd.pgrst.object") ? row : [row] });
  });
  const p = await ctx.newPage();
  await p.goto(`${base}/slots`, { waitUntil: "networkidle" });
  assert.equal(new URL(p.url()).pathname, "/");
  // The old game asked to open after the higher-priority prompts' settle time (2 x 2.5s).
  await p.waitForTimeout(6000);
  assert.equal(await p.locator(".vq-luck, dialog.vq-ticket").count(), 0);
  assert.equal(await p.getByText("You versus the house").count(), 0);
  await ctx.close();
}
await browser.close();
console.log("VQ Slots retired: /slots redirects Home (307) and no sign-in game opens, at phone and desktop width.");
