import { REPLAY_SCHEMA, type ReplayFile } from "./historical-replay";
import type { SimEvent } from "./contract";

/**
 * nflverse play-by-play → replay file (REPLAY-001). Pure: no network, no clock. Every play,
 * player, yard and score comes from the source row; nothing is filled in or repaired. Rows the
 * converter can't place (a clock or score that runs backwards, a final that doesn't match the
 * source) fail the whole game rather than being smoothed over.
 *
 * Play wording is generated from the fields by the renderer (playText). The source's own play
 * description (`desc`) is not copied.
 *
 * Credit is required by the license: "Play-by-play data: nflverse (CC BY 4.0)".
 */
export const NFLVERSE = {
  provider: "nflverse",
  license: "CC BY 4.0",
  home: "https://github.com/nflverse/nflverse-data",
  licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
} as const;

export const nflversePbpUrl = (season: number) =>
  `https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_${season}.csv.gz`;

/** The nflverse game id: `{season}_{week:02}_{AWAY}_{HOME}`. */
export const NFLVERSE_GAME_ID = /^(\d{4})_(\d{2})_([A-Z]{2,3})_([A-Z]{2,3})$/;

export type PbpRow = Record<string, string>;
type Team = { id: string; abbr: string; name: string };
export type ConvertInput = {
  gameId: string;
  rows: PbpRow[];
  teams: { home: Team; away: Team };
  kickoff: string;
  source: { url: string; retrieved_at: string; content_hash: string };
};
export type ConvertResult =
  | { ok: true; file: ReplayFile; skipped: number }
  | { ok: false; errors: string[] };

const num = (v: string | undefined) => {
  if (v == null || v === "" || v === "NA") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const flag = (v: string | undefined) => v === "1" || v === "1.0" || v === "TRUE";
const clamp = (x: number) => Math.max(0, Math.min(100, x));

type Side = "home" | "away";
const ROLES = [
  ["passer", "passer"],
  ["rusher", "rusher"],
  ["receiver", "target"],
  ["kicker", "kicker"],
  ["punter", "kicker"],
  ["kickoff_returner", "returner"],
  ["punt_returner", "returner"],
] as const;

/** Rows that are bookkeeping rather than plays. */
function isMarker(row: PbpRow) {
  const d = row.desc ?? "";
  return (
    flag(row.play_deleted) ||
    flag(row.aborted_play) && !row.play_type ||
    d === "GAME" ||
    /^Two-Minute Warning/i.test(d) ||
    /^END GAME/.test(d)
  );
}

function playType(row: PbpRow): SimEvent["play_type"] | null {
  const t = row.play_type;
  const desc = row.desc ?? "";
  if (/^END QUARTER/.test(desc)) return "end_period";
  if (flag(row.timeout) && (!t || t === "no_play") && !flag(row.penalty)) return "timeout";
  if (flag(row.two_point_attempt) && (t === "run" || t === "pass")) return "two_point";
  switch (t) {
    case "kickoff":
      return flag(row.return_touchdown) ? "kick_return_touchdown" : "kickoff";
    case "punt":
      return /BLOCKED/.test(desc) ? "punt_blocked" : "punt";
    case "field_goal":
      return row.field_goal_result === "blocked" ? "blocked_field_goal" : "field_goal";
    case "extra_point":
      return "extra_point";
    case "qb_kneel":
      return "kneel";
    case "qb_spike":
      return "spike";
    case "run":
    case "pass":
      if (flag(row.interception)) return "interception";
      if (flag(row.fumble_lost)) return "fumble_lost";
      if (t === "run") return "run";
      if (flag(row.sack)) return "sack";
      return flag(row.complete_pass) ? "pass_complete" : "pass_incomplete";
    case "no_play":
      return flag(row.penalty) ? "penalty" : null;
    default:
      return null;
  }
}

const isKickoff = (t: SimEvent["play_type"]) => t === "kickoff" || t === "kick_return_touchdown";

export function convertNflverse(input: ConvertInput): ConvertResult {
  const { gameId, teams } = input;
  const m = NFLVERSE_GAME_ID.exec(gameId);
  if (!m) return { ok: false, errors: [`not an nflverse game id: ${gameId}`] };
  const [, , , awayAbbr, homeAbbr] = m;
  const side = (abbr: string | undefined): Side | null =>
    abbr === homeAbbr ? "home" : abbr === awayAbbr ? "away" : null;

  const rows = input.rows.filter((r) => r.game_id === gameId);
  if (!rows.length) return { ok: false, errors: [`no plays for ${gameId}`] };
  const errors: string[] = [];
  const end = rows[rows.length - 1];
  if (!/^END GAME/.test(end.desc ?? ""))
    errors.push("the game isn't over in the source yet (no END GAME row)");
  const finalHome = num(end.home_score);
  const finalAway = num(end.away_score);
  if (finalHome == null || finalAway == null) errors.push("the source has no final score");

  // Keep plays only, in source order.
  let skipped = 0;
  const plays: { row: PbpRow; type: SimEvent["play_type"]; period: number }[] = [];
  for (const row of rows) {
    if (isMarker(row)) {
      skipped++;
      continue;
    }
    const type = playType(row);
    const period = num(row.qtr);
    if (!type || period == null) {
      skipped++;
      continue;
    }
    plays.push({ row, type, period });
  }
  if (!plays.length) errors.push("no plays to show");
  if (errors.length) return { ok: false, errors };

  const events: SimEvent[] = [];
  let score = { home: 0, away: 0 };
  let possession: Side = side(plays[0].row.posteam) ?? "home";
  let lastPeriod = 0;
  let clock = 900;
  for (let i = 0; i < plays.length; i++) {
    const { row, type, period } = plays[i];
    const next = plays[i + 1];
    if (period !== lastPeriod) {
      // Regular-season overtime is 10:00; the first play's own clock says so.
      clock = num(row.quarter_seconds_remaining) ?? 900;
      lastPeriod = period;
    }
    const at = num(row.quarter_seconds_remaining);
    const before = Math.min(clock, at ?? clock, 900);
    const nextAt =
      next && next.period === period ? (num(next.row.quarter_seconds_remaining) ?? before) : 0;
    const after = type === "end_period" ? 0 : Math.min(before, nextAt);
    clock = after;

    const pos = side(row.posteam);
    const timeoutTeam = side(row.timeout_team);
    if (type === "timeout" && timeoutTeam) possession = timeoutTeam;
    // nflverse credits a kickoff to the receiving team; the replay credits it to the kicker.
    else if (pos) possession = isKickoff(type) ? (pos === "home" ? "away" : "home") : pos;
    const spotSide = pos ?? possession;

    const yl = num(row.yardline_100);
    const startX = yl == null ? null : spotSide === "home" ? 100 - yl : yl;
    const gained = num(row.yards_gained) ?? 0;
    const dir = possession === "home" ? 1 : -1;
    const goal = possession === "home" ? 100 : 0;
    let endX: number | null = startX;
    if (startX != null) {
      if (type === "field_goal" || type === "extra_point" || type === "blocked_field_goal") endX = goal;
      else if (
        isKickoff(type) ||
        type === "punt" ||
        type === "punt_blocked" ||
        type === "interception" ||
        type === "fumble_lost"
      ) {
        // The ball ends where the next play starts (after the change of possession).
        const ny = next ? num(next.row.yardline_100) : null;
        const nside = next ? side(next.row.posteam) : null;
        endX =
          ny != null && nside ? (nside === "home" ? 100 - ny : ny) : clamp(startX + dir * gained);
      } else if (type === "pass_incomplete" || type === "timeout" || type === "end_period" || type === "spike")
        endX = startX;
      else if (type === "penalty") endX = clamp(startX + dir * (num(row.penalty_yards) ?? 0) * (side(row.penalty_team) === possession ? -1 : 1));
      else endX = clamp(startX + dir * gained);
    }

    const totalHome = num(row.total_home_score);
    const totalAway = num(row.total_away_score);
    const scoreAfter = {
      home: totalHome ?? score.home,
      away: totalAway ?? score.away,
    };
    if (scoreAfter.home < score.home || scoreAfter.away < score.away) {
      errors.push(`play ${row.play_id}: the source score goes down`);
      break;
    }

    const participants: SimEvent["participants"] = [];
    for (const [col, role] of ROLES) {
      const name = row[`${col}_player_name`];
      const id = row[`${col}_player_id`];
      if (!name || !id || name === "NA" || id === "NA") continue;
      if (participants.some((p) => p.role === role)) continue;
      // Returners play for the other team.
      const team: Side =
        role === "returner" ? (possession === "home" ? "away" : "home") : possession;
      participants.push({ role, player_id: id, name, team });
    }

    const noDown = ["kickoff", "kick_return_touchdown", "extra_point", "two_point", "timeout", "end_period"].includes(type);
    const down = noDown ? null : num(row.down);
    const kick = type === "field_goal" || type === "extra_point" || type === "two_point";
    events.push({
      sequence: events.length,
      period,
      clock_before_s: before,
      clock_after_s: after,
      possession,
      down: down != null && down >= 1 && down <= 4 ? down : null,
      distance: noDown ? null : num(row.ydstogo),
      yardline_100: type === "end_period" || type === "timeout" ? null : yl,
      ball_start_x: type === "end_period" || type === "timeout" ? null : startX,
      ball_end_x: type === "end_period" || type === "timeout" ? null : endX,
      play_type: type,
      yards:
        type === "penalty"
          ? (num(row.penalty_yards) ?? 0)
          : kick || type === "pass_incomplete" || type === "timeout" || type === "end_period"
            ? 0
            : gained,
      first_down: flag(row.first_down),
      touchdown: flag(row.touchdown),
      turnover:
        flag(row.interception) || flag(row.fumble_lost) || type === "punt_blocked" || type === "blocked_field_goal",
      safety: flag(row.safety),
      made: kick
        ? type === "field_goal"
          ? row.field_goal_result === "made"
          : type === "extra_point"
            ? row.extra_point_result === "good"
            : row.two_point_conv_result === "success"
        : null,
      penalty_on: flag(row.penalty) ? side(row.penalty_team) : null,
      participants,
      score_before: { ...score },
      score_after: scoreAfter,
    });
    score = scoreAfter;
  }
  if (errors.length) return { ok: false, errors };

  const last = events[events.length - 1];
  // The source's own final, not ours: if the plays don't add up to it, show nothing.
  if (last.score_after.home !== finalHome || last.score_after.away !== finalAway)
    return {
      ok: false,
      errors: [
        `the plays end ${last.score_after.away}-${last.score_after.home} but the source final is ${finalAway}-${finalHome}`,
      ],
    };

  return {
    ok: true,
    skipped,
    file: {
      schema_version: REPLAY_SCHEMA,
      kind: "source",
      game: {
        game_id: gameId,
        kickoff: input.kickoff,
        teams,
        final: { home: finalHome!, away: finalAway! },
      },
      source: {
        provider: NFLVERSE.provider,
        license: NFLVERSE.license,
        retrieved_at: input.source.retrieved_at,
        url: input.source.url,
        content_hash: input.source.content_hash,
      },
      events,
    },
  };
}

/** Which nflverse game a hub game is: season, ET date and team abbreviations. */
export function nflverseKey(
  abbr: Record<string, string>,
  game: { away: string; home: string; start: string },
): { season: number; date: string; away: string; home: string } | null {
  const away = abbr[game.away];
  const home = abbr[game.home];
  const t = new Date(game.start);
  if (!away || !home || Number.isNaN(t.getTime())) return null;
  // Game dates in nflverse are US Eastern.
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(t);
  const [y, mo] = date.split("-").map(Number);
  // January and February games belong to the season that started the previous fall.
  return { season: mo <= 2 ? y - 1 : y, date, away, home };
}

/**
 * The header plus the lines for one game. nflverse writes one play per line (no field holds a
 * newline), so this skips parsing the other ~30,000 rows of the season.
 */
export function gameLines(csv: string, key: { date: string; away: string; home: string }) {
  const nl = csv.indexOf("\n");
  const header = csv.slice(0, nl);
  const tag = `_${key.away}_${key.home},`;
  const out = [header];
  for (const line of csv.slice(nl + 1).split("\n")) {
    if (!line.includes(tag) || !line.includes(key.date)) continue;
    out.push(line);
  }
  return out.length > 1 ? out.join("\n") : null;
}

export const nflverseRosterUrl = (season: number) =>
  `https://github.com/nflverse/nflverse-data/releases/download/rosters/roster_${season}.csv`;

/** Jersey numbers and ESPN ids from the nflverse season roster, for the players in the plays only. */
export function rosterFor(rows: PbpRow[], events: SimEvent[]) {
  const ids = new Set(events.flatMap((e) => e.participants.map((p) => p.player_id)));
  const out: Record<string, { number: number | null; espn_id: string | null }> = {};
  for (const r of rows) {
    if (!ids.has(r.gsis_id)) continue;
    const n = Number(r.jersey_number);
    out[r.gsis_id] = {
      number: r.jersey_number !== "" && Number.isInteger(n) && n >= 0 && n <= 99 ? n : null,
      espn_id: /^\d{1,12}$/.test(r.espn_id ?? "") ? r.espn_id : null,
    };
  }
  return out;
}
