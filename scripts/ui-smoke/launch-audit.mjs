// Run against the local synthetic Supabase stand-in, never against a hosted account.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";
assert.equal(new URL(base).hostname, "127.0.0.1");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ["--no-sandbox"],
});
try {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  ctx.setDefaultTimeout(8000);
  const errors = [];
  ctx.on("weberror", (e) => errors.push(e.error().message));
  const reads = [];
  await ctx.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== "127.0.0.1") return route.abort();
    if (url.pathname.startsWith("/rest/")) reads.push(url.pathname);
    return route.continue();
  });
  const p = await ctx.newPage();
  const go = async (path) => p.goto(base + path, { waitUntil: "networkidle" });
  const text = () => p.locator("body").innerText();
  for (const [sport, alias, slug] of [
    ["nhl", "ott-chi-401891811", "chi-ott-401891811"],
    ["ncaab", "cofo-bay-401909757", "uofo-bay-401909757"],
  ]) {
    const seen = [];
    const page = JSON.parse(
      readFileSync(`tests/fixtures/sports/${sport}/page.json`, "utf8"),
    );
    await p.route("**/rpc/sports_game", (r) => {
      seen.push(r.request().postDataJSON());
      return r.fulfill({ json: page });
    });
    assert.equal((await go(`/${sport}/games/${alias}`)).status(), 200);
    assert.deepEqual(seen, [{ p_sport: sport, p_slug: slug }]);
    await p.unroute("**/rpc/sports_game");
  }
  for (const desk of ["nhl", "nba", "ncaab"]) {
    const r = await go(`/${desk}/games/no-such-game`);
    // Streamed responses may already have sent the app shell.
    await p.getByRole("heading", { name: /isn’t on the board/ }).waitFor();
    if (r.status() !== 404)
      await p
        .locator('meta[name="robots"][content*="noindex"]')
        .first()
        .waitFor({ state: "attached" });
    assert.equal(
      await p.locator(".fatal-actions .primary").getAttribute("href"),
      "/" + desk,
    );
    await go(`/${desk}/records`);
    assert.match(await text(), /Records are private/);
    assert.equal(await p.locator('.sport-game a[href="/membership"]').count(),1);
    assert.equal(reads.some(path=>/\/(nba_editorial_records|sports_records)$/.test(path)),false);
  }
  assert.equal((await go("/not-found")).status(), 404);
  assert.equal(
    await p.locator(".fatal-actions .primary").getAttribute("href"),
    "/nfl",
  );
  console.log(
    "PASS: aliases, canonical request count, recovery and guest records",
  );
  await go("/sweat/p1");
  assert.match(await text(), /Original published pick: Sample Player/);
  assert.equal(
    await p.locator('a[href="/matchups/sample-buf-lar-2026-10-12"]').count(),
    1,
  );
  await go("/sweat/g0");
  assert.doesNotMatch(await text(), /Original published pick/);
  await go("/sweat/unknown");
  await p.getByRole("heading", { name: /isn’t on the board/ }).waitFor();
  const checkSupport = async () => {
    const region = p.getByRole("region", { name: "Private support" });
    const link = region.getByRole("link");
    await link.waitFor();
    const email = (await link.innerText()).trim();
    assert.match(email, /^[^\s@]+@[^\s@]+\.[^\s@]+$/);
    const url = new URL(await link.getAttribute("href"));
    assert.equal(url.protocol, "mailto:");
    assert.equal(url.pathname, email);
    assert.deepEqual([...url.searchParams], [["subject", "Vegas Quant support"]]);
    assert.match(await region.innerText(), /No sign-in or age verification is required/);
    assert.ok(await region.evaluate((el) => el.scrollWidth <= el.clientWidth));
    return email;
  };
  await go("/support");
  assert.match(await text(), /Age verification may also be required/);
  const supportEmail = await checkSupport();
  await go("/support/report");
  assert.equal(await checkSupport(), supportEmail);
  assert.match(await text(), /Reports do not send email/);
  await go("/admin");
  assert.equal(await p.locator('a[href="/admin/engagement"]').count(), 0);
  // Replays and the separate analysis page were retired (one page per sport, Dec 25).
  await go("/simulator");
  assert.equal(new URL(p.url()).pathname, "/");
  await go("/nba/analysis");
  assert.equal(new URL(p.url()).pathname + new URL(p.url()).search, "/nba?tab=trends");
  console.log(
    "PASS: original pick, game, missing ID, guest support, admin, retired pages, research",
  );
  await go("/parlays?sport=soccer&league=ger.1");
  assert.equal(
    await p.getByText("Open Soccer →").getAttribute("href"),
    "/soccer?league=ger.1",
  );
  await go("/parlays?sport=invalid");
  assert.match(await text(), /Unsupported sport/);
  await p.route("**/rpc/membership_status", (r) =>
    r.fulfill({ json: { allowed: false } }),
  );
  await go("/parlays?stat=reb");
  await p.locator(".builder-sports").getByText("NFL").click();
  await p.waitForURL("**/parlays?sport=nfl");
  await p.reload({ waitUntil: "networkidle" });
  assert.equal(
    await p.locator(".builder-sports [aria-pressed=true]").innerText(),
    "NFL",
  );
  await p.goBack();
  await p.waitForURL("**/parlays?stat=reb");
  await p.locator(".lays-tabs").getByText("Saved").click();
  await p.locator('.lays-tabs a[href="#saved"][aria-current="page"]').waitFor();
  assert.ok(!reads.includes("/rest/v1/nba_prop_teaser"));
  assert.ok(reads.includes("/rest/v1/rpc/nba_prop_teaser_summary"));
  console.log(
    "PASS: sport selection, saved anchor, guest summary and back navigation",
  );
  const other = await ctx.newPage();
  await other.goto(base + "/parlays?sport=nfl", { waitUntil: "networkidle" });
  await p.evaluate(() =>
    localStorage.setItem(
      "vq-lay-slip-v1:guest",
      JSON.stringify([
        {
          key: "1|player_points|g1",
          player: "Sample Player",
          athleteId: "99",
          stat: "PTS",
          line: 19.5,
          side: "over",
          over: -113,
          under: -107,
          game: "A @ B",
          tipoff: new Date(Date.now() + 86400000).toISOString(),
          addedAt: new Date().toISOString(),
        },
      ]),
    ),
  );
  await other.locator(".lay-dock-count", { hasText: "1" }).waitFor();
  await p.evaluate(() => localStorage.removeItem("vq-lay-slip-v1:guest"));
  await other.locator(".lay-dock").waitFor({ state: "detached" });
  assert.deepEqual(errors, []);
  console.log("PASS: two-tab slip update and removal");
  await go("/account?from=help");
  assert.equal(p.url(), base + "/membership?from=help");
  await p.addInitScript(() => {
    const uid = "00000000-0000-4000-8000-000000000001";
    localStorage.setItem(
      "sb-127-auth-token",
      JSON.stringify({
        access_token: "smoke",
        refresh_token: "smoke",
        token_type: "bearer",
        expires_in: 86400,
        expires_at: Math.floor(Date.now() / 1000) + 86400,
        user: {
          id: uid,
          aud: "authenticated",
          role: "authenticated",
          app_metadata: {},
          user_metadata: { vq_welcome_version: 1 },
        },
      }),
    );
  });
  await go("/admin");
  assert.equal(await p.locator('a[href="/admin/engagement"]').count(), 0);
  await p.route("**/rpc/is_admin",r=>r.fulfill({json:true}));
  await go("/admin");
  await p.locator('a[href="/admin/engagement"]').waitFor();
  await p.route("**/rpc/age_verification_status", (r) =>
    r.fulfill({ json: { required: true, verified: false } }),
  );
  await go("/nba");
  await p.locator('.age-access-gate a[href="/support/report"]').click();
  await p.getByRole("heading", { name: "Report a malfunction" }).waitFor();
  await p.setViewportSize({ width: 320, height: 740 });
  assert.equal(await checkSupport(), supportEmail);
  await go("/support");
  assert.equal(await checkSupport(), supportEmail);
  assert.deepEqual(errors, []);
  console.log("PASS: account alias and restricted-account support guidance");
} finally {
  await browser.close();
}
