import assert from "node:assert/strict";

// Only synthetic sessions and loopback Supabase traffic. Run as part of the existing UI smoke job.
export async function checkSoccerDesk(browser, base, session) {
  if (!["localhost", "127.0.0.1"].includes(new URL(base).hostname)) {
    throw new Error("Soccer smoke requires the local app and stub");
  }
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: "reduce",
    hasTouch: true,
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => { errors.push(e.message); console.error(e.message); });
  const now = Date.parse("2026-12-11T20:00:00Z");
  const at = (hours) => new Date(now + hours * 3600000).toISOString();
  const games = [
    "SCHEDULED",
    "DELAYED",
    "SCHEDULED",
    "IN_PROGRESS",
    "FINAL",
    "POSTPONED",
  ].map((status, index) => ({
    id: "g" + index,
    slug: "sample-" + index,
    provider_id: String(401000001 + index),
    sport: "soccer",
    home: { name: "Home " + index },
    away: { name: "Away " + index },
    start_time: at(index === 1 || index === 2 ? -1 : 2),
    start_time_tbd: false,
    status: "STATUS_" + status,
    completed: status === "FINAL",
    home_score: index === 3 ? 2 : null,
    away_score: index === 3 ? 0 : null,
    contributions: index === 3 ? {
      source: { retrieved_at: at(-0.1) },
      players: [{ id: "55", name: "Sample Player", side: "home", goals: 1, assists: 1 }],
    } : undefined,
  }));
  const markets = ["home", "draw", "away", "Over", "Under"].map((side, i) => ({
    game_id: "g0",
    sport: "soccer",
    book: "FanDuel",
    period: "full_game",
    settlement: "regulation_90",
    observed_at: at(-0.1),
    expires_at: at(0.5),
    odds: 130 + i,
    market: i < 3 ? "h2h" : "totals",
    side,
    direction: side,
    line: i < 3 ? null : 2.5,
  }));
  let viewer = "A";
  let fail = false;
  let hold = false;
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  async function changeViewer(id) {
    viewer = id;
    await page.evaluate((next) => {
      const key = "sb-127-auth-token";
      const session = JSON.parse(localStorage.getItem(key));
      if (next) {
        session.user.id = "00000000-0000-0000-0000-000000000002";
        session.access_token = "smoke-b";
        localStorage.setItem(key, JSON.stringify(session));
      } else localStorage.removeItem(key);
      const channel = new BroadcastChannel(key);
      channel.postMessage({
        event: next ? "SIGNED_IN" : "SIGNED_OUT",
        session: next ? session : null,
      });
      channel.close();
    }, id);
  }
  try {
    await page.clock.setFixedTime(new Date(now));
    // A returning synthetic member has already completed the welcome dialog.
    await page.addInitScript(session, true);
    await page.route(
      "http://127.0.0.1:54321/rest/v1/rpc/sports_home*",
      (route) => {
        if (route.request().postDataJSON()?.p_sport !== "soccer")
          return route.continue();
        return route.fulfill({
          json: {
            version: 1,
            sport: "soccer",
            games,
            access: !!viewer,
            markets: viewer ? markets : [],
          },
        });
      },
    );
    await page.route(
      "http://127.0.0.1:54321/rest/v1/sports_book_quotes*",
      async (route) => {
        const player = "Sample Player " + viewer;
        if (hold) {
          hold = false;
          started.resolve();
          await release.promise;
        }
        if (fail)
          return route.fulfill({
            status: 403,
            json: { message: "Synthetic failure" },
          });
        return route.fulfill({
          json: ["BetMGM", "Caesars"].map((book, i) => ({
            game_id: "g0",
            observed_at: at(i ? -1 : -8),
            payload: {
              book,
              market: "player_goal_scorer_anytime",
              outcomes: [
                { name: "Yes", price: i ? 125 : 185, description: player },
              ],
            },
          })),
        });
      },
    );
    await page.route("**/api/soccer/research", route => {
      const side = name => ({ name, recent: [], overall: null, venue: null });
      return route.fulfill({json: [{
        id: "g0", start: at(2), through: "2026-12-09", meetings: [],
        home: side("Home 0"), away: side("Away 0"),
        model: {p: [0.51, 0.24, 0.25], h: 1.6, a: 1.1, over15: 0.758, over: 0.5, btts: 0.55, n: 800}
      }]});
    });
    await page.goto(base + "/", { waitUntil: "networkidle" });
    await page.locator(".vq-brand-opening").waitFor({ state: "hidden" });
    await page.locator('a[href="/soccer"]').first().click();
    const props = page.locator("details.soccer-props");
    const summary = props.locator("summary");
    const expand = summary.getByText("Expand", { exact: true });
    const collapse = summary.getByText("Collapse", { exact: true });
    await expand.waitFor({ state: "visible" });
    assert.match(await page.locator(".soccer-contributions").innerText(), /Sample Player[\s\S]*1 G · 1 A[\s\S]*2 G\+A/);
    const eplHistory = page.locator('.soccer-match[data-state="upcoming"]').getByRole("link", {name: /Head-to-head/});
    await eplHistory.waitFor();
    assert.equal(await eplHistory.getAttribute("href"), "/soccer/matches/eng.1/401000001");
    assert.equal(await page.locator('.soccer-match[data-state="off"] a[href*="/soccer/matches/"]').count(), 0);
    const report = page.locator(".soccer-match .epl-report");
    await report.getByText("51.0%", {exact:true}).waitFor();
    await report.getByText("Over 1.5 75.8%", {exact:true}).waitFor();
    await report.getByText("Over 2.5 50.0%", {exact:true}).waitFor();
    await report.locator("summary").first().click();
    await report.getByText("Recent results").waitFor();
    assert.equal(await collapse.isVisible(), false);
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      assert.ok(
        await summary.evaluate(
          (el) => el.scrollWidth <= el.clientWidth && el.offsetHeight >= 44,
        ),
      );
      assert.ok(await report.evaluate(el => el.scrollWidth <= el.clientWidth));
      await expand.tap();
      assert.ok(await collapse.isVisible());
      assert.ok(await props.locator("h3").first().isVisible());
      await summary.press("Enter");
      assert.ok(await expand.isVisible());
      assert.equal(await props.locator("h3").first().isVisible(), false);
    }
    await summary.click();
    assert.equal(await props.locator("time").getAttribute("datetime"), at(-8));
    assert.equal(await page.locator(".soccer-match dl").count(), 1);
    for (const state of [
      "live",
      "upcoming",
      "delayed",
      "pending",
      "final",
      "off",
    ]) {
      assert.equal(
        await page.locator(`.soccer-match[data-state="${state}"]`).count(),
        1,
        state,
      );
    }
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    const refresh = () =>
      page.evaluate(() =>
        document.dispatchEvent(new Event("visibilitychange")),
      );
    hold = true;
    await refresh();
    await Promise.race([
      started.promise,
      page.waitForTimeout(5000).then(() => {
        throw Error("No pending prop read");
      }),
    ]);
    await changeViewer("B");
    // The match's own prop list (the player cards above repeat the name).
    await page
      .locator(".soccer-match:not(#soccer-reports *)")
      .getByText("Sample Player B", { exact: true })
      .waitFor({ state: "attached" });
    release.resolve();
    await page.waitForLoadState("networkidle");
    assert.equal(
      await page.getByText("Sample Player A", { exact: true }).count(),
      0,
    );
    fail = true;
    await refresh();
    await page.getByText("Player prices could not load.").first().waitFor();
    assert.equal(await props.count(), 0);
    assert.equal(await page.getByText("Coming", { exact: true }).count(), 0);
    await changeViewer(null);
    await page
      .getByText("Sign in as a member to see sportsbook prices.")
      .waitFor();
    assert.equal(await report.count(), 0);
    assert.equal(await page.locator(".soccer-match dl").count(), 0);
    const picker = page.getByRole("combobox", { name: "Competition", exact: true });
    const counts = page.locator(".soccer-counts");
    const filter = name => counts.getByRole("button", { name: new RegExp(name, "i") });
    const checkLabels = async () => assert.ok(await counts.locator("button").evaluateAll(nodes =>
      nodes.length === 3 && nodes.every(el => el.clientWidth >= el.scrollWidth && el.offsetHeight >= 44 &&
        el.querySelector("span").scrollWidth <= el.clientWidth)));
    {
      await checkLabels();
      await filter("Upcoming").tap();
      assert.equal(await page.locator(".soccer-match:not(#soccer-reports *)").count(), 1);
      await filter("Today").tap();
      assert.equal(await page.locator(".soccer-match:not(#soccer-reports *)").count(), 6);
    }
    assert.equal(await picker.locator("option").count(), 15);
    const featured = [
      ["eng.1", "Premier League"], ["esp.1", "LaLiga"], ["fra.1", "Ligue 1"],
      ["ita.1", "Serie A"], ["ger.1", "Bundesliga"], ["uefa.champions", "UEFA Champions League"],
      ["por.1", "Liga Portugal"], ["ned.1", "Eredivisie"],
    ];
    assert.deepEqual(await picker.locator("option").evaluateAll(options =>
      options.slice(0, 8).map(o => [o.value, o.textContent])), featured);
    let unavailable = false;
    await page.route("**/api/soccer/fixtures?*", route => {
      const league = new URL(route.request().url()).searchParams.get("league");
      if (unavailable) return route.fulfill({ status: 503 });
      return route.fulfill({ json: {
        league, days: Array.from({ length: 7 }, (_, i) => at(24*i).slice(0,10)),
        missing: [], games: [{ ...games[4], home: { name: "Home " + league },
          away: { name: "Sample Barcelona" }, updated_at: at(0), home_score: 2, away_score: 1 },
          { ...games[3], status: "STATUS_SECOND_HALF", detail: "72'", start_time: at(-1), updated_at: at(0) },
          { ...games[0], start_time: at(3), updated_at: at(0) },
          { ...games[4], id: "second", start_time: at(26), updated_at: at(0),
            home_score: 3, away_score: 0 }],
      } });
    });
    await page.setViewportSize({width:320,height:844});
    const tabs = page.getByRole("tablist", {name: "Featured competitions"}).getByRole("tab");
    assert.equal(await tabs.count(), 8);
    for (const [id, name] of featured.slice(1)) {
      const tab = tabs.filter({hasText: name.replace("UEFA ", "")});
      await tab.tap();
      await page.getByRole("heading", {name, exact:true}).waitFor();
      assert.equal(await tab.getAttribute("aria-selected"), "true");
      assert.equal(await picker.inputValue(), id);
      assert.equal(new URL(page.url()).searchParams.get("league"), id);
      // Recent results sit under the fixtures now; check the fixture list itself.
      await page.locator(".soccer-club:not(#soccer-reports *)").filter({hasText: "Home " + id}).waitFor();
      await page.getByText("2–1", {exact:true}).and(page.locator(":not(#soccer-reports *)")).waitFor();
      await checkLabels();
      await page.locator(".live-clock").filter({hasText:"72'"}).waitFor();
      assert.equal(await page.locator(".live-books, .live-price").count(), 0);
      await filter("Live").tap();
      assert.equal(await page.locator(".live-card").count(), 1);
      assert.equal(await page.locator(".live-card a").getAttribute("href"), `/soccer/matches/${id}/401000004`);
      assert.equal(await page.locator(".soccer-match:not(#soccer-reports *)").count(), 0);
      await filter("Upcoming").tap();
      assert.equal(await page.locator(".soccer-match:not(#soccer-reports *)").count(), 1);
      const history = page.locator(".soccer-match:not(#soccer-reports *)").getByRole("link", {name: /Head-to-head/});
      assert.equal(await history.getAttribute("href"), `/soccer/matches/${id}/401000001`);
      await filter("Today").tap();
      assert.equal(await page.locator(".soccer-match:not(#soccer-reports *)").count(), 3);
      await page.getByRole("button", {name:/All fixtures/}).tap();
      assert.equal(await page.locator(".epl-report[open], .soccer-props, .soccer-lines").count(), 0);
      await page.locator(".soccer-match .epl-report > summary").first().tap();
      await page.getByText("Sign in with research access to see this report.").waitFor();
      assert.equal(await page.locator(".epl-chance").count(), 0);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1), name);
    }
    const dates = page.getByRole("group", {name: "Match dates in Eastern time"}).getByRole("button");
    assert.equal(await dates.count(), 2);
    await dates.last().tap();
    await page.getByText("3–0", {exact:true}).and(page.locator(":not(#soccer-reports *)")).waitFor();
    assert.equal(await page.locator(".soccer-match:not(#soccer-reports *)").count(), 1);
    await page.setViewportSize({width:1280,height:900});
    // The Research tab's forecasts now close out the Fixtures tab.
    assert.equal(await page.getByRole("tab", {name:"Research",exact:true}).count(), 0);
    await page.getByText(/Both teams scored in/).first().waitFor();
    const researchPanel = page.locator("#soccer-reports");
    await researchPanel.locator(".soccer-match .epl-report > summary").first().click();
    await researchPanel.getByText("Sign in with research access to see this report.").waitFor();
    await filter("Live").click();
    await page.locator(".live-clock").filter({hasText:"72'"}).waitFor();
    await tabs.last().press("ArrowLeft");
    await page.getByRole("heading", {name:"Liga Portugal",exact:true}).waitFor();
    await page.goBack();
    await page.getByRole("heading", {name:"Eredivisie",exact:true}).waitFor();
    await picker.selectOption("eng.fa");
    await page.getByRole("tab", {name:"FA Cup", selected:true}).waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.setViewportSize({width:320,height:844});
    unavailable = true;
    await picker.selectOption("ger.1");
    await page.getByText(/Schedule unavailable/).waitFor();
    assert.equal(await page.locator(".soccer-club:not(#soccer-reports *)").count(), 0);
    await picker.selectOption("eng.1");
    await page.getByText("Sign in as a member to see sportsbook prices.").waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "ok  /soccer @320/390/1280 synthetic league tabs, matchdays, Back, viewer swap, logout and failure",
    );
  } finally {
    release.resolve();
    await context.close();
  }
}
