import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  WEATHER_EDIT_MAX,
  WEATHER_TTL,
  weatherPeriod,
  weatherSource,
} from "../../src/lib/nfl-weather";
// Previously collected NWS grids, verified against stored game venue and source. No city-centre
// substitutes or guesses for an unlisted/relocated stadium. Extend only with verified mapping.
export const VENUES: Record<string, string> = {
  "Bank of America Stadium": "GSP/118,65",
  "Empower Field at Mile High": "BOU/62,62",
  "Lincoln Financial Field": "PHI/50,76",
  "Lumen Field": "SEW/125,67",
  "M&T Bank Stadium": "LWX/109,90",
  "MetLife Stadium": "OKX/30,46",
  "Nissan Stadium": "OHX/50,57",
  "Soldier Field": "LOT/76,72",
  // Dec 27: from api.weather.gov/points at each stadium's coordinates; the same lookup returns
  // the existing M&T Bank (LWX/109,90) and MetLife (OKX/30,46) grids exactly. SoFi stays
  // unmapped: its canopy roof makes a grid forecast misleading.
  "Acrisure Stadium": "PBZ/77,66",
  "Arrowhead Stadium": "EAX/47,48",
  "EverBank Stadium": "JAX/66,64",
  "Gillette Stadium": "BOX/67,88",
  "Hard Rock Stadium": "MFL/107,58",
  "Highmark Stadium": "BUF/39,42",
  "Huntington Bank Field": "CLE/83,65",
  "Lambeau Field": "GRB/78,31",
  "Levi's Stadium": "MTR/97,86",
  "Northwest Stadium": "LWX/102,73",
  "Paycor Stadium": "ILN/35,38",
  "Raymond James Stadium": "TBW/69,99",
};
export function forecastPayload(
  game: { id: string; kickoff: string; venue: string },
  raw: any,
  at: number,
) {
  const kickoff = Date.parse(game.kickoff),
    p = raw?.properties;
  // NWS regenerates the hourly product continually (generatedAt) but only bumps updateTime when a
  // forecaster edits the grid, which can sit for most of a quiet day. The product must be freshly
  // generated; its last edit may be up to a day old and is stored as-is.
  const issued = Date.parse(p?.updateTime || "");
  const generated = p?.generatedAt ? Date.parse(p.generatedAt) : issued;
  if (
    !(
      kickoff > at &&
      issued <= at &&
      generated <= at &&
      issued <= generated &&
      at - generated <= WEATHER_TTL &&
      at - issued <= WEATHER_EDIT_MAX
    ) ||
    !Array.isArray(p?.periods)
  )
    return null;
  const periods = p.periods.map(weatherPeriod).filter(Boolean);
  const forecast = periods.find(
    (x: any) =>
      Date.parse(x.startTime) <= kickoff && Date.parse(x.endTime) > kickoff,
  );
  if (!forecast) return null;
  return {
    type: "NFL_KICKOFF_FORECAST_V1",
    game_id: game.id,
    kickoff: game.kickoff,
    venue: game.venue,
    forecast_issued_at: p.updateTime,
    ...(p.generatedAt ? { forecast_generated_at: p.generatedAt } : {}),
    forecast,
    periods: periods.filter(
      (x: any) =>
        Date.parse(x.endTime) > kickoff &&
        Date.parse(x.startTime) < kickoff + 4 * 3600000,
    ),
    limitations:
      "NWS stadium-grid forecast; not field observations or a numerical performance adjustment.",
  };
}
export async function collectWeather(
  db: SupabaseClient,
  games: { id: string; kickoff: string; venue: string; roof?: string | null }[],
  at: number,
  dry: boolean,
) {
  const upcoming = games.filter(
    (g) =>
      Date.parse(g.kickoff) > at &&
      Date.parse(g.kickoff) <= at + 36 * 3600000 &&
      !/^(indoor|dome)$/i.test(g.roof || ""),
  );
  let covered = 0,
    failed = 0,
    unmapped = 0;
  const observations = [];
  for (const g of upcoming) {
    const grid = VENUES[g.venue];
    if (!grid || !/^outdoor$/i.test(g.roof || "")) {
      unmapped++;
      continue;
    }
    const source = `https://api.weather.gov/gridpoints/${grid}/forecast/hourly`;
    if (!weatherSource(source)) {
      unmapped++;
      continue;
    }
    try {
      const r = await fetch(source, {
        headers: {
          "User-Agent": "VegasQuant/1.0 (vegasquant.app)",
          Accept: "application/geo+json",
        },
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) throw Error("NWS unavailable");
      const payload = forecastPayload(g, await r.json(), Date.now());
      if (!payload) throw Error("No current kickoff period");
      covered++;
      observations.push({
        game_id: g.id,
        kind: "weather",
        source,
        observed_at: payload.forecast_issued_at,
        fingerprint: createHash("sha256")
          .update(JSON.stringify([g.id, source, payload]))
          .digest("hex"),
        payload,
      });
    } catch {
      failed++;
    }
  }
  if (!dry) {
    const r = await db.rpc("ingest_source", {
      p: {
        provider: "NWS NFL kickoff forecast",
        status: failed || unmapped ? "partial" : "ok",
        observations,
        details: { games: upcoming.length, covered, failed, unmapped },
      },
    });
    if (r.error) throw Error("Weather observation ingestion failed");
  }
  return {
    weather_covered: covered,
    weather_failed: failed,
    weather_unmapped: unmapped,
  };
}
