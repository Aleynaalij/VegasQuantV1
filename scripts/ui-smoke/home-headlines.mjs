// Home headlines: the Home hero shows approved headlines (synthetic), nothing when there are none or
// the read fails; the admin queue edits and approves a draft. ESPN images are replaced by
// placeholders. Needs stub.mjs on :54321 and the app (VQ_GLASS_HOME=1) on UI_SMOKE_URL.
import assert from "node:assert/strict";
import fs from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_EXECUTABLE || process.env.CHROMIUM_PATH,
  headless: true,
  args: ["--no-sandbox"],
});
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";
const shots = process.env.UI_SMOKE_SHOTS_DIR;
const version = fs
  .readFileSync("src/components/app-refresh-notice.tsx", "utf8")
  .match(/const VERSION = "([^"]+)"/)[1];
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const headlines = [
  {
    id: id(1), kind: "big_game", sport: "nba", headline: "Fixture Scorer scores 54 in win over CCC",
    dek: "Final: AAA 117, CCC 111 · 7 reb, 7 ast · averaging 27.5", player: "Fixture Scorer",
    athlete_id: "1001", team_abbr: "AAA", opp_abbr: "CCC", link: "/nba", source_url: null,
  },
  {
    id: id(2), kind: "result", sport: "ncaab", headline: "Upset: Underdog beat Favourite 66-60",
    dek: "Underdog Full closed at +240 at FanDuel.", player: null, athlete_id: null,
    team_abbr: "DOG", opp_abbr: "FAV", team_id: "58", opp_id: "57", link: "/ncaab", source_url: null,
  },
  {
    id: id(3), kind: "custom", sport: "other", headline: "Fixture boxer wins the title by decision",
    dek: "Scores 116-112 on all three cards.", player: null, athlete_id: null,
    link: null, source_url: "https://example.com/fixture-fight",
  },
];
for (const headline of headlines) headline.publish_until = new Date(Date.now() + 3600_000).toISOString();
const queue = [
  { id: id(11), kind: "big_game", sport: "nhl", status: "draft", headline: "Hat trick: Fixture Sniper scores 3 in win over VVV",
    dek: "Final: HHH 6, VVV 2 · 7 shots", link: "/nhl", source_url: null,
    publish_until: new Date(Date.now() + 36e5 * 30).toISOString(), created_at: new Date().toISOString(), reviewed_at: null },
  { ...headlines[2], status: "approved", publish_until: new Date(Date.now() + 36e5 * 20).toISOString(),
    created_at: new Date().toISOString(), reviewed_at: new Date().toISOString() },
];
const svg = (label, fill) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="260" height="190"><rect width="260" height="190" fill="${fill}"/><text x="130" y="100" font-size="22" text-anchor="middle" fill="#fff" font-family="sans-serif">${label}</text></svg>`;
const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);

async function context(width) {
  const ctx = await browser.newContext({ viewport: { width, height: 1000 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
  const uid = "00000000-0000-4000-8000-000000000001";
  await ctx.addInitScript(
    ({ uid, version }) => {
      sessionStorage.setItem("vq-prompt-shown", "fixture");
      localStorage.setItem("vq-app-refresh:" + uid, version);
      localStorage.setItem(
        "sb-127-auth-token",
        JSON.stringify({
          access_token: "smoke", refresh_token: "smoke", token_type: "bearer", expires_in: 86400,
          expires_at: Math.floor(Date.now() / 1000) + 86400,
          user: { id: uid, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: { vq_welcome_version: 1 } },
        }),
      );
    },
    { uid, version },
  );
  await ctx.route("https://a.espncdn.com/**", (r) =>
    r.fulfill({ contentType: "image/svg+xml", body: r.request().url().includes("/headshots/") ? svg("PHOTO", "#4b5563") : svg("LOGO", "#1f6f4a") }),
  );
  await ctx.route("**/rest/v1/rpc/frank_anniversary", (r) => r.fulfill({ json: { state: "hidden" } }));
  return ctx;
}

// Hold one sport open until the other has painted. A batch-wide wait deadlocks this check.
async function independentScores() {
  const ctx = await context(390);
  let release;
  const blocked = new Promise((resolve) => { release = resolve; });
  const start = new Date().toISOString();
  const game = { id: "fast", slug: "sample-fast", tipoff: start, away_team: "Boston Celtics", home_team: "Miami Heat" };
  await ctx.route("**/rest/v1/nba_games?*", (r) =>
    new URL(r.request().url()).searchParams.get("select")?.includes("slug")
      ? r.fulfill({ json: [game] }) : r.fallback());
  await ctx.route("**/api/live?*", async (r) => {
    const sport = new URL(r.request().url()).searchParams.get("sport");
    if (sport === "nhl") await blocked;
    const games = sport === "nba" ? [{
      id: game.id, start, state: "in", detail: "Q2 3:24",
      away: { name: game.away_team, abbreviation: "BOS", score: 42 },
      home: { name: game.home_team, abbreviation: "MIA", score: 40 },
    }] : [];
    await r.fulfill({ json: { games, retrievedAt: start } });
  });
  const page = await ctx.newPage();
  const slow = page.waitForRequest("**/api/live?sport=nhl");
  const done = page.waitForResponse("**/api/live?sport=nhl");
  try {
    await page.goto(base + "/", { waitUntil: "commit" });
    await slow;
    await page.locator(".h3-hello .h3-live").filter({ hasText: "1 live now" }).waitFor({ timeout: 10000 });
  } finally {
    release();
    await done;
    await ctx.close();
  }
}

async function expiredWhenRefreshFails() {
  const ctx = await context(390);
  try {
    const p = await ctx.newPage();
    const now = Date.now();
    await p.clock.install({ time: new Date(now) });
    let reads = 0;
    await ctx.route("**/rest/v1/rpc/home_headlines", (r) => {
      reads++;
      return reads > 1
        ? r.fulfill({ status: 503, json: { message: "fixture refresh unavailable" } })
        : r.fulfill({ json: [{ ...headlines[0], publish_until: new Date(now + 360_000).toISOString() }] });
    });
    await p.goto(base + "/", { waitUntil: "domcontentloaded" });
    const hero = p.locator("section.hh");
    await hero.waitFor();
    const failed = p.waitForResponse((r) => r.url().endsWith("/rest/v1/rpc/home_headlines") && r.status() === 503);
    await p.clock.fastForward(301_000);
    await failed;
    assert.equal(await hero.count(), 1, "still valid even though refresh failed");
    await p.clock.fastForward(60_000);
    await hero.waitFor({ state: "detached" });
  } finally {
    await ctx.close();
  }
}

async function signedOutBuilderLink() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const p = await ctx.newPage();
    await p.goto(base + "/", { waitUntil: "domcontentloaded" });
    const lines = p.locator('[aria-labelledby="h3-edges-title"], [aria-labelledby="hl-lines-title"]');
    const link = lines.getByRole("link", { name: "Build a Lay", exact: true }).first();
    await link.waitFor();
    assert.equal(await link.getAttribute("href"), "/parlays");
    await link.click();
    await p.waitForURL(base + "/parlays");
    await p.getByRole("heading", { name: "Build a lay", exact: true }).waitFor();
  } finally {
    await ctx.close();
  }
}

try {
  await signedOutBuilderLink();
  await independentScores();
  await expiredWhenRefreshFails();
  for (const width of [390, 1440]) {
    for (const mode of ["approved", "empty", "error"]) {
      const ctx = await context(width);
      await ctx.route("**/rest/v1/rpc/home_headlines", (r) =>
        mode === "error"
          ? r.fulfill({ status: 404, json: { message: "Could not find the function" } })
          : r.fulfill({ json: mode === "empty" ? [] : headlines }),
      );
      const p = await ctx.newPage(), errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto(base + "/", { waitUntil: "networkidle" });
      const hero = p.locator("section.hh");
      if (mode === "approved") {
        await hero.waitFor();
        assert.equal(await hero.locator(".hh-card").count(), 3);
        assert.equal(await hero.locator(".hh-dots button").count(), 3);
        const first = hero.locator(".hh-card").nth(0);
        assert.match(await first.innerText(), /Big game · NBA[\s\S]*Fixture Scorer scores 54 in win over CCC[\s\S]*averaging 27\.5/i);
        // Asked for at the size it is drawn, through ESPN's resizer.
        assert.match(await first.locator(".hh-photo img").getAttribute("src"), /^https:\/\/a\.espncdn\.com\/combiner\/i\?img=\/i\/headshots\/nba\/players\/full\/1001\.png&w=\d+&h=\d+$/);
        await p.waitForFunction(() => document.querySelector(".hh-card .hh-photo img")?.getAttribute("data-loaded") === "true");
        assert.equal(await first.locator('a[href="/nba"]').count(), 2);
        const upset = hero.locator(".hh-card").nth(1);
        assert.equal(await upset.locator(".hh-logos img").count(), 2);
        // Each team tile names its team, logo or not; the winner's tile is marked.
        assert.deepEqual(await upset.locator(".hh-crest b").allTextContents(), ["DOG", "FAV"]);
        assert.equal(await upset.locator(".hh-crest[data-win]").count(), 1);
        const custom = hero.locator(".hh-card").nth(2);
        const source = custom.locator('a:has-text("Source")');
        assert.equal(await source.getAttribute("href"), "https://example.com/fixture-fight");
        assert.match(await source.getAttribute("rel"), /noopener/);
        // One lead story: while approved headlines show, Home's computed headliner steps aside.
        await p.waitForFunction(() => !document.querySelector(".h3-headliner"));
        await hero.locator(".hh-dots button").nth(2).click();
        await p.waitForFunction(() => document.querySelector(".hh-dots button:nth-child(3)")?.getAttribute("aria-current") === "true");
        await hero.locator(".hh-dots button").nth(0).click();
        await p.waitForFunction(() => document.querySelector(".hh-dots button:nth-child(1)")?.getAttribute("aria-current") === "true");
        if (shots) await hero.screenshot({ path: `${shots}/home-headlines-${width}.png` });
        if (width === 390) {
          const sports = p.locator("nav.h3-sports");
          await sports.locator('[data-sport="nhl"]').waitFor();
          await p.evaluate(() => document.fonts.ready);
          for (const size of [320, 360, 390, 430, 580, 768, 1280]) {
            await p.setViewportSize({ width: size, height: 900 });
            const layout = await sports.evaluate(nav => {
              const rows = new Map();
              for (const tile of nav.querySelectorAll("a")) {
                const box = tile.getBoundingClientRect();
                const label = tile.querySelector("span").getBoundingClientRect();
                if (box.width < 44 || box.height < 44 || box.left < 0 || box.right > innerWidth + 1 ||
                    label.left < box.left + 2 || label.right > box.right - 2 || label.height > 22)
                  throw Error("Crowded sport at " + innerWidth + ": " + tile.textContent);
                rows.set(tile.offsetTop, (rows.get(tile.offsetTop) || 0) + 1);
              }
              return [...rows.values()];
            });
            assert.deepEqual(layout, size < 580 ? [4, 3] : [7], "Sports at " + size);
            if (shots) await sports.screenshot({ path: `${shots}/home-sports-${size}.png` });
          }
          await p.setViewportSize({ width, height: 1000 });
        }
      } else {
        // Without headlines, Home's own headliner leads.
        await p.locator(".h3-headliner").first().waitFor();
        await p.waitForTimeout(300);
        assert.equal(await hero.count(), 0, `${mode}: no hero`);
      }
      assert.equal(await overflow(p), false);
      assert.deepEqual(errors, []);
      await ctx.close();
      console.log(`PASS home headlines ${width}px ${mode}`);
    }
  }

  // Admin queue: edit a draft's wording, approve it, and see the RPC carry the edit.
  for (const admin of [true, false]) {
    const ctx = await context(390);
    await ctx.route("**/rest/v1/rpc/is_admin", (r) => r.fulfill({ json: admin }));
    let queueReads = 0;
    await ctx.route("**/rest/v1/rpc/headline_queue", (r) => {
      queueReads++;
      return r.fulfill({ json: queue });
    });
    const reviews = [];
    await ctx.route("**/rest/v1/rpc/headline_review", (r) => {
      reviews.push(r.request().postDataJSON());
      return r.fulfill({ json: {} });
    });
    const p = await ctx.newPage(), errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(base + "/admin/headlines", { waitUntil: "networkidle" });
    if (admin) {
      await p.getByRole("heading", { name: "Waiting for review (1)" }).waitFor();
      await p.getByRole("heading", { name: "Live on Home (1)" }).waitFor();
      const draft = p.locator('.hq-row[data-status="draft"]');
      await draft.getByLabel(/Headline/).fill("Fixture Sniper hat trick sinks VVV");
      if (shots) await p.locator("section.hq").screenshot({ path: `${shots}/home-headlines-admin-390.png` });
      await draft.getByRole("button", { name: "Approve" }).click();
      await p.waitForFunction(() => true);
      await p.waitForLoadState("networkidle");
      assert.deepEqual(reviews[0], { p_id: id(11), p_action: "approve", p_headline: "Fixture Sniper hat trick sinks VVV", p_dek: "Final: HHH 6, VVV 2 · 7 shots" });
      // Writing a headline needs an https source before it can be added.
      await p.getByText("Write a headline").click();
      const add = p.getByRole("button", { name: "Add to queue" });
      await p.locator(".hq-compose").getByLabel(/^Headline/).fill("Fixture boxer retains the title");
      assert.equal(await add.isDisabled(), true);
      await p.locator(".hq-compose").getByLabel(/Source link/).fill("https://example.com/fixture");
      assert.equal(await add.isDisabled(), false);
    } else {
      await p.getByText("An MFA-verified admin account is required.").waitFor();
      assert.equal(queueReads, 0, "no queue read without admin");
    }
    assert.equal(await overflow(p), false);
    assert.deepEqual(errors, []);
    await ctx.close();
    console.log(`PASS headline queue ${admin ? "admin: edit + approve, source required" : "non-admin: no read"}`);
  }
} finally {
  await browser.close();
}
