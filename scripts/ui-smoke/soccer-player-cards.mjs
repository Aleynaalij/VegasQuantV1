// Soccer player cards: headshot where ESPN has one, original club emblem otherwise, initials when the player's
// club is unknown. Prices are synthetic; player names and clubs come from the shipped ESPN roster
// registry so identity matching runs for real. ESPN images are replaced by labelled placeholders
// (the test sandbox cannot reach ESPN). Needs stub.mjs on :54321 and the app on UI_SMOKE_URL.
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
const registry = JSON.parse(
  fs.readFileSync("src/lib/soccer-portraits.json", "utf8"),
);
// One player with an ESPN headshot at one club, one without a headshot at another club.
const unique = Object.entries(registry.players).filter(
  ([, v]) => v.length === 1,
);
const [withPhoto, [[photoId, homeClub]]] = unique.find(
  ([, [[, , p]]]) => p === 1,
);
const [noPhoto, [[, awayClub]]] = unique.find(
  ([, [[, club, p]]]) => p === 0 && club !== homeClub,
);
const team = (id) => ({
  id: `soccer:espn:${id}`,
  provider_id: id,
  name: registry.clubs[id],
  short_name: registry.clubs[id],
  abbreviation: registry.clubs[id],
});
const now = Date.now();
const iso = (m) => new Date(now + m * 60_000).toISOString();
const game = {
  id: "fixture-soccer-1",
  sport: "soccer",
  provider_id: "1",
  slug: "fixture-soccer-1",
  home: team(homeClub),
  away: team(awayClub),
  start_time: iso(20 * 60),
  start_time_tbd: false,
  season: 2026,
  season_type: 1,
  venue: "Fixture Ground",
  neutral_site: false,
  status: "STATUS_SCHEDULED",
  completed: false,
  away_score: null,
  home_score: null,
  source: {
    url: "https://fixture.example",
    sha256: "x",
    retrieved_at: iso(-60),
  },
  updated_at: iso(-60),
};
// FanDuel's match snapshot is two hours old (its rows expired long ago): it still competes, and
// loses to the other books below.
const fanduel = ["home", "draw", "away"].map((side, i) => ({
  id: "fd-" + side,
  game_id: game.id,
  sport: "soccer",
  book: "FanDuel",
  market: "h2h",
  period: "full_game",
  selection: side,
  player: null,
  athlete_id: null,
  side,
  direction: null,
  line: null,
  odds: [180, 240, 110][i],
  observed_at: iso(-120),
  expires_at: iso(-90),
  settlement: "regulation_90",
  settlement_note: "",
  source: game.source,
}));
const page = (access) => ({
  version: 1,
  sport: "soccer",
  access,
  games: [game],
  markets: access ? fanduel : [],
  facts: [],
});
const unknown = "Fixture Unknown Striker";
const line = (book, market, outcomes) => ({
  game_id: game.id,
  observed_at: iso(-45),
  payload: { book, market, outcomes },
});
const quotes = [
  line("DraftKings", "h2h", [
    { name: "home", price: 200 },
    { name: "draw", price: 250 },
    { name: "away", price: 120 },
  ]),
  line("BetMGM", "h2h", [
    { name: "home", price: 190 },
    { name: "draw", price: 270 },
    { name: "away", price: 115 },
  ]),
  line("DraftKings", "totals", [
    { name: "Over", point: 2.5, price: -135 },
    { name: "Under", point: 2.5, price: 105 },
  ]),
  line("BetMGM", "totals", [
    { name: "Over", point: 2.5, price: -140 },
    { name: "Under", point: 2.5, price: 100 },
  ]),
  {
    game_id: game.id,
    observed_at: iso(-30),
    payload: {
      book: "BetMGM",
      market: "player_goal_scorer_anytime",
      outcomes: [
        { name: "Yes", description: withPhoto, price: 150 },
        { name: "Yes", description: noPhoto, price: 210 },
        { name: "Yes", description: unknown, price: 320 },
      ],
    },
  },
  {
    game_id: game.id,
    observed_at: iso(-25),
    payload: {
      book: "Caesars",
      market: "player_goal_scorer_anytime",
      outcomes: [{ name: "Yes", description: withPhoto, price: 140 }],
    },
  },
  {
    game_id: game.id,
    observed_at: iso(-25),
    payload: {
      book: "BetRivers",
      market: "player_shots_on_target",
      outcomes: [
        { name: "Over", description: withPhoto, point: 0.5, price: -160 },
        { name: "Over", description: withPhoto, point: 1.5, price: 220 },
      ],
    },
  },
  {
    game_id: game.id,
    observed_at: iso(-25),
    payload: {
      book: "Caesars",
      market: "player_assists",
      outcomes: [{ name: "Over", description: withPhoto, point: 0.5, price: 270 }],
    },
  },
  {
    game_id: game.id,
    observed_at: iso(-5),
    payload: {
      book: "FanDuel",
      market: "goal_or_assist",
      outcomes: [{ name: "Yes", description: withPhoto, price: 115, provider_updated_at: iso(-6) }],
    },
  },
];
const svg = (label, fill) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="${fill}"/><text x="100" y="110" font-size="22" text-anchor="middle" fill="#fff" font-family="sans-serif">${label}</text></svg>`;
const overflow = (p) =>
  p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
try {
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
      const images = [];
      await ctx.route("https://a.espncdn.com/**", (r) => {
        const url = r.request().url();
        images.push(url);
        return r.fulfill({
          contentType: "image/svg+xml",
          body: url.includes("/headshots/")
            ? svg("PHOTO", "#4b5563")
            : svg("CREST", "#1f6f4a"),
        });
      });
      await ctx.route("**/rest/v1/rpc/frank_anniversary", (r) =>
        r.fulfill({ json: { state: "hidden" } }),
      );
      await ctx.route("**/rest/v1/rpc/sports_home", (r) =>
        r.fulfill({ json: page(access) }),
      );
      await ctx.route("**/rest/v1/rpc/membership_status", (r) =>
        r.fulfill({ json: { allowed: access } }),
      );
      // The player desk must remain usable when independent research is unavailable.
      // Keep the synthetic session local, just like the sports_home and quotes fixtures.
      let researchReads = 0;
      await ctx.route("**/api/soccer/research", (r) => {
        researchReads++;
        return r.fulfill({ status: 503, json: [] });
      });
      let historyReads = 0;
      await ctx.route("**/rest/v1/rpc/epl_player_form*", r => {
        historyReads++;
        return r.fulfill({json:Array.from({length:5},(_,i)=>({
          event:String(400000+i),date:iso(-1440*(i+1)),opponent:"Sample United",club:homeClub,
          players:Array.from({length:11},(_,j)=>({id:j?String(99000000+j):photoId,club:homeClub,
            goals:i<2?1:0,assists:0,shots:1,start:true,minutes:90,estimated:true}))
        }))});
      });
      let quoteReads = 0;
      await ctx.route("**/rest/v1/sports_book_quotes*", (r) => {
        quoteReads++;
        return r.fulfill({ json: quotes });
      });
      const p = await ctx.newPage(),
        errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto(base + "/soccer", { waitUntil: "networkidle" });
      await p.locator(".soccer-match").first().waitFor();
      assert.equal(await p.locator(".epl-report").count(), 0);
      assert.equal(researchReads > 0, access);
      const match = p.locator(".soccer-match").first();
      const badges = match.locator(".soccer-crest");
      await match.scrollIntoViewIfNeeded();
      assert.equal(await badges.count(), 2);
      // Each club wears its original Vegas Quant emblem by ESPN team ID; no club crest is loaded.
      for (const [i, club] of [homeClub, awayClub].entries()) {
        const badge = badges.nth(i).locator("svg.vq-team-badge");
        assert.equal(await badge.getAttribute("data-emblem"), `soccer:espn:${club}`);
        assert.equal(await badges.nth(i).locator("img").count(), 0);
      }
      const motion = () => match.evaluate((el) => getComputedStyle(el).animationName);
      assert.equal(await motion(), "none");
      await p.emulateMedia({ reducedMotion: "no-preference" });
      assert.equal(await motion(), "desk-in");
      await p.emulateMedia({ reducedMotion: "reduce" });
      const cards = p.locator(".sr-card");
      if (access) {
        await cards.first().waitFor();
        assert.equal(await cards.count(), 3);
        // Most likely first, at the best price across books (+150 BetMGM pays more than +140 Caesars).
        const first = cards.nth(0);
        assert.match(
          await first.locator(".nr-head b").innerText(),
          new RegExp(withPhoto),
        );
        assert.match(await first.locator(".nr-pick").innerText(), /\+150/);
        assert.match(await first.innerText(), /BetMGM · best of 2 books/);
        assert.match(
          await first.locator(".sr-shots:not(.sr-assist)").innerText(),
          /1\+[\s\S]*BetRivers[\s\S]*-160/,
        );
        assert.match(
          await first.locator(".nr-face img").getAttribute("src"),
          new RegExp(`/headshots/soccer/players/full/${photoId}\\.png$`),
        );
        const second = cards.nth(1);
        assert.match(await second.innerText(), new RegExp(noPhoto));
        assert.equal(await second.locator(".nr-face").count(), 0);
        // No headshot, club known: original VQ emblem on the existing club-colour backdrop.
        assert.equal(
          await second.locator(".sr-kit svg.vq-team-badge").getAttribute("data-emblem"),
          `soccer:espn:${awayClub}`,
        );
        assert.equal(await second.locator(".sr-kit img").count(), 0);
        assert.equal(
          await second
            .locator(".sr-top")
            .evaluate((e) => e.style.getPropertyValue("--club").trim()),
          registry.colors[awayClub],
        );
        assert.match(
          await second.locator(".sr-kit-name").innerText(),
          new RegExp(noPhoto.trim().split(/\s+/).pop(), "i"),
        );
        const third = cards.nth(2);
        assert.match(await third.innerText(), new RegExp(unknown));
        assert.equal(await third.locator("img").count(), 0);
        assert.equal(await third.locator(".sr-crest > span").innerText(), "FS");
        await p.getByText(/Player photos: ESPN. Club emblems: Vegas Quant/).waitFor();
        assert.ok(quoteReads >= 1);
        // Match lines: the best price per outcome across books, FanDuel's old snapshot included.
        const three = await p.locator(".soccer-three").innerText();
        assert.match(three, /\+200[\s\S]*DraftKings[\s\S]*\+270[\s\S]*BetMGM[\s\S]*\+120[\s\S]*DraftKings/);
        assert.match(await p.locator(".soccer-lines dt").first().innerText(), /Best of 3 books/);
        assert.match(
          await p.locator(".soccer-total").innerText(),
          /Over 2\.5[\s\S]*-135[\s\S]*DraftKings[\s\S]*Under 2\.5[\s\S]*\+105[\s\S]*DraftKings/,
        );
        assert.equal(await p.getByText("No recent quote").count(), 0);
        // Prop rows: photo, original emblem or initials, and the book line on one line.
        assert.equal(historyReads,0);
        await p.locator("details.soccer-props summary").click();
        const form=p.locator(".soccer-prop-list").first().getByRole("button",{name:/L5 · 2\/5 hit/}).first();
        await form.click();
        assert.equal(await p.locator(".epl-player-form tbody tr").count(),5);
        assert.equal(historyReads,1);
        assert.match(await first.locator(".sr-assist").innerText(), /Assists[\s\S]*1\+[\s\S]*Caesars[\s\S]*\+270/);
        assert.match(await p.locator(".soccer-prop-list").filter({ hasText: /Player assists/i }).innerText(), /\+270/);
        const combined = p.locator(".soccer-prop-list").filter({ hasText: /Score or Assist/i });
        assert.match(await combined.innerText(), /FanDuel[\s\S]*\+115/);
        const rows = p.locator(".soccer-prop-list").first().locator("li");
        assert.equal(await rows.count(), 3);
        assert.deepEqual(
          await rows.locator(".sr-avatar").evaluateAll((a) => a.map((e) => e.dataset.kind)),
          ["photo", "emblem", "initials"],
        );
        assert.equal(await rows.nth(1).locator("svg.vq-team-badge").getAttribute("data-emblem"), `soccer:espn:${awayClub}`);
        assert.equal(await rows.nth(1).locator("img").count(), 0);
        assert.equal(await rows.nth(2).locator("svg[data-emblem]").count(), 0);
        // An image failure is a local mounted fallback, not a remote crest lookup.
        await first.locator(".nr-face img").dispatchEvent("error");
        await first.locator(".sr-kit svg.vq-team-badge").waitFor();
        assert.equal(await first.locator(".sr-kit svg").getAttribute("data-emblem"), `soccer:espn:${homeClub}`);
        await rows.nth(0).locator(".sr-avatar img").dispatchEvent("error");
        await rows.nth(0).locator(".sr-avatar[data-kind='emblem'] svg").waitFor();
        assert.equal(await rows.nth(0).locator("svg").getAttribute("data-emblem"), `soccer:espn:${homeClub}`);
        const research = p.locator("#soccer-research");
        const researchSearch = research.getByRole("searchbox");
        await researchSearch.fill(noPhoto);
        const researchKnown = research.locator(".rd-rail button").filter({ hasText: noPhoto }).first();
        await researchKnown.locator(".rd-face svg.vq-team-badge").waitFor();
        assert.equal(await researchKnown.locator(".rd-face svg").getAttribute("data-emblem"), `soccer:espn:${awayClub}`);
        assert.equal(await researchKnown.locator(".rd-face img").count(), 0);
        await researchSearch.fill(unknown);
        const researchUnknown = research.locator(".rd-rail button").filter({ hasText: unknown }).first();
        await researchUnknown.locator(".rd-face").waitFor();
        assert.equal(await researchUnknown.locator(".rd-face svg[data-emblem]").count(), 0);
        assert.equal(await researchUnknown.locator(".rd-face img").count(), 0);
        assert.equal(await researchUnknown.locator(".rd-face").innerText(), "FS");
        await researchSearch.fill("");
        assert.equal(images.filter(url => url.includes("/teamlogos/soccer/")).length, 0);
        for (const h of await rows
          .locator(".soccer-prop-who > small")
          .evaluateAll((a) => a.map((e) => e.getBoundingClientRect().height)))
          assert.ok(h < 20, "book, count and time on one line");
      } else {
        assert.equal(await cards.count(), 0);
        assert.equal(await p.locator(".soccer-match dl").count(), 0);
        assert.equal(historyReads,0);
        assert.equal(quoteReads, 0, "no price read without access");
      }
      assert.equal(await overflow(p), false);
      assert.deepEqual(errors, []);
      if (shots && access) {
        await p.locator(".sr").scrollIntoViewIfNeeded();
        await p
          .locator(".sr")
          .screenshot({ path: `${shots}/soccer-player-cards-${width}.png` });
        await p
          .locator(".soccer-match")
          .first()
          .screenshot({ path: `${shots}/soccer-match-${width}.png` });
      }
      // Home carries no soccer section for anyone (the cards are on the soccer desk).
      if (process.env.UI_SMOKE_HOME === "1") {
        await p.goto(base + "/", { waitUntil: "networkidle" });
        // Mike, Dec 28: soccer goal prices live on the soccer desk only, never on Home.
        await p.locator(".hr-board, .h3-section").first().waitFor();
        assert.equal(await p.locator('section[aria-labelledby="h3-soccer-title"]').count(), 0);
        assert.equal(await overflow(p), false);
        assert.deepEqual(errors, []);
      }
      await ctx.close();
      console.log(
        `PASS soccer player cards ${width}px ${access ? "member" : "no access"}: ` +
          (access
            ? "best price across books, shots line, headshot, emblem fallback, initials when club unknown"
            : "no cards and no price read"),
      );
    }
} finally {
  await browser.close();
}
