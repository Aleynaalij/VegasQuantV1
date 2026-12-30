// Synthetic fixtures only; never published as research or account data.
import assert from "node:assert/strict";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";
const firstGame = {
  id: "g2",
  slug: "sample-hou-jax-2026-10-18",
  away_team: "Houston Texans",
  home_team: "Jacksonville Jaguars",
  kickoff: "2026-10-18T13:30:00Z",
  venue: "Sample Stadium",
  slot: "Sunday International",
  week: 6,
};
// The production-like smoke server intentionally keeps the Burgundy preview off.
// The separate local development server opts into that presentation, where the
// selected-game weather rail and the embedded scouting controls actually exist.
const weatherOnly = process.env.NFL_WEATHER_SMOKE === "1";
if (weatherOnly) assert.equal(new URL(base).hostname, "127.0.0.1", "Weather fixtures require a local Burgundy server");
for (const width of weatherOnly ? [390, 1440] : [390, 1280]) {
  let game = { ...firstGame };
  const ctx = await browser.newContext({ viewport: { width, height: 950 } });
  const initMember = () => {
    sessionStorage.setItem("vq-prompt-shown", "fixture");
    localStorage.setItem(
      "sb-127-auth-token",
      JSON.stringify({
        access_token: "smoke",
        refresh_token: "smoke",
        token_type: "bearer",
        expires_in: 86400,
        expires_at: Math.floor(Date.now() / 1000) + 86400,
        user: {
          id: "00000000-0000-0000-0000-000000000001",
          aud: "authenticated",
          role: "authenticated",
          app_metadata: {},
          user_metadata: { vq_welcome_version: 1 },
        },
      }),
    );
  };
  await ctx.addInitScript(initMember);
  if (!weatherOnly && new URL(base).hostname === "127.0.0.1") {
    const { require: loadTS } = await import("tsx/cjs/api");
    const { reports } = loadTS("../../src/lib/nfl-report-batch.ts", import.meta.url);
    const at = new Date("2026-12-30T15:00:00Z");
    const week = await browser.newContext({ viewport: { width, height: 950 } });
    await week.addInitScript(initMember);
    const page = await week.newPage();
    await page.clock.setFixedTime(at);
    await page.route("**/api/nfl/incentives*", route =>
      route.fulfill({ json: reports(at.getTime()) }));
    await page.route("**/rest/v1/contract_incentives*", route =>
      route.fulfill({ json: [] }));
    await page.route("**/rest/v1/rpc/desk_data*", async route => {
      const response = await route.fetch();
      const data = await response.json();
      data.games = [{ ...firstGame, season: 2026, week: 17,
        kickoff: "2027-01-03T21:05:00.000Z", away_team: "Las Vegas Raiders",
        home_team: "Arizona Cardinals", slug: "lv-ari-2026-2-17",
        id: "a9a2a60f-1865-4b3a-b34e-8f3baf83c3aa" }];
      await route.fulfill({ response, json: data });
    });
    await page.goto(base + "/nfl?tab=games");
    const expand = page.locator("#nfl-incentives:visible").first()
      .getByRole("button", { name: "View all 31 incentives" });
    await expand.waitFor({ state: "visible" });
    await expand.evaluate(button => button.click());
    const sheet = page.getByRole("dialog", { name: "All incentives" });
    await sheet.waitFor({ state: "visible" });
    assert.equal(await sheet.locator("progress").count(), 31);
    const body = await sheet.textContent();
    assert.match(body, /749 \/ 750/);
    assert.match(body, /Reached Dec 28/);
    assert.doesNotMatch(body, /Flournoy/);
    const labels = await sheet.locator("article summary strong").allTextContents();
    assert.equal(labels.filter(t => t.includes("Cleared")).length, 14);
    assert.ok(await sheet.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await week.close();
    console.log("NFL Week 17 incentives passed @" + width);
  }
  // Synthetic guest and member projections differ: only members get provider_id
  // and stored receipts. This scope runs on both Burgundy widths.
  if (weatherOnly) {
    const at = new Date("2026-12-25T04:45:00Z");
    const kickoff = "2026-12-25T01:15:00Z";
    const provider = "401873140";
    const dated = {
      id: "81eb5122-fa19-4e8d-8f49-f967c66ad3a0",
      slug: "hou-phi-2026-2-16",
      away_team: "Houston Texans", home_team: "Philadelphia Eagles",
      kickoff, venue: "Sample Stadium", slot: "Thursday", created_at: kickoff,
    };
    for (const [member, held] of [[false,false],[true,false],[false,true],[true,true]]) {
      const scope = await browser.newContext({viewport:{width,height:950}});
      if (member) await scope.addInitScript(initMember);
      const p = await scope.newPage();
      await p.clock.setFixedTime(at);
      let historyReads = 0;
      let phase = held ? "hold" : "final";
      await p.route("**/rest/v1/rpc/desk_data*", async route => {
        const response = await route.fetch();
        const data = await response.json();
        data.games = [member ? {...dated, provider_id:provider, season:2026,week:16} : dated];
        data.access = member ? {allowed:true, admin:false, member_code:"SAMPLE"} : {allowed:false, admin:false, member_code:null};
        if (!member) {
          for (const key of ["challenges","stages","markets","analyses","picks","entries","closings","reviews","transactions","audit","results"]) data[key] = [];
        }
        await route.fulfill({response,json:data});
      });
      await p.route("**/rest/v1/source_observations*", route => {
        if (!decodeURIComponent(route.request().url()).includes("kind.eq.score")) return route.fulfill({json:[]});
        historyReads++;
        return route.fulfill({json: member && !held ? [
          {game_id:dated.id,kind:"score",source:"https://www.espn.com/nfl/game/_/gameId/"+provider,
            recorded_at:"2026-12-25T04:30:13Z",observed_at:null,
            payload:{away:{team:dated.away_team,score:20},home:{team:dated.home_team,score:13},status:{type:{name:"STATUS_FINAL",state:"post",completed:true}}}},
          {game_id:dated.id,kind:"odds",source:"synthetic",recorded_at:"2026-12-25T00:31:00Z",
            observed_at:"2026-12-25T00:30:00Z",
            payload:{market:"totals",book:"FanDuel",outcomes:[{name:"Over",point:31.5},{name:"Under",point:31.5}]}},
        ] : []});
      });
      await p.route("**/api/live?*", route => {
        const q = new URL(route.request().url()).searchParams;
        return route.fulfill({json:q.get("scope")==="week" ? {
          sport:"nfl",scope:"week",weekStart:Date.parse("2026-12-22T17:00Z"),holds:phase === "hold" ? [{id:provider,starts:[kickoff],away:dated.away_team,home:dated.home_team}] : [],games:phase !== "final" ? [] : [
            {id:provider,start:kickoff,state:"post",detail:"Final",
              away:{name:dated.away_team,abbreviation:"HOU",score:17},
              home:{name:dated.home_team,abbreviation:"PHI",score:13}}
          ]
        } : {sport:"nfl",games:[
          {id:provider,start:kickoff,state:held ? "in" : "post",detail:held ? "Q4" : "Final",away:{name:dated.away_team,abbreviation:"HOU",score:17},home:{name:dated.home_team,abbreviation:"PHI",score:13}},
          {id:"999999",start:kickoff,state:"in",detail:"Q3",away:{name:"Buffalo Bills",abbreviation:"BUF",score:10},home:{name:"Miami Dolphins",abbreviation:"MIA",score:7}}
        ]}});
      });
      await p.goto(base + "/nfl?tab=games&game="+dated.slug);
      const card = p.getByRole("region",{name:"Weekly matchups"}).getByRole("button",{name:/Houston Texans at Philadelphia Eagles/});
      if (held) {
        await card.getByText("Result unavailable",{exact:true}).waitFor();
        await card.getByText("Score verification unavailable",{exact:true}).waitFor();
        assert.doesNotMatch(await card.innerText(), /Q4|17–13/);
      } else {
        await card.getByText(member ? "20–13 · Over 31.5" : "17–13",{exact:true}).waitFor();
        assert.match(await card.innerText(), /\bFINAL\b/i);
      }
      const strip = p.getByRole("region", {name:"Live scores",exact:true});
      await strip.getByLabel("Buffalo Bills 10",{exact:true}).waitFor();
      assert.equal(await strip.getByLabel("Houston Texans 17",{exact:true}).count(), 0);
      if (!member && !held) {
        const refreshWeek = async (next) => {
          phase = next;
          const fetched = p.waitForResponse(r => new URL(r.url()).searchParams.get("scope") === "week");
          await p.evaluate(() => window.dispatchEvent(new Event("focus")));
          await fetched;
        };
        await refreshWeek("omitted");
        await card.getByText("Result unavailable",{exact:true}).waitFor();
        assert.equal(await strip.getByLabel("Houston Texans 17",{exact:true}).count(), 0);
        await refreshWeek("hold");
        await card.getByText("Result unavailable",{exact:true}).waitFor();
        await refreshWeek("final");
        await card.getByText("17–13",{exact:true}).waitFor();
        assert.equal(await strip.getByLabel("Houston Texans 17",{exact:true}).count(), 0);
      }
      if (!member) {
        assert.equal(historyReads,0,"guest must never request protected history");
        assert.doesNotMatch(await card.innerText(), /Over 31.5/);
      } else assert.ok(historyReads > 0);
      await scope.close();
    }
    console.log("NFL dated weekly finals: guest public score, member verified stored correction and protected total @"+width);
  }

  // Render the dated reader output against the existing local member fixture.
  // Playwright's fixed time applies to every page in the context. Isolate it
  // from Game Room, which compares quote freshness against the current clock.
  if (new URL(base).hostname === "127.0.0.1") {
    const { require: loadTS } = await import("tsx/cjs/api");
    const { reports } = loadTS("../../src/lib/nfl-report-batch.ts", import.meta.url);
    const at = new Date("2026-12-23T15:00:00Z");
    const incentiveContext = await browser.newContext({ viewport: { width, height: 950 } });
    await incentiveContext.addInitScript(initMember);
    const page = await incentiveContext.newPage();
    await page.clock.setFixedTime(at);
    await page.route("**/api/nfl/incentives*", route =>
      route.fulfill({ json: reports(at.getTime()) }));
    await page.route("**/rest/v1/contract_incentives*", route =>
      route.fulfill({ json: [] }));
    let deskGames = [{ ...firstGame, season: 2026, week: 16,
      kickoff: "2026-12-27T18:00:00Z", away_team: "New England Patriots",
      home_team: "New York Jets", slug: "ne-nyj-2026-2-16",
      id: "61540d6c-f8d0-4e74-9286-4c83b9e2d3f8" }];
    await page.route("**/rest/v1/rpc/desk_data*", async route => {
      const response = await route.fetch();
      const data = await response.json();
      data.games = deskGames;
      await route.fulfill({ response, json: data });
    });
    await page.goto(base + "/nfl?tab=games");
    const tracker = page.locator("#nfl-incentives:visible").first();
    const expand = tracker.getByRole("button", { name: "View all 28 incentives" });
    await expand.waitFor({ state: "visible" });
    await expand.evaluate(button => button.click());
    const sheet = page.getByRole("dialog", { name: "All incentives" });
    await sheet.waitFor({ state: "visible" });
    assert.equal(await sheet.locator("progress").count(), 28);
    assert.match((await sheet.textContent()) ?? "", /Dallas must also make the playoffs/);
    assert.match((await sheet.textContent()) ?? "", /611 \/ 600/);
    assert.match((await sheet.textContent()) ?? "", /Scrimmage yards/);
    assert.match((await sheet.textContent()) ?? "", /Total TDs/);
    // Targets cleared in Week 15 are checked off at the bottom.
    const labels = await sheet.locator("article summary strong").allTextContents();
    const firstCleared = labels.findIndex(t => t.includes("Cleared"));
    assert.equal(labels.filter(t => t.includes("Cleared")).length, 5);
    assert.ok(labels.slice(firstCleared).every(t => t.includes("Cleared")));
    assert.ok(await sheet.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await sheet.getByRole("button", { name: /close/i }).first().click().catch(() => page.keyboard.press("Escape"));
    // Player research lives on the desk under the selected game; no Research tab.
    const research = page.locator("#nfl-research");
    await research.waitFor({ state: "visible" });
    await research.getByRole("heading", { name: "Player research" }).waitFor();
    // The framed desk scopes research to the selected game; the classic list covers every game.
    const scope = research.getByRole("group", { name: "Research scope" });
    if (weatherOnly) {
      await page.getByRole("heading", { name: "NFL Desk", exact: true }).waitFor();
      await scope.waitFor();
      await scope.getByRole("button", { name: "NE @ NYJ", pressed: true }).waitFor();
    } else {
      assert.equal(await page.getByRole("heading", { name: "NFL Desk", exact: true }).count(), 0);
      assert.equal(await scope.count(), 0);
    }
    await research.getByRole("searchbox").waitFor();
    assert.equal(await page.getByRole("tab", { name: "Research", exact: true }).count(), 0);
    // Old research links forward to that section and keep their filters.
    for (const old of ["/nfl/research?sport=nfl&q=Sample", "/nfl?tab=research&q=Sample"]) {
      await page.goto(base + old);
      await page.waitForURL(u => u.pathname === "/nfl" && u.searchParams.get("q") === "Sample" && !u.searchParams.has("tab"));
      assert.equal(new URL(page.url()).hash, "#nfl-research");
      assert.equal(new URL(page.url()).searchParams.get("scope"), "all", "old links searched every game");
      assert.equal(await page.locator("#nfl-research").getByRole("searchbox").inputValue(), "Sample");
    }
    // Run the full weather and stale-quote regression only on its explicit
    // Burgundy server. Missing UI there remains a hard failure at both widths.
    if (weatherOnly) {
      // Two upcoming synthetic games with distinct weather states. Both must
      // select the matching game; the framed desk's search must also scope the rollup.
      deskGames = [
        { ...deskGames[0], kickoff: "2026-12-24T18:00:00Z", roof: "Indoor" },
        { ...deskGames[0], id: "61540d6c-f8d0-4e74-9286-4c83b9e2d3f9",
          slug: "hou-jax-weather-fixture", kickoff: "2026-12-24T20:00:00Z",
          away_team: "Houston Texans", home_team: "Jacksonville Jaguars", roof: "Outdoor" },
      ];
      const withdrawn = {
        leg_key: "synthetic:withdrawn-research", name: "Withdrawn Fixture Receiver",
        game_id: deskGames[0].id, kind: "RESEARCH", market: "Over 19.5 receiving yards",
        quote: "-150 FanDuel", quote_observed_at: at.toISOString(),
        published_at: at.toISOString(), expires_at: deskGames[0].kickoff,
        result: null, copy_text: "Withdrawn Fixture Receiver Over 19.5 receiving yards",
        gambly_url: "https://example.com/synthetic", why: "Synthetic fixture", risk: "Synthetic fixture",
        matchup: "NE @ NYJ", research_withdrawn_at: at.toISOString(),
        research_withdrawal_reason: "Synthetic pregame correction"
      };
      let withdrawalFilterChecked = false;
      await page.route("**/rest/v1/published_legs*", async route => {
        const params = new URL(route.request().url()).searchParams;
        if (params.get("leg_key") === "eq." + withdrawn.leg_key)
          return route.fulfill({json: [withdrawn]});
        if (!params.get("select")?.includes("quote_observed_at"))
          return route.continue();
        assert.equal(params.get("research_withdrawn_at"), "is.null", "active research excludes withdrawn keys at the reader");
        withdrawalFilterChecked = true;
        const event = deskGames[0];
        return route.fulfill({json: [{
          leg_key: "synthetic:stale-research", name: "Sample Receiver",
          game_id: event.id, kind: "RESEARCH", market: "Over 19.5 receiving yards",
          quote: "-150 FanDuel", quote_observed_at: new Date(at.getTime() - 9 * 3600000).toISOString(),
          expires_at: event.kickoff, result: null, copy_text: "Sample Receiver Over 19.5 receiving yards",
          gambly_url: "https://example.com/synthetic", why: "Synthetic fixture", risk: "Synthetic fixture"
        }]});
      });
      await page.goto(base + "/nfl?tab=games");
      const coverage = page.locator("details").filter({
        has: page.getByText("Game-day weather", { exact: true }),
      });
      await coverage.locator("summary").click();
      const indoor = coverage.getByRole("button", { name: /NE @ NYJ/ });
      const outdoor = coverage.getByRole("button", { name: /HOU @ JAX/ });
      await indoor.waitFor();
      await outdoor.waitFor();
      assert.match(await indoor.innerText(), /Listed indoor/);
      assert.match(await outdoor.innerText(), /Not verified/);
      const chooseWeather = async (button, game, heading) => {
        await button.click();
        await page.waitForURL(u => u.searchParams.get("game") === game.slug);
        await page.getByRole("heading", { name: "Head-to-head · " + heading }).waitFor();
        assert.equal(await button.getAttribute("aria-pressed"), "true");
      };
      await chooseWeather(outdoor, deskGames[1], "HOU @ JAX");
      await chooseWeather(indoor, deskGames[0], "NE @ NYJ");
      const stale = page.getByRole("button", {name: /Sample Receiver.*Show details/});
      await stale.waitFor();
      assert.match(await stale.innerText(), /RECHECK · Stale quote/);
      assert.equal(await page.getByRole("button", {name: "Copy 0 legs"}).isDisabled(), true);
      await stale.click();
      const staleDetail = page.locator(".vq-prop-detail");
      assert.equal(await staleDetail.getByRole("button", {name: "Add to your lay"}).count(), 0);
      assert.equal(await staleDetail.getByRole("button", {name: "Tail paused · recheck"}).isDisabled(), true);
      assert.equal(await staleDetail.getByRole("link", {name: /Gambly/i}).count(), 0);
      const matchupSearch = page.getByRole("searchbox", { name: "Search NFL matchups" });
      if (width >= 1440) {
        await matchupSearch.waitFor({ state: "visible" });
        await matchupSearch.fill("Houston");
        await indoor.waitFor({ state: "detached" });
        await outdoor.waitFor();
        assert.match(await coverage.locator("summary").innerText(), /0 indoor/);
        await chooseWeather(outdoor, deskGames[1], "HOU @ JAX");
        await matchupSearch.fill("no matching fixture");
        await coverage.waitFor({ state: "detached" });
        await page.getByText("No matching games.", { exact: true }).waitFor();
        await matchupSearch.fill("");
        await coverage.locator("summary").click();
        await indoor.waitFor();
        await chooseWeather(indoor, deskGames[0], "NE @ NYJ");
        console.log(`NFL filtered weather selection @${width}: passed.`);
      }
      assert.ok(await page.evaluate(() =>
        document.documentElement.scrollWidth <= window.innerWidth + 1
      ), `NFL weather desk overflows at ${width}px`);
      console.log(`NFL weather row selection and viewport @${width}: passed.`);
      assert.equal(withdrawalFilterChecked, true);
      assert.equal(await page.getByText(withdrawn.name, {exact: true}).count(), 0);
      await page.goto(base + "/feed?view=selection&leg=" + encodeURIComponent(withdrawn.leg_key));
      const archive = page.locator('[data-leg-key="' + withdrawn.leg_key + '"]');
      await archive.waitFor();
      await archive.getByText("Withdrawn from active research", {exact: true}).waitFor();
      assert.match(await archive.innerText(), /Synthetic pregame correction/);
      assert.equal(await archive.getByRole("button", {name: /I’m tailing/}).isDisabled(), true);
      assert.equal(await archive.getByRole("link", {name: /Gambly/i}).count(), 0);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
        `withdrawn direct publication overflows at ${width}px`);
      console.log(`NFL withdrawal filter and archived selection @${width}: passed.`);
      // The workshop's older "Original publication" links use CandidateTracker,
      // not the exact-key PublishedLegBoard. Exercise both over the same fixture.
      const releaseId = "33333333-3333-4333-8333-333333333333";
      const key1 = "candidate:" + releaseId + ":1";
      const key2 = "candidate:" + releaseId + ":2";
      const active = { ...withdrawn, leg_key: key2, name: "Active Fixture Receiver",
        research_withdrawn_at: null, research_withdrawal_reason: null };
      const sourceRows = [{ ...withdrawn, leg_key: key1 }, active];
      const original = { id: releaseId, title: "Synthetic Original Research",
        created_at: at.toISOString(), expires_at: deskGames[0].kickoff,
        candidates: sourceRows.map(row => ({
          name: row.name, market: row.market, matchup: row.matchup,
          research: true, analysis_kind: "RESEARCH_BOARD", book: "FanDuel",
          odds: -150, quote: row.quote, quote_observed_at: row.quote_observed_at,
          quote_context: "Synthetic original observation", why: row.why, risk: row.risk,
          next: "Fixture", sources: [], gambly_url: "https://gambly.com/",
        })) };
      let ledgerState = "mixed";
      let statusReads = 0;
      await page.route("**/rest/v1/candidate_releases*", route => route.fulfill({ json: [original] }));
      await page.route("**/rest/v1/published_legs*", route => {
        const p = new URL(route.request().url()).searchParams;
        if (p.get("select") !== "leg_key,kind,research_withdrawn_at,research_withdrawal_reason")
          return route.fallback();
        assert.ok(p.get("leg_key")?.includes(key1) && p.get("leg_key")?.includes(key2));
        statusReads++;
        const json = ledgerState === "missing" ? [] : ledgerState === "all-active"
          ? sourceRows.map(row => ({ ...row, research_withdrawn_at: null, research_withdrawal_reason: null }))
          : sourceRows;
        return ledgerState === "failed"
          ? route.fulfill({ status: 503, json: { message: "Synthetic status failure" } })
          : route.fulfill({ json });
      });
      await page.goto(base + "/feed?view=latest&release=" + releaseId);
      const releaseCard = page.locator("#release-" + releaseId);
      const oldLeg = releaseCard.locator('[data-leg-key="' + key1 + '"]');
      const newLeg = releaseCard.locator('[data-leg-key="' + key2 + '"]');
      await oldLeg.getByText("Withdrawn from active research", { exact: true }).waitFor();
      assert.match(await oldLeg.innerText(), /Synthetic pregame correction/);
      assert.equal(await oldLeg.getByRole("button", { name: /I’m tailing/ }).isDisabled(), true);
      assert.equal(await oldLeg.getByRole("button", { name: /Gambly|Kalshi/ }).count(), 0);
      await newLeg.getByRole("button", { name: /Gambly/ }).waitFor();
      assert.equal(await releaseCard.getByRole("button", { name: /Copy all|Save image · All/ }).count(), 0);
      // An authorized visible active row can still be actionable; missing or
      // failed reads cannot unlock either leg or any bulk copy.
      ledgerState = "failed";
      const previousReads = statusReads;
      const failedStatusResponse = page.waitForResponse(response =>
        response.status() === 503 && new URL(response.url()).searchParams.get("select") ===
          "leg_key,kind,research_withdrawn_at,research_withdrawal_reason");
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await failedStatusResponse;
      await oldLeg.getByText(/Research status could not be verified/).waitFor();
      await newLeg.getByText(/Research status could not be verified/).waitFor();
      assert.ok(statusReads > previousReads);
      assert.equal(await releaseCard.getByRole("button", { name: /Gambly|Kalshi|Copy all/ }).count(), 0);
      assert.equal(await newLeg.getByRole("button", { name: /I’m tailing/ }).isDisabled(), true);
      // An empty RLS result is also unverified, not proof of no withdrawal.
      ledgerState = "missing";
      await page.reload();
      await oldLeg.getByText(/Research status could not be verified/).waitFor();
      assert.equal(await releaseCard.getByRole("button", { name: /Gambly|Kalshi|Copy all/ }).count(), 0);
      // Positive control on a wholly active release.
      ledgerState = "all-active";
      await page.reload();
      await releaseCard.getByRole("button", { name: "Copy all 2 legs" }).waitFor();
      await oldLeg.getByRole("button", { name: /Gambly/ }).waitFor();
      await newLeg.getByRole("button", { name: /Gambly/ }).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
        `original release overflows at ${width}px`);
      console.log(`NFL original publication withdrawal and missing-status controls @${width}: passed.`);

    } else {
      assert.equal(await page.getByText("Game-day weather", { exact: true }).count(), 0);
      console.log(`NFL classic desk @${width}: preview weather rail not mounted (expected).`);
    }
    await incentiveContext.close();
    console.log(`NFL Week 16 incentive sheet @${width}: all 28 targets passed.`);
    console.log(`NFL desk research @${width}: in the Games tab, game-scoped, old links forward.`);
  }
  if (weatherOnly) {
    await ctx.close();
    continue;
  }
  const p = await ctx.newPage();
  p.setDefaultTimeout(12000);
  p.on("pageerror", (e) => console.error("page error", e.message));
  if (process.env.DEBUG_FIXTURE)
    p.on("console", (m) => console.log(m.type(), m.text()));
  let official = false,
    settled = false;
  let mode = "member",
    analysisReads = 0,
    deskReads = 0,
    release;
  let gate = new Promise((resolve) => {
    release = resolve;
  });
  await p.route("**/rest/v1/**", async (r) => {
    const url = new URL(r.request().url()),
      path = url.pathname;
    if (process.env.DEBUG_FIXTURE) console.log("fixture", path);
    if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204 });
    let data = [];
    if (path.endsWith("age_verification_status"))
      data = { required: true, verified: true };
    if (path.endsWith("membership_status")) {
      await gate;
      if (mode === "access-error")
        return r.fulfill({ status: 500, json: { message: "fixture failure" } });
      data = {
        allowed: mode !== "denied",
        admin: false,
        member_code: "SAMPLE",
      };
    }
    if (path.endsWith("matchup_directory"))
      data = [{ game, analysis: null, market: null }];
    if (path.endsWith("community_profiles"))
      data = [
        {
          user_id: "00000000-0000-0000-0000-000000000001",
          username: "FixtureMember",
          avatar: "https://example.com/avatar.png",
          visible: true,
        },
      ];
    if (path.endsWith("public_research_status"))
      data = { games: [{ game_id: game.id }] };
    if (path.endsWith("research_feed_posts")) {
      assert.equal(url.searchParams.get("game_id"), `eq.${game.id}`);
      data = [
        {
          id: "news",
          title: "Sample receiver trade this week",
          summary: "Sample verified team transaction.",
          why_watch: "Sample receiving rotation impact.",
          caution: "Sample workload risk.",
          source_url: "https://example.com/team",
          source_at: "2026-10-15T12:00:00Z",
          created_at: "2026-10-15T12:01:00Z",
        },
      ];
    }
    // Every book's game lines for "Best": DraftKings pays more on the home side only.
    if (
      path.endsWith("source_observations") &&
      (url.searchParams.get("payload->>book") || "").startsWith("in.")
    ) {
      assert.equal(url.searchParams.get("game_id"), `eq.${game.id}`);
      const at = new Date(Date.now() - 10 * 60000).toISOString();
      data = [
        {
          game_id: game.id,
          observed_at: at,
          payload: {
            book: "DraftKings",
            market: "h2h",
            outcomes: [
              { name: "Sample Away", price: 120 },
              { name: "Sample Home", price: -140 },
            ],
          },
        },
      ];
    } else if (
      path.endsWith("source_observations") &&
      url.searchParams.get("payload->>book") === "eq.FanDuel"
    ) {
      assert.equal(url.searchParams.get("game_id"), `eq.${game.id}`);
      const market = url.searchParams.get("payload->>market");
      assert.ok(["eq.h2h", "eq.spreads", "eq.totals"].includes(market));
      assert.equal(url.searchParams.get("limit"), "1");
      assert.equal(
        url.searchParams.get("order"),
        "observed_at.desc.nullslast,recorded_at.desc",
      );
      data =
        market === "eq.h2h"
          ? [
              {
                id: "q1",
                kind: "odds",
                provider: "The Odds API",
                source: "https://example.com/quote",
                observed_at: new Date().toISOString(),
                recorded_at: new Date().toISOString(),
                payload: {
                  book: "FanDuel",
                  market: "h2h",
                  outcomes: [
                    { name: "Sample Away", price: 128 },
                    { name: "Sample Home", price: -152 },
                  ],
                },
              },
            ]
          : [];
    }
    if (path.endsWith("published_legs")) {
      assert.equal(url.searchParams.get("game_id"), `in.(${game.id})`);
      assert.equal(url.searchParams.get("result"), "is.null");
      assert.ok(url.searchParams.get("expires_at").startsWith("gt."));
      data = [{ leg_key: "candidate:fixture:1", game_id: game.id,
        name: "Sample Research Player", market: "Full game · 60+ rushing yards",
        expires_at: new Date(Date.now() + 86400000).toISOString(), result: null,
        quote: "Sample published price", why: "Sample research case", risk: "Sample risk",
        copy_text: null, gambly_url: null }];
    }
    if (path.endsWith("desk_data")) deskReads++;
    if (
      ["analysis_versions", "market_snapshots", "official_picks"].some((t) =>
        path.endsWith(t),
      )
    ) {
      assert.equal(
        url.searchParams.get("game_id"),
        `eq.${game.id}`,
        "research reads must be game scoped",
      );
      if (path.endsWith("analysis_versions")) {
        analysisReads++;
        if (mode === "research-error")
          return r.fulfill({
            status: 500,
            json: { message: "fixture failure" },
          });
        data = [
          {
            id: "a3",
            game_id: game.id,
            version: 3,
            title: "Sample weather-only update",
            sections: {
              "Game Summary":
                "Sample matchup · 2026-10-18T13:30:00Z. Material pregame research update observed now.",
              Weather: "Sample latest gust forecast.",
              "Team form":
                "Sample away: 250 gross passing yards/game.\nSample home: 130 rushing yards/game.",
              "Edge Analysis": "SHADOW_ONLY and scanner operations.",
            },
            projections: {},
            source: "https://example.com",
            created_at: "2026-10-17T12:00:00Z",
            intelligence: null,
          },
          {
            id: "a2",
            game_id: game.id,
            version: 2,
            title: "Sample full matchup report",
            sections: {
              "Game Summary": "Sample current matchup facts.",
              "Defensive Matchups": "Sample protection matchup from this week.",
              Injuries: "Sample starter ruled out Friday.",
              "Workload facts":
                "Sample Runner: W5 15 carries\\nSample Receiver: W5 8 targets",
            },
            projections: {},
            source: "https://example.com",
            created_at: "2026-10-16T12:00:00Z",
            intelligence: null,
          },
        ];
        if (mode === "missing-research") data = [];
      }
    }
    if (path.endsWith("official_picks") && official)
      data = [
        {
          id: "fixture-pick",
          game_id: game.id,
          stage_id: null,
          analysis_id: "a2",
          market: "Player Prop",
          selection: "Sample Official Player 60+ rushing yards",
          recommended_line: 59.5,
          direction: "over",
          odds: -150,
          stake_cents: 1000,
          model_probability: 65,
          market_probability: 60,
          edge: 5,
          confidence: 6,
          risk: 4,
          predicted_close: "Sample close",
          best_number: "59.5",
          bet_grade: "B",
          fear_index: 3,
          timing: "Sample timing",
          why_like: "Sample case.",
          why_lose: "Sample risk.",
          playable_number: "59.5",
          pass_number: "69.5",
          book: "Sample book",
          created_at: new Date().toISOString(),
        },
      ];
    const relatedTables = [
      "pick_entries",
      "closing_lines",
      "pick_results",
      "process_reviews",
      "bankroll_transactions",
    ];
    if (relatedTables.some((t) => path.endsWith(t))) {
      assert.equal(
        url.searchParams.get("pick_id"),
        "in.(fixture-pick)",
        "dependent reads must stay scoped to this game's pick IDs",
      );
      if (settled) {
        const common = {
          id: "fixture-record",
          pick_id: "fixture-pick",
          source: "https://example.com",
          created_at: new Date().toISOString(),
        };
        if (path.endsWith("pick_entries"))
          data = [{ ...common, line: 59.5, odds: -160 }];
        if (path.endsWith("closing_lines"))
          data = [{ ...common, line: 59.5, odds: -170 }];
        if (path.endsWith("pick_results"))
          data = [
            {
              ...common,
              result: "WIN",
              away_score: 24,
              home_score: 17,
              profit_cents: 625,
              bankroll_cents: null,
            },
          ];
        if (path.endsWith("process_reviews"))
          data = [
            {
              ...common,
              grade: "A",
              classification: "GOOD HANDICAP / GOOD RESULT",
              lessons: "Sample review arrived after the page opened.",
            },
          ];
      }
    }
    return r.fulfill({ json: data });
  });
  await p.goto(base + "/matchups/" + game.slug, {
    waitUntil: "domcontentloaded",
  });
  await p
    .getByText("Loading game research…", { exact: true })
    .waitFor()
    .catch(async (e) => {
      console.error(await p.locator("body").innerText());
      throw e;
    });
  assert.equal(
    await p.getByText("Check your research access", { exact: true }).count(),
    0,
  );
  release();
  await p.getByText("Sample current matchup facts.", { exact: true }).waitFor();
  await p.locator(".vq-prop-row").filter({ hasText: "Research Player" }).waitFor();
  assert.equal(deskReads, 0, "browser must never download the whole desk");
  await p.getByRole("tab", { name: "Team form", exact: true }).click();
  await p
    .getByText("Sample away: 250 gross passing yards/game.", { exact: true })
    .waitFor();
  await p
    .getByText("Sportsbook board & source history", { exact: true })
    .click();
  await p
    .getByRole("heading", { name: "FanDuel · Moneyline", exact: true })
    .waitFor();
  assert.match(
    await p.locator(".game-quote-card").innerText(),
    /Sample Home.*-152/s,
  );
  await p.locator(".game-quote-card .sport-best").first().waitFor();
  assert.deepEqual(
    await p.locator(".game-quote-card .sport-best").allInnerTexts(),
    ["Best -140 · DraftKings"],
    "only the side another book beats names it",
  );
  assert.equal(
    await p.getByText("View supplied data", { exact: true }).count(),
    0,
  );
  await p
    .getByText("Sportsbook board & source history", { exact: true })
    .click();
  await p.getByRole("tab", { name: "Matchup", exact: true }).click();
  await p
    .getByText("Sample protection matchup from this week.", { exact: true })
    .waitFor();
  await p.getByRole("tab", { name: "Injuries", exact: true }).click();
  await p
    .getByText("Sample starter ruled out Friday.", { exact: true })
    .waitFor();
  await p.getByRole("tab", { name: "Players & workload", exact: true }).click();
  await p.getByText("Sample Runner: W5 15 carries", { exact: true }).waitFor();
  await p
    .getByRole("heading", {
      name: "Sample receiver trade this week",
      exact: true,
    })
    .waitFor();
  assert.equal(await p.getByText(/SHADOW_ONLY and scanner/).count(), 0);
  assert.equal(
    await p.getByText("No supported estimate", { exact: true }).count(),
    0,
  );
  await p.getByRole("tab", { name: "Overview", exact: true }).click();

  if (width === 390 && process.env.GAME_RESEARCH_SCREENSHOT)
    await p.screenshot({
      path: process.env.GAME_RESEARCH_SCREENSHOT,
      fullPage: true,
    });
  // A background same-user token event must not clear already loaded research.
  gate = new Promise((resolve) => {
    release = resolve;
  });
  await p.evaluate(() => {
    const channel = new BroadcastChannel("sb-127-auth-token");
    channel.postMessage({
      event: "TOKEN_REFRESHED",
      session: JSON.parse(localStorage.getItem("sb-127-auth-token")),
    });
    channel.close();
    window.dispatchEvent(new Event("focus"));
  });
  assert.equal(
    await p.getByText("Sample current matchup facts.", { exact: true }).count(),
    1,
  );
  release();
  for (const scenario of [
    "access-error",
    "research-error",
    "missing-research",
    "denied",
  ]) {
    mode = scenario;
    const before = analysisReads;
    await p.reload({ waitUntil: "domcontentloaded" });
    if (scenario === "denied") {
      await p
        .getByRole("heading", {
          name: "Check your research access",
          exact: true,
        })
        .waitFor();
      assert.equal(await p.locator(".vq-prop-row").count(), 0, "denied access cannot show player research");
      assert.equal(
        analysisReads,
        before,
        "denied accounts must not request protected research",
      );
    } else {
      await p
        .getByRole("button", { name: "Retry research", exact: true })
        .waitFor();
      assert.equal(
        await p
          .getByText("Check your research access", { exact: true })
          .count(),
        0,
      );
      if (scenario === "research-error" || scenario === "missing-research")
        await p.locator(".vq-prop-row").filter({ hasText: "Research Player" }).waitFor();
      else
        assert.equal(await p.locator(".vq-prop-row").count(), 0, "failed access cannot show player research");
      mode = "member";
      await p
        .getByRole("button", { name: "Retry research", exact: true })
        .click();
      await p
        .getByText("Sample current matchup facts.", { exact: true })
        .waitFor();
    }
  }
  mode = "member";
  official = true;
  await p.reload({ waitUntil: "domcontentloaded" });
  const pickCard = p.locator(".official-card");
  await pickCard.locator("summary.slip-expand-cta").click();
  await pickCard.getByText("Not confirmed", { exact: true }).waitFor();
  await pickCard.getByText("Pending", { exact: true }).waitFor();
  settled = true;
  await p.evaluate(() => window.dispatchEvent(new Event("focus")));
  await pickCard
    .getByRole("heading", { name: "FINAL · 24 – 17", exact: true })
    .waitFor();
  await pickCard
    .getByText("Sample review arrived after the page opened.", { exact: true })
    .waitFor();
  assert.match(
    await pickCard.locator(".number-track > div").nth(1).innerText(),
    /-160/,
  );
  assert.match(
    await pickCard.locator(".number-track > div").nth(2).innerText(),
    /-170/,
  );
  assert.equal(
    await pickCard.getByText("Not confirmed", { exact: true }).count(),
    0,
  );
  official = false;
  game = {
    ...firstGame,
    id: "g1",
    slug: "sample-sea-den-2026-10-15",
    away_team: "Seattle Seahawks",
    home_team: "Denver Broncos",
  };
  await p.goto(base + "/matchups/" + game.slug, {
    waitUntil: "domcontentloaded",
  });
  await p.getByText("Sample current matchup facts.", { exact: true }).waitFor();
  await p
    .getByRole("heading", {
      name: "Seattle Seahawks @ Denver Broncos",
      exact: true,
    })
    .waitFor();
  mode = "denied";
  const beforeSignOut = analysisReads;
  await p.evaluate(() => {
    localStorage.removeItem("sb-127-auth-token");
    const channel = new BroadcastChannel("sb-127-auth-token");
    channel.postMessage({ event: "SIGNED_OUT", session: null });
    channel.close();
  });
  await p
    .getByRole("heading", {
      name: "Sign in to view game research",
      exact: true,
    })
    .waitFor();
  assert.equal(
    await p.getByText("Sample current matchup facts.", { exact: true }).count(),
    0,
  );
  assert.equal(
    analysisReads,
    beforeSignOut,
    "sign-out must clear research without another protected read",
  );
  assert.equal(
    await p.evaluate(() => ((r) => { r.forEach((e) => (e.style.overflowX = "visible")); const w = document.documentElement.scrollWidth; r.forEach((e) => (e.style.overflowX = "")); return w; })([document.documentElement, document.body]) > innerWidth),
    false,
  );
  await ctx.close();
}
await browser.close();
console.log(
  "NFL game loading: member research, pending access, retry, denied access, game-scoped reads and mobile/desktop passed.",
);


