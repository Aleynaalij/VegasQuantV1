// NHL player cards: VQ's projected shots beside FanDuel's current shots-on-goal line.
// Synthetic fixtures only. Needs stub.mjs on :54321 and the app on UI_SMOKE_URL.
import assert from "node:assert/strict";
import fs from "node:fs";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const browser = await chromium.launch({
  executablePath:
    process.env.PLAYWRIGHT_EXECUTABLE || process.env.CHROMIUM_PATH,
  headless: true,
  args: ["--no-sandbox"],
});
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";
const shots = process.env.UI_SMOKE_SHOTS_DIR;
const version = fs
  .readFileSync("src/components/app-refresh-notice.tsx", "utf8")
  .match(/const VERSION = "([^"]+)"/)[1];
const now = Date.now();
const iso = (m) => new Date(now + m * 60_000).toISOString();
const game = {
  id: "fixture-nhl-1",
  sport: "nhl",
  slug: "fixture-bos-tor",
  home: { name: "Toronto Maple Leafs", abbreviation: "TOR" },
  away: { name: "Boston Bruins", abbreviation: "BOS" },
  completed: false,
  start_time_tbd: false,
  start_time: iso(150),
  status: "STATUS_SCHEDULED",
};
// Fixture Delta is two different same-team skaters (one below the model's sample minimum) with
// one valid FanDuel pair between them: neither card may show the line.
const skaters = [
  "Fixture Alpha",
  "Fixture Bravo",
  "Fixture Charlie",
  "Fixture Delta",
];
const board = skaters.map((player, i) => ({
  game_id: game.id,
  start_time: game.start_time,
  away: "BOS",
  home: "TOR",
  player,
  odds: 140 + i * 60,
  observed_at: iso(-4),
  expires_at: iso(20),
  in_latest_snapshot: true,
  athlete_id: null,
  team_abbr: "TOR",
  gp: 24,
  scored: 9 - i,
  goals: 11 - i,
  l10_gp: 10,
  l10_scored: 4 - i,
  toi: 18.4,
}));
// League totals over 21,600 skater-games: 18 minutes (in seconds), 2 shots and 0.2 goals each.
const lg = { toi: 21600 * 1080, shots: 21600 * 2, goals: 21600 * 0.2 };
const inputs = {
  league: { F: lg, D: lg },
  teams: { BOS: { gp: 24, ga: 70 }, TOR: { gp: 24, ga: 72 } },
  games: [{ game_id: game.id, away: "BOS", home: "TOR" }],
  // Alpha and Charlie have a projection; Bravo does not (too few games).
  skaters: [
    ["Fixture Alpha", 24, 84],
    ["Fixture Bravo", 2, 6],
    ["Fixture Charlie", 24, 40],
    ["Fixture Delta", 24, 70],
    ["Fixture Delta", 2, 4],
  ].map(([player, gp, s], i) => ({
    game_id: game.id,
    athlete_id: `fx${i}`,
    player,
    team_id: "TOR",
    position: "F",
    gp,
    toi: gp * 18.4 * 60,
    pp_toi: 0,
    shots: s,
    goals: Math.round(s / 9),
    l5_toi: 18.4 * 60,
  })),
};
const quote = {
  sport: "nhl",
  game_id: game.id,
  book: "FanDuel",
  market: "player_shots_on_goal",
  period: "full_game",
  observed_at: iso(-3),
  expires_at: iso(17),
  settlement: "skater_stats_excluding_shootout",
  source: { url: "https://fixture.example/nhl" },
};
// Alpha and Bravo have a current line; Charlie has none.
const markets = [
  ["Fixture Alpha", 3.5, -115, -105],
  ["Fixture Bravo", 1.5, -140, 110],
  ["Fixture Delta", 2.5, -120, -110],
].flatMap(([player, line, over, under], i) => [
  {
    ...quote,
    id: `o${i}`,
    player,
    line,
    direction: "Over",
    odds: over,
    price: over,
  },
  {
    ...quote,
    id: `u${i}`,
    player,
    line,
    direction: "Under",
    odds: under,
    price: under,
  },
]);
const page = (access) => ({
  version: 1,
  sport: "nhl",
  access,
  games: [
    game,
    {
      ...game,
      id: "fixture-nhl-2",
      slug: "fixture-car-nyr",
      start_time: iso(200),
    },
  ],
  markets: access ? markets : [],
  facts: [],
});
const overflow = (p) =>
  p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
try {
  const routes =
    process.env.NHL_BURGUNDY_DESK_SMOKE === "1"
      ? ["/nhl"]
      : ["/nhl/scorers", "/"];
  for (const route of routes)
    for (const width of [390, 1440])
      for (const access of [true, false]) {
        const ctx = await browser.newContext({
          viewport: { width, height: 1000 },
          deviceScaleFactor: 2,
          reducedMotion: "reduce",
        });
        const uid = "00000000-0000-4000-8000-000000000001";
        await ctx.addInitScript(
          ({ uid, version }) => {
            sessionStorage.setItem("vq-prompt-shown", "fixture");
            localStorage.setItem("vq-app-refresh:" + uid, version);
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
          },
          { uid, version },
        );
        let homeReads = 0;
        await ctx.route("**/rest/v1/rpc/frank_anniversary", (r) =>
          r.fulfill({ json: { state: "hidden" } }),
        );
        await ctx.route("**/rest/v1/rpc/nhl_scorer_board", (r) =>
          r.fulfill({ json: board }),
        );
        await ctx.route("**/rest/v1/rpc/nhl_projection_inputs", (r) =>
          r.fulfill({ json: inputs }),
        );
        await ctx.route("**/rest/v1/rpc/sports_home", (r) => {
          homeReads++;
          return r.fulfill({ json: page(access) });
        });
        const p = await ctx.newPage(),
          errors = [];
        p.on("pageerror", (e) => errors.push(e.message));
        await p.goto(base + route, { waitUntil: "networkidle" });
        if (route === "/") {
          // Approved Podcast-first Home intentionally no longer embeds the scorer rail.
          // Exercise the real replacement journey; do not weaken the scorer assertions below.
          await p.locator(".home3.hp [data-podcast-first]").waitFor();
          assert.equal(await p.locator(".home3.hp .nr-card").count(), 0, "Home does not reintroduce the removed player rail");
          const desk = p.getByRole("button", { name: "Sports Desk", exact: true });
          await desk.click();
          const nhl = p.getByRole("dialog", { name: "Sports Desk" }).locator('nav a[href="/nhl"]');
          await nhl.waitFor({timeout:60000});
          assert.equal(await nhl.getAttribute("href"), "/nhl");
          await nhl.click();
          await p.waitForURL("**/nhl");
          const scorerLink=p.getByRole("link",{name:/Anytime goal scorers: price vs his season/});
          await scorerLink.waitFor({timeout:60000});
          assert.equal(await scorerLink.getAttribute("href"),"/nhl/scorers");
          await scorerLink.click();
          await p.waitForURL("**/nhl/scorers");
        }
        if (route === "/nhl") {
          const tabs = p.getByRole("tablist", { name: "NHL desk" });
          const games = tabs.getByRole("tab", { name: /^Games(?: |$)/ });
          const props = tabs.getByRole("tab", {
            name: "Prop Finder",
            exact: true,
          });
          await props.waitFor();
          assert.equal(await props.getAttribute("aria-selected"), "true");
          await p.getByRole("region", { name: "NHL games" }).waitFor();
          await p.getByRole("region", { name: "NHL Prop Finder" }).waitFor();
          assert.equal(await overflow(p), false);
          await games.click();
          await p.waitForURL("**/nhl?tab=schedule");
          assert.equal(await games.getAttribute("aria-selected"), "true");
          await p.getByRole("link", { name: /Open NHL Prop Finder/ }).click();
          await p.waitForURL("**/nhl");
          assert.equal(await props.getAttribute("aria-selected"), "true");
          await p.goto(base + "/nhl?tab=games", { waitUntil: "networkidle" });
          await p
            .getByRole("tabpanel", { name: "Prop Finder", exact: true })
            .waitFor();
          await tabs
            .getByRole("tab", { name: "Shots on goal", exact: true })
            .click();
          if (access) {
            await p
              .getByText(
                "Current FanDuel shots lines for 1 of 2 upcoming games.",
                { exact: true },
              )
              .waitFor();
            assert.equal(await p.locator(".nhl-shots tbody tr").count(), 2);
            // The covered game's lines link to its Game Room.
            const room = p.getByRole("link", {
              name: "Game Room →",
              exact: true,
            });
            assert.equal(await room.count(), 1);
            assert.equal(
              await room.getAttribute("href"),
              "/nhl/games/fixture-bos-tor",
            );
          } else {
            // Dec 25 shared MembersOnly card replaced the old "See membership" label.
            // Scope to the actual Shots panel, not another membership CTA on the desk.
            const panel=p.getByRole("tabpanel",{name:"Shots on goal",exact:true});
            const locked=panel.locator(".members-only-preview");
            await locked.waitFor();
            const join=locked.getByRole("link",{name:"Sign in or join",exact:true});
            await join.waitFor();
            assert.equal(await join.getAttribute("href"),"/membership");
            assert.equal(await panel.locator(".nhl-shots,.ns-table,.ns-room").count(),0);
            assert.doesNotMatch(await panel.innerText(),/Fixture Alpha|Fixture Bravo|O -115|U -105/);
          }
          await p.goBack();
          await p
            .getByRole("tabpanel", { name: "Prop Finder", exact: true })
            .waitFor();
          assert.equal(await overflow(p), false);
          assert.deepEqual(errors, []);
          await ctx.close();
          console.log(
            `PASS NHL Prop Finder default, Prop Finder link/history and shots coverage ${width}px ${access ? "member" : "no access"}`,
          );
          continue;
        }
        const cards = p.locator(".nr-card");
        await cards.first().waitFor();
        assert.ok(homeReads >= 1);
        const card = (name) => cards.filter({ hasText: name });
        if (access) {
          const alpha = card("Fixture Alpha").locator(".nr-sog");
          await alpha.waitFor();
          const a = await alpha.innerText();
          assert.match(a, /VQ projects\s*3\.\d/);
          // The projected shots appear once on the card, in the comparison.
          assert.match(
            await card("Fixture Alpha").locator(".nr-proj").innerText(),
            /min expected ice time/,
          );
          assert.match(a, /FanDuel line\s*3\.5/);
          assert.match(a, /O -115 · U -105/);
          const b = await card("Fixture Bravo").locator(".nr-sog").innerText();
          assert.doesNotMatch(b, /VQ projects/);
          assert.match(b, /FanDuel line\s*1\.5/);
          assert.equal(
            await card("Fixture Charlie").locator(".nr-sog").count(),
            0,
          );
          // Same-name skaters: a valid pair, but no line and no projection on that card.
          const delta = card("Fixture Delta");
          await delta.first().waitFor();
          assert.equal(await delta.count(), 1);
          assert.equal(await delta.locator(".nr-sog").count(), 0);
          assert.equal(await delta.locator(".nr-proj").count(), 0);
          await p.getByText(/is not a signal/).waitFor();
        } else {
          assert.equal(await p.locator(".nr-sog").count(), 0);
          assert.equal(await p.getByText(/is not a signal/).count(), 0);
        }
        assert.equal(await overflow(p), false);
        assert.deepEqual(errors, []);
        if (shots && access && route === "/nhl/scorers") {
          await p.locator(".nr").scrollIntoViewIfNeeded();
          await p
            .locator(".nr")
            .screenshot({ path: `${shots}/nhl-shots-line-${width}.png` });
        }
        await ctx.close();
        console.log(
          `PASS NHL shots line ${route} ${width}px ${access ? "member" : "no access"}: ` +
            (access
              ? "projection beside line, line alone, nothing without a line, same-name skaters show neither, footnote"
              : "no line and no footnote"),
        );
      }
} finally {
  await browser.close();
}
