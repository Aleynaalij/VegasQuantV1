import test from "node:test";
import assert from "node:assert/strict";
import { readWeather, weatherRisk, weatherSource } from "../src/lib/nfl-weather";
import { forecastPayload, VENUES } from "../scripts/research-board/weather";
import { scoutFactory } from "../scripts/research-board/scouting";
import {
  candidate,
  pickBoard,
  type BoardLeg,
} from "../scripts/research-board/select";
import { NFL_ABBR } from "../src/lib/nfl-weekly-cards";

const now = Date.parse("2026-12-24T20:00:00Z");
const kickoff = "2026-12-25T01:15:00Z";
const game = {
  id: "fixture",
  venue: "Lincoln Financial Field",
  roof: "Outdoor",
  kickoff,
  season: 2026,
  week: 16,
  sport: "NFL",
  provider_id: "test",
  home_team: "Philadelphia Eagles",
  away_team: "Houston Texans",
  home_abbreviation: "PHI",
  away_abbreviation: "HOU",
};
const period = {
  startTime: "2026-12-25T01:00:00Z",
  endTime: "2026-12-25T02:00:00Z",
  temperature: 34,
  temperatureUnit: "F",
  shortForecast: "Rain",
  windSpeed: "15 to 25 mph",
};
const issue = "2026-12-24T19:00:00Z";
const source = "https://api.weather.gov/gridpoints/PHI/50,76/forecast/hourly";
const raw = { properties: { updateTime: issue, periods: [period] } };
const payload = forecastPayload(game, raw, now)!;
const obs = {
  game_id: game.id,
  kind: "weather",
  recorded_at: new Date(now).toISOString(),
  observed_at: issue,
  source,
  payload,
};

test("weather requires current issued forecast and exact fixture kickoff", () => {
  const w = readWeather(game, [obs], now);
  assert.equal(w.state, "forecast");
  assert.equal(weatherRisk(w), true);
  assert.equal(
    readWeather({ ...game, kickoff: "2026-12-25T02:15:00Z" }, [obs], now).state,
    "missing",
  );
  assert.equal(
    readWeather({ ...game, id: "wrong" }, [obs], now).state,
    "missing",
  );
  assert.equal(
    readWeather(
      game,
      [{ ...obs, source: "https://invalid.example/forecast" }],
      now,
    ).state,
    "missing",
  );
  assert.equal(readWeather(game, [obs], now + 5.5 * 3600000).state, "stale");
  assert.equal(
    readWeather({ ...game, roof: "Dome" }, [obs], now).state,
    "indoor",
  );
  assert.equal(
    forecastPayload(
      game,
      { properties: { ...raw.properties, updateTime: "2026-12-23T19:00:00Z" } },
      now,
    ),
    null,
  );
  assert.equal(forecastPayload(game, raw, Date.parse(kickoff)), null);
});
const leg: BoardLeg = {
  game,
  player: "Test Receiver",
  metric: "receiving_yards",
  threshold: 25,
  market: "Full game · 25+ receiving yards",
  price: -180,
  observedAt: issue,
  best: null,
  cleared: 5,
  sample: 5,
  median: 35,
  position: "WR",
  edge: 35,
};
const teams = [...new Set(Object.values(NFL_ABBR))];
const rows = teams.flatMap((opp, i) =>
  Array.from({ length: 15 }, (_, j) => ({
    player_id: "def" + i,
    player_display_name: "Other " + i,
    season: "2026",
    week: String(j + 1),
    season_type: "REG",
    position_group: "WR",
    position: "WR",
    team: "NYJ",
    opponent_team: opp,
    receiving_yards: String(i + 20),
    targets: "5",
  })),
);
rows.push(
  ...Array.from({ length: 5 }, (_, j) => ({
    player_id: "test",
    player_display_name: leg.player,
    season: "2026",
    week: String(j + 11),
    season_type: "REG",
    position_group: "WR",
    position: "WR",
    team: "HOU",
    opponent_team: "PHI",
    receiving_yards: "35",
    targets: "7",
  })),
);

test("scouting uses only prior weeks and reports sample and volume separately", () => {
  const weather = new Map([[game.id, readWeather(game, [obs], now)]]);
  const s = scoutFactory(rows, [], weather, now)(leg);
  assert.ok(s.matchup && s.matchup.games === 15);
  assert.equal(s.volume, 7);
  assert.equal(s.comparableSample, 5);
  assert.equal(s.comparableCleared, 5);
  assert.equal(s.availability, null);
  assert.equal(s.risky, true);
  const future = {
    ...rows[rows.length - 1],
    week: "16",
    receiving_yards: "9999",
    targets: "9999",
  };
  assert.deepEqual(scoutFactory([...rows, future], [], weather, now)(leg), s);
  const c = candidate({ ...leg, scouting: s });
  assert.match(c.why, /Availability not confirmed/);
  assert.ok(c.sources.some((x) => x.url === source));
});

test("adverse injury holds exclude candidate, missing inputs remain explicit", () => {
  const injury = {
    game_id: game.id,
    kind: "injury",
    source: "https://example.test/report",
    recorded_at: issue,
    observed_at: issue,
    payload: {
      player: leg.player,
      team: "Houston Texans",
      status: "Questionable",
    },
  };
  const s = scoutFactory(rows, [injury], new Map(), now)(leg);
  assert.equal(s.hold, true);
  assert.equal(pickBoard([{ ...leg, scouting: s }], new Set()).length, 0);
  const missing = scoutFactory([], [], new Map(), now)(leg);
  assert.equal(missing.volume, null);
  assert.equal(missing.weather, "missing");
  assert.equal(missing.comparableSample, 0);
  assert.equal(missing.evidenceCount, 0);
});

test("forecast briefing rejects uncertain roof, mismatched issue and venue; excludes out-of-window signals", async () => {
  const { weatherBriefing } = await import("../src/lib/nfl-weather");
  assert.equal(
    readWeather({ ...game, roof: "Retractable" }, [obs], now).state,
    "missing",
  );
  assert.equal(
    readWeather(game, [{ ...obs, observed_at: "2026-12-24T18:00:00Z" }], now)
      .state,
    "missing",
  );
  assert.equal(
    readWeather(
      game,
      [{ ...obs, payload: { ...payload, venue: "Other" } }],
      now,
    ).state,
    "missing",
  );
  const w = readWeather(game, [obs], now);
  assert.equal(weatherBriefing(w, kickoff).complete, false);
  assert.equal(weatherBriefing(w, kickoff).signals.length, 2);
  assert.equal(
    weatherBriefing({ ...w, state: "stale" }, kickoff).signals.length,
    0,
  );
  const clear = { ...period, shortForecast: "Clear", windSpeed: "5 mph" };
  const unrelated = {
    ...period,
    startTime: "2026-12-25T08:00:00Z",
    endTime: "2026-12-25T09:00:00Z",
  };
  const good = readWeather(
    game,
    [
      {
        ...obs,
        payload: { ...payload, forecast: clear, periods: [unrelated] },
      },
    ],
    now,
  );
  assert.equal(weatherRisk(good), false);
});

test("weather: a freshly generated NWS forecast counts even when its last edit is hours old", () => {
  const hour = 3600000;
  const at = (h: number) => new Date(now - h * hour).toISOString();
  const quiet = { properties: { updateTime: at(10), generatedAt: at(0.2), periods: [period] } };
  const p = forecastPayload(game, quiet, now)!;
  assert.ok(p, "a 10-hour-old edit, regenerated minutes ago, is current");
  assert.equal(p.forecast_issued_at, at(10), "the real edit time is stored, not the regeneration time");
  const w = readWeather(game, [{ ...obs, observed_at: at(10), payload: p }], now);
  assert.equal(w.state, "forecast");
  assert.equal(w.issuedAt, at(10));
  // Limits: a product not regenerated in over 6 hours, or not edited in over a day, is rejected.
  assert.equal(forecastPayload(game, { properties: { ...quiet.properties, generatedAt: at(7) } }, now), null);
  assert.equal(forecastPayload(game, { properties: { ...quiet.properties, updateTime: at(25) } }, now), null);
  // An edit time later than the regeneration time is inconsistent.
  assert.equal(forecastPayload(game, { properties: { ...quiet.properties, updateTime: at(0.1) } }, now), null);
  // A read fetched over 6 hours ago is stale now, whatever its edit time.
  const early = now - 6.5 * hour;
  const old = forecastPayload(game, { properties: { updateTime: at(10), generatedAt: at(6.6), periods: [period] } }, early)!;
  assert.ok(old);
  assert.equal(readWeather(game, [{ ...obs, recorded_at: new Date(early).toISOString(), observed_at: at(10), payload: old }], now).state, "stale");
});

test("weather: every mapped stadium uses a valid NWS hourly grid", () => {
  for (const [venue, grid] of Object.entries(VENUES))
    assert.ok(weatherSource(`https://api.weather.gov/gridpoints/${grid}/forecast/hourly`), venue);
  for (const v of ["Acrisure Stadium", "Arrowhead Stadium", "Hard Rock Stadium", "MetLife Stadium"]) assert.ok(VENUES[v], v);
  assert.equal(VENUES["SoFi Stadium"], undefined);
});

test("weather tile: sky icon from NWS wording, rain chance only when valid", async () => {
  const { weatherSky, rainChance } = await import("../src/lib/nfl-weather");
  assert.equal(weatherSky("Sunny"), "sun");
  assert.equal(weatherSky("Mostly Sunny"), "partly");
  assert.equal(weatherSky("Partly Cloudy"), "partly");
  assert.equal(weatherSky("Cloudy"), "cloud");
  assert.equal(weatherSky("Chance Rain Showers"), "rain");
  assert.equal(weatherSky("Rain And Snow"), "snow");
  assert.equal(weatherSky("Chance Showers And Thunderstorms"), "storm");
  assert.equal(weatherSky("Patchy Fog"), "fog");
  assert.equal(rainChance({ ...period, probabilityOfPrecipitation: { value: 5 } }), 5);
  assert.equal(rainChance({ ...period, probabilityOfPrecipitation: { value: null } }), null);
  assert.equal(rainChance(period), null);
});

test("weather tile flags name the forecast's own precipitation: snow is never called rain", async () => {
  const { weatherFlags } = await import("../src/lib/nfl-weather");
  const at = (shortForecast: string, windSpeed = "5 mph") => ({ ...period, shortForecast, windSpeed });
  const wet = ["Precipitation or storm wording"];
  assert.deepEqual(weatherFlags({ periods: [at("Cloudy"), at("Snow Likely")], signals: wet }), ["Snow or ice in the forecast"]);
  assert.deepEqual(weatherFlags({ periods: [at("Freezing Drizzle")], signals: wet }), ["Snow or ice in the forecast"]);
  assert.deepEqual(weatherFlags({ periods: [at("Rain Showers")], signals: wet }), ["Rain in the forecast"]);
  assert.deepEqual(weatherFlags({ periods: [at("Rain And Snow"), at("Thunderstorms")], signals: wet }), ["Snow or ice, storms in the forecast"]);
  assert.deepEqual(
    weatherFlags({ periods: [at("Sunny", "15 to 25 mph")], signals: ["Forecast wind range reaches 20 mph"] }),
    ["Wind up to 20+ mph"],
  );
  assert.deepEqual(weatherFlags({ periods: [at("Sunny")], signals: [] }), []);
});
