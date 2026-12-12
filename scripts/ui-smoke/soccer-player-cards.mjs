// Soccer player cards: headshot where ESPN has one, club crest otherwise, initials when the player's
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
const page = (access) => ({
  version: 1,
  sport: "soccer",
  access,
  games: [game],
  markets: [],
  facts: [],
});
const unknown = "Fixture Unknown Striker";
const quotes = [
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
          await first.locator(".sr-shots").innerText(),
          /1\+[\s\S]*BetRivers[\s\S]*-160/,
        );
        assert.match(
          await first.locator(".nr-face img").getAttribute("src"),
          new RegExp(`/headshots/soccer/players/full/${photoId}\\.png$`),
        );
        const second = cards.nth(1);
        assert.match(await second.innerText(), new RegExp(noPhoto));
        assert.equal(await second.locator(".nr-face").count(), 0);
        assert.match(
          await second.locator(".sr-crest img").getAttribute("src"),
          new RegExp(`/teamlogos/soccer/500/${awayClub}\\.png$`),
        );
        const third = cards.nth(2);
        assert.match(await third.innerText(), new RegExp(unknown));
        assert.equal(await third.locator("img").count(), 0);
        assert.equal(await third.locator(".sr-crest > span").innerText(), "FS");
        await p.getByText(/Player photos and club crests: ESPN/).waitFor();
        assert.ok(quoteReads >= 1);
      } else {
        assert.equal(await cards.count(), 0);
        assert.equal(quoteReads, 0, "no price read without access");
      }
      assert.equal(await overflow(p), false);
      assert.deepEqual(errors, []);
      if (shots && access) {
        await p.locator(".sr").scrollIntoViewIfNeeded();
        await p
          .locator(".sr")
          .screenshot({ path: `${shots}/soccer-player-cards-${width}.png` });
      }
      await ctx.close();
      console.log(
        `PASS soccer player cards ${width}px ${access ? "member" : "no access"}: ` +
          (access
            ? "best price across books, shots line, headshot, crest fallback, initials when club unknown"
            : "no cards and no price read"),
      );
    }
} finally {
  await browser.close();
}
