// Kickoff weather tile (Mike, Dec 27): a small phone-style tile with sky, temperature, wind and
// rain chance; an older forecast and a missing one say so. Synthetic fixtures against the local
// stub app only.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";
assert.equal(new URL(base).hostname, "127.0.0.1", "Run only against the local fixture app");
const out = "artifacts/ui-smoke";
mkdirSync(out, { recursive: true });

const kickoff = "2026-12-27T18:00:00Z";
const at = new Date(Date.parse(kickoff) - 60 * 60000); // an hour before kickoff
const iso = (ms) => new Date(ms).toISOString();
const hour = 3600000;
const game = (id, slug, away, home) => ({
  id, slug, season: 2026, week: 16, kickoff, venue: "Sample Stadium", roof: "Outdoor",
  away_team: away, home_team: home, slot: "Sunday", created_at: kickoff,
});
const games = [
  game("61540d6c-f8d0-4e74-9286-4c83b9e2d401", "cle-bal-weather-fixture", "Cleveland Browns", "Baltimore Ravens"),
  game("61540d6c-f8d0-4e74-9286-4c83b9e2d402", "ne-nyj-weather-fixture", "New England Patriots", "New York Jets"),
  game("61540d6c-f8d0-4e74-9286-4c83b9e2d403", "car-pit-weather-fixture", "Carolina Panthers", "Pittsburgh Steelers"),
];
const period = (h, temp, sky, wind, rain) => ({
  startTime: iso(Date.parse(kickoff) + h * hour), endTime: iso(Date.parse(kickoff) + (h + 1) * hour),
  temperature: temp, temperatureUnit: "F", windSpeed: wind, shortForecast: sky,
  probabilityOfPrecipitation: { value: rain },
});
// Current: NWS last edited it 10 hours ago but regenerated it 15 minutes ago (the MetLife case).
const weather = (g, { edited, generated, fetched }) => {
  const periods = [period(0, 44, "Cloudy", "3 mph", 5), period(1, 45, "Mostly Cloudy", "5 mph", 5),
    period(2, 45, "Chance Rain Showers", "5 to 10 mph", 30), period(3, 43, "Rain Showers", "10 mph", 60)];
  return {
    game_id: g.id, kind: "weather", source: "https://api.weather.gov/gridpoints/LWX/109,90/forecast/hourly",
    recorded_at: iso(fetched), observed_at: iso(edited),
    payload: { type: "NFL_KICKOFF_FORECAST_V1", game_id: g.id, kickoff, venue: g.venue,
      forecast_issued_at: iso(edited), forecast_generated_at: iso(generated), forecast: periods[0], periods },
  };
};
const rows = [
  weather(games[0], { edited: at - 10 * hour, generated: at - 0.25 * hour, fetched: at - 0.2 * hour }),
  // Older: fetched over six hours ago.
  weather(games[1], { edited: at - 9 * hour, generated: at - 8 * hour, fetched: at - 7.9 * hour }),
];

const browser = await chromium.launch(process.env.PLAYWRIGHT_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE } : {});
try {
  for (const width of [390, 1440]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce", serviceWorkers: "block" });
    // The stub's synthetic member session, as in nfl-game.mjs: weather rows are member reads.
    await ctx.addInitScript(() => {
      sessionStorage.setItem("vq-prompt-shown", "fixture");
      localStorage.setItem("sb-127-auth-token", JSON.stringify({
        access_token: "smoke", refresh_token: "smoke", token_type: "bearer", expires_in: 86400,
        expires_at: Math.floor(Date.now() / 1000) + 86400,
        user: { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated",
          app_metadata: {}, user_metadata: { vq_welcome_version: 1 } },
      }));
    });
    const page = await ctx.newPage();
    await page.clock.setFixedTime(at);
    await page.route("**/rest/v1/rpc/desk_data*", async (route) => {
      const response = await route.fetch();
      const data = await response.json();
      await route.fulfill({ response, json: { ...data, games } });
    });
    await page.route("**/rest/v1/source_observations*", (route) =>
      route.fulfill({ json: new URL(route.request().url()).searchParams.toString().includes("weather") ? rows : [] }),
    );
    const tile = page.locator('section[aria-label="Kickoff weather"]').first();
    const open = async (slug) => {
      await page.goto(`${base}/nfl?tab=games&game=${slug}`, { waitUntil: "domcontentloaded" });
      await tile.waitFor({ timeout: 20000 });
      await page.waitForTimeout(500);
      return (await tile.innerText()).replace(/\s+/g, " ");
    };

    let text = await open(games[0].slug);
    assert.match(text, /44°/, `${width}: temperature`);
    assert.match(text, /Cloudy/, `${width}: sky`);
    assert.match(text, /3 mph/, `${width}: wind`);
    assert.match(text, /5%/, `${width}: rain chance`);
    assert.match(text, /Rain in the forecast/, `${width}: flag names the forecast's own precipitation`);
    assert.doesNotMatch(text, /Older forecast|Unavailable/, `${width}: current forecast carries no warning badge`);
    assert.match(text, /Stadium forecast, not field conditions · NWS/, `${width}: source stays visible`);
    assert.equal(await tile.locator("svg").first().isVisible(), true, `${width}: sky icon`);
    const box = await tile.boundingBox();
    assert.ok(box.height <= 300 && box.width <= 362, `${width}: tile stays small (${Math.round(box.width)}x${Math.round(box.height)})`);
    await tile.scrollIntoViewIfNeeded();
    await tile.screenshot({ path: `${out}/nfl-weather-tile-${width}.png` });

    text = await open(games[1].slug);
    assert.match(text, /Older forecast/, `${width}: older forecast is labelled`);
    assert.match(text, /not current conditions/, `${width}: older forecast warns`);

    text = await open(games[2].slug);
    assert.match(text, /Unavailable/, `${width}: missing forecast is labelled`);
    assert.doesNotMatch(text, /°/, `${width}: no temperature without a forecast`);

    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${width}: no overflow`);
    console.log(`ok NFL weather tile @${width}: current (old edit, fresh product), older and missing read differently; ${Math.round(box.width)}x${Math.round(box.height)}`);
    await ctx.close();
  }
} finally {
  await browser.close();
}
