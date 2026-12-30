// Stories were retired and the Zone dropped its second sport row (Mike, Dec 9).
// Signed in, at phone and desktop width: no story strip or viewer anywhere, the Zone has no
// Shell sport row (its feed filters by sport), sport desks keep theirs, and no page is wider
// than the screen. Runs against :3100 with the stub.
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
const sportRow = 'nav[aria-label="Sport selection"]';
for (const width of [390, 1280]) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript(session);
  // A finished profile, so the profile setup dialog stays closed.
  await ctx.route("**/rest/v1/community_profiles*", (r) => {
    const row = { username: "RetiredStories", avatar: "a.jpg", region: null, visible: true };
    return r.fulfill({ json: (r.request().headers().accept || "").includes("vnd.pgrst.object") ? row : [row] });
  });
  const p = await ctx.newPage();
  for (const path of ["/", "/community", "/nhl", "/soccer"]) {
    await p.goto(base + path, { waitUntil: "networkidle" });
    // Past the 21+ check, so the absence checks below are about the real page.
    await p.locator(path === "/community" ? ".zone-feed" : "main .vq-footer").first().waitFor({ timeout: 15000 });
    await p.waitForTimeout(1500);
    const label = `${path} at ${width}px`;
    assert.equal(await p.locator(".community-stories, .lobby-community-stories, .story-ring, dialog.story-viewer").count(), 0, `no stories ${label}`);
    assert.equal(await p.getByRole("region", { name: "Recent member stories" }).count(), 0, `no story strip ${label}`);
    if (path === "/community") assert.equal(await p.locator(sportRow).count(), 0, `the Zone has no second sport row ${label}`);
    // Mike, Dec 30: no sport chip row on any desk either; the Sports Desk menu moves between sports.
    if (path === "/nhl" || path === "/soccer") assert.equal(await p.locator(sportRow).count(), 0, `desks carry no sport chip row ${label}`);
    // Measured with the html/body overflow clip lifted, so content the safety net would cut off still fails.
    const { sw, cw } = await p.evaluate(() => {
      const roots = [document.documentElement, document.body];
      roots.forEach((e) => (e.style.overflowX = "visible"));
      const r = { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth };
      roots.forEach((e) => (e.style.overflowX = ""));
      return r;
    });
    assert.ok(sw <= cw, `page fits the screen ${label}: ${sw} > ${cw}`);
  }
  await ctx.close();
}
await browser.close();
console.log("Stories retired: no story strip or viewer, neither the Zone nor any desk has a sport chip row, pages fit the screen at phone and desktop width.");
