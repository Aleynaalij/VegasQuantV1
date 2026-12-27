// Forecasts are stadium-grid predictions, never observations of the playing field.
export type WeatherPeriod = {
  startTime: string;
  endTime: string;
  temperature: number;
  temperatureUnit: string;
  windSpeed: string;
  windDirection?: string;
  shortForecast: string;
  probabilityOfPrecipitation?: { value?: number | null };
};
export type WeatherRead = {
  state: "forecast" | "stale" | "missing" | "indoor";
  source?: string;
  issuedAt?: string;
  period?: WeatherPeriod;
  periods?: WeatherPeriod[];
  note: string;
};
export const weatherSource = (url: unknown): url is string =>
  typeof url === "string" &&
  /^https:\/\/api\.weather\.gov\/gridpoints\/[A-Z]{3}\/\d+,\d+\/forecast\/hourly$/.test(
    url,
  );
const time = (s: unknown) => (typeof s === "string" ? Date.parse(s) : NaN);
export const WEATHER_TTL = 6 * 3600000;
/** NWS's last forecaster edit (updateTime) may lag its regenerated product by most of a day. */
export const WEATHER_EDIT_MAX = 24 * 3600000;
export function weatherPeriod(raw: unknown): WeatherPeriod | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as WeatherPeriod;
  return Number.isFinite(time(p.startTime)) &&
    time(p.endTime) > time(p.startTime) &&
    Number.isFinite(p.temperature) &&
    ["F", "C"].includes(p.temperatureUnit) &&
    typeof p.windSpeed === "string" &&
    /^\d+(?: to \d+)? mph$/.test(p.windSpeed) &&
    typeof p.shortForecast === "string" &&
    p.shortForecast.trim()
    ? p
    : null;
}
export function readWeather(
  game: { id: string; kickoff: string; roof?: string | null; venue?: string },
  rows: {
    game_id: string;
    kind: string;
    recorded_at: string;
    observed_at: string | null;
    source?: string;
    payload: unknown;
  }[],
  now: number,
): WeatherRead {
  if (/^(indoor|dome)$/i.test(game.roof || ""))
    return {
      state: "indoor",
      note: "Listed indoor venue; field conditions and roof changes are not inferred.",
    };
  if (!/^outdoor$/i.test(game.roof || ""))
    return {
      state: "missing",
      note: "Roof or outdoor exposure is not confirmed.",
    };
  const kickoff = time(game.kickoff),
    cutoff = Math.min(now, kickoff);
  const latest = rows
    .filter(
      (r) =>
        r.game_id === game.id &&
        r.kind === "weather" &&
        weatherSource(r.source) &&
        time(r.recorded_at) <= cutoff,
    )
    .sort((a, b) => time(b.recorded_at) - time(a.recorded_at))[0];
  if (!latest)
    return {
      state: "missing",
      note: "No verified kickoff forecast available.",
    };
  const p = latest.payload as {
    kickoff?: string;
    venue?: string;
    forecast_issued_at?: string;
    forecast_generated_at?: string;
    forecast?: unknown;
    periods?: unknown[];
  } | null;
  const period = weatherPeriod(p?.forecast);
  const issued = time(p?.forecast_issued_at);
  const generated = p?.forecast_generated_at ? time(p.forecast_generated_at) : issued;
  if (
    !p ||
    time(p.kickoff) !== kickoff ||
    p.venue !== game.venue ||
    !period ||
    time(period.startTime) > kickoff ||
    time(period.endTime) <= kickoff ||
    time(latest.observed_at) !== issued ||
    !(issued <= generated && generated <= time(latest.recorded_at) && generated <= cutoff)
  )
    return {
      state: "missing",
      note: "Latest forecast does not match the confirmed kickoff.",
    };
  const stale =
    cutoff - generated > WEATHER_TTL ||
    cutoff - issued > WEATHER_EDIT_MAX ||
    cutoff - time(latest.recorded_at) > WEATHER_TTL;
  return {
    state: stale ? "stale" : "forecast",
    source: latest.source,
    issuedAt: p.forecast_issued_at,
    period,
    periods: (Array.isArray(p.periods) ? p.periods : []).flatMap((v) => {
      const x = weatherPeriod(v);
      return x &&
        time(x.endTime) > kickoff &&
        time(x.startTime) < kickoff + 4 * 3600000
        ? [x]
        : [];
    }),
    note: stale
      ? "Older forecast; do not use as current conditions."
      : "NWS stadium-grid forecast, not observed field conditions; gusts and roof state may differ.",
  };
}
export function weatherText(w: WeatherRead) {
  if (!w.period) return w.note;
  const p = w.period,
    rain = p.probabilityOfPrecipitation?.value;
  return `${p.temperature}°${p.temperatureUnit} · ${p.shortForecast} · wind ${p.windSpeed}${Number.isFinite(rain) && rain! >= 0 && rain! <= 100 ? ` · ${rain}% precipitation` : ""}`;
}
export function weatherRisk(w: WeatherRead): boolean {
  if (w.state !== "forecast" || !w.period) return false;
  return [w.period, ...(w.periods || [])].some(
    (p) =>
      /rain|snow|thunder|sleet|freezing/i.test(p.shortForecast) ||
      Math.max(...(p.windSpeed.match(/\d+/g) || []).map(Number)) >= 20,
  );
}

/** Exposure is a descriptive forecast flag, not a model adjustment. Only overlapping
 * kickoff-to-four-hour periods are eligible. Stale forecasts never get current flags. */
export function weatherBriefing(w: WeatherRead, kickoff: string) {
  const start = time(kickoff),
    end = start + 4 * 3600000;
  if (w.state !== "forecast" || !w.period || !Number.isFinite(start))
    return {
      periods: [] as WeatherPeriod[],
      signals: [] as string[],
      complete: false,
    };
  const periods = [
    ...new Map(
      [w.period, ...(w.periods || [])]
        .filter((p) => time(p.endTime) > start && time(p.startTime) < end)
        .map((p) => [p.startTime, p]),
    ).values(),
  ].sort((a, b) => time(a.startTime) - time(b.startTime));
  const signals: string[] = [];
  if (
    periods.some(
      (p) => Math.max(...(p.windSpeed.match(/\d+/g) || []).map(Number)) >= 20,
    )
  )
    signals.push("Forecast wind range reaches 20 mph");
  if (
    periods.some((p) =>
      /rain|snow|thunder|sleet|freezing/i.test(p.shortForecast),
    )
  )
    signals.push("Precipitation or storm wording");
  let covered = start;
  for (const p of periods) {
    if (time(p.startTime) > covered) break;
    covered = Math.max(covered, time(p.endTime));
  }
  return { periods, signals, complete: covered >= end };
}

export type Sky = "storm" | "snow" | "rain" | "fog" | "partly" | "sun" | "cloud";
/** The icon for an NWS short forecast, most severe wording first. */
export function weatherSky(short: string): Sky {
  if (/thunder/i.test(short)) return "storm";
  if (/snow|sleet|flurr|freezing|ice/i.test(short)) return "snow";
  if (/rain|shower|drizzle/i.test(short)) return "rain";
  if (/fog|haze|smoke/i.test(short)) return "fog";
  if (/partly|mostly sunny|mostly clear/i.test(short)) return "partly";
  if (/sunny|clear/i.test(short)) return "sun";
  return "cloud";
}
/** Chance of precipitation, only when NWS gives a valid percentage. */
export function rainChance(p: WeatherPeriod): number | null {
  const v = p.probabilityOfPrecipitation?.value;
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100 ? v : null;
}
/** Plain warnings for the tile, worded from what the kickoff-window forecast says (snow is not rain). */
export function weatherFlags(brief: { periods: WeatherPeriod[]; signals: string[] }): string[] {
  const skies = new Set(brief.periods.map((p) => weatherSky(p.shortForecast)));
  const wet = [
    skies.has("snow") && "snow or ice",
    skies.has("rain") && "rain",
    skies.has("storm") && "storms",
  ].filter((x): x is string => !!x);
  const windy = brief.signals.some((x) => /wind/i.test(x));
  const precip = brief.signals.some((x) => !/wind/i.test(x));
  return [
    ...(windy ? ["Wind up to 20+ mph"] : []),
    ...(precip
      ? [wet.length ? `${wet.join(", ").replace(/^./, (c) => c.toUpperCase())} in the forecast` : "Precipitation in the forecast"]
      : []),
  ];
}
