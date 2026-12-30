// Home headlines. The podcast-first Home (Mike/Elo, Dec 28) archived the headline carousel; since
// Dec 29 approved headlines show only in the NEWS ticker, which hides when there are none or the
// read fails.
// The headline records and the admin queue are unchanged: the queue still edits and approves a
// draft. Needs stub.mjs on :54321 and the app (VQ_GLASS_HOME=1) on UI_SMOKE_URL.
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
    link: "/boxing", source_url: "https://example.com/fixture-fight",
  },
];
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
    await page.locator(".hp-board-head .hp-live-count").filter({ hasText: "1 live" }).waitFor({ timeout: 10000 });
  } finally {
    release();
    await done;
    await ctx.close();
  }
}

try {
  await independentScores();
  for (const width of [390, 1440]) {
    for (const mode of ["approved", "empty", "error"]) {
      const ctx = await context(width);
      let reads = 0;
      await ctx.route("**/rest/v1/rpc/home_headlines", (r) => {
        reads++;
        return mode === "error"
          ? r.fulfill({ status: 404, json: { message: "Could not find the function" } })
          : r.fulfill({ json: mode === "empty" ? [] : headlines });
      });
      const p = await ctx.newPage(), errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto(base + "/", { waitUntil: "networkidle" });
      // Tonight's Board leads; no carousel, sport/Fear pill row or computed headliner above it.
      await p.locator(".hp-board-head").waitFor();
      await p.waitForTimeout(300);
      for (const gone of ["section.hh", ".hh-card", "nav.h3-sports", ".h3-headliner", ".h3-hello"])
        assert.equal(await p.locator(gone).count(), 0, `${mode}: ${gone} archived from Home`);
      // Mike, Dec 29: the NEWS ticker is Home's one read of the approved feed. It shows only when
      // approved stories exist and hides when there are none or the read fails.
      assert.equal(reads, 1, `${mode}: Home reads approved headlines once, for the ticker`);
      assert.equal(await p.locator(".news-ticker").count(), mode === "approved" ? 1 : 0, `${mode}: ticker only with approved stories`);
      if (shots) await p.screenshot({ path: `${shots}/home-headlines-${width}-${mode}.png` });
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
