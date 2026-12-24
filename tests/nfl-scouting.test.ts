import test from "node:test";
import assert from "node:assert/strict";
import { readWeather, weatherRisk } from "../src/lib/nfl-weather";
import { forecastPayload } from "../scripts/research-board/weather";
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

test("opportunity trend requires two complete same-team windows and excludes duplicates", () => {
  const earlier = Array.from({length:5},(_,j)=>({
    ...rows[rows.length-1], week:String(j+6), targets:"4",
  }));
  const full = [...rows,...earlier];
  const s = scoutFactory(full,[],new Map(),now)(leg);
  assert.deepEqual(s.opportunity,{metric:"targets",recentSample:5,previousSample:5,previousAverage:4,change:3});
  assert.match(s.notes.join(" "), /previous five 4 vs recent five 7/);
  for(const bad of [
    [...rows,...earlier.map((r,i)=>i===0?{...r,team:"NYJ"}:r)],
    [...rows,...earlier.map((r,i)=>i===0?{...r,targets:""}:r)],
    [...full,earlier[0]],
  ]) {
    const result = scoutFactory(bad,[],new Map(),now)(leg);
    assert.equal(result.opportunity.change,null);
    assert.match(result.notes.join(" "), /Opportunity trend unavailable/);
  }
});
