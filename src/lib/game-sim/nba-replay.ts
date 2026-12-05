import { z } from "zod";

/**
 * NBA game replay (REPLAY-003): one finished NBA game, play by play, from hoopR / SportsDataverse
 * play-by-play (CC BY 4.0; collected from ESPN). Pure: no network, no clock. Every play, player,
 * score and shot location comes from the source row. Nothing is filled in or repaired: a game
 * whose plays don't add up to the source's final, or whose clock or score runs backwards, is
 * refused whole.
 *
 * Court coordinates are feet from center court, x along the length (−47…47) and y across the
 * width (−25…25). The home team shoots at the +x basket (the source keeps it that way all game).
 * Play wording is written from the fields; the source's own play text isn't copied.
 */
export const NBA_REPLAY_SCHEMA = "vq-nba-replay/0.1";

export const HOOPR = {
  provider: "hoopR / SportsDataverse",
  license: "CC BY 4.0",
  home: "https://github.com/sportsdataverse/hoopR-nba-data",
} as const;

export const hooprPbpUrl = (season: number) =>
  `https://github.com/sportsdataverse/sportsdataverse-data/releases/download/espn_nba_pbp/play_by_play_${season}.csv`;

/** The season label hoopR uses: the year the season ends (2026–27 → 2027). */
export function nbaSeason(start: string | Date) {
  const t = new Date(start);
  if (Number.isNaN(t.getTime())) return null;
  // US Eastern month: an October tip-off belongs to the season ending next year.
  const [y, m] = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
  })
    .format(t)
    .split("-")
    .map(Number);
  return m >= 8 ? y + 1 : y;
}

export const NBA_KINDS = [
  "shot",
  "free_throw",
  "rebound",
  "turnover",
  "foul",
  "violation",
  "timeout",
  "jump_ball",
  "period_end",
  "other",
] as const;
export const NBA_ROLES = [
  "shooter",
  "assist",
  "block",
  "rebounder",
  "turnover",
  "steal",
  "fouler",
  "player",
] as const;

const side = z.enum(["home", "away"]);
const score = z.object({ home: z.number().int().min(0), away: z.number().int().min(0) });
const team = z.object({ id: z.string().min(1), abbr: z.string().min(1), name: z.string().min(1) });

export const nbaEvent = z.object({
  sequence: z.number().int().min(0),
  period: z.number().int().min(1),
  clock_before_s: z.number().min(0).max(720),
  clock_after_s: z.number().min(0).max(720),
  team: side.nullable(),
  kind: z.enum(NBA_KINDS),
  /** The source's play category, e.g. "Pullup Jump Shot". A label, not a description. */
  label: z.string(),
  made: z.boolean().nullable(),
  /** 2 or 3 for a field goal, 1 for a free throw, null otherwise. */
  value: z.number().int().min(1).max(3).nullable(),
  x: z.number().min(-47).max(47).nullable(),
  y: z.number().min(-25).max(25).nullable(),
  players: z.array(
    z.object({
      role: z.enum(NBA_ROLES),
      id: z.string().min(1),
      name: z.string().min(1),
      team: side,
    }),
  ),
  score_before: score,
  score_after: score,
});
export type NbaEvent = z.infer<typeof nbaEvent>;

export const nbaReplayFile = z.object({
  schema_version: z.literal(NBA_REPLAY_SCHEMA),
  kind: z.literal("source"),
  game: z.object({
    game_id: z.string().regex(/^\d{6,12}$/),
    kickoff: z.string().min(1),
    teams: z.object({ home: team, away: team }),
    final: score,
  }),
  source: z.object({
    provider: z.string().min(1),
    license: z.string().min(1),
    retrieved_at: z.string().min(1),
    url: z.string().url(),
    content_hash: z.string().min(1),
  }),
  events: z.array(nbaEvent).min(1),
});
export type NbaReplay = z.infer<typeof nbaReplayFile>;

/** The checks every NBA replay must pass before the screen shows it. */
export function parseNbaReplay(
  input: unknown,
): { ok: true; replay: NbaReplay } | { ok: false; errors: string[] } {
  const parsed = nbaReplayFile.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      errors: parsed.error.issues.map((i) => `${i.path.join(".") || "replay"}: ${i.message}`),
    };
  const f = parsed.data;
  const errors: string[] = [];
  const first = f.events[0];
  if (first.score_before.home !== 0 || first.score_before.away !== 0)
    errors.push("the first play must start 0-0; a replay must be the whole game");
  f.events.forEach((e, i) => {
    const prev = f.events[i - 1];
    if (e.sequence !== i) errors.push(`play ${i}: sequence ${e.sequence}`);
    if (e.clock_after_s > e.clock_before_s) errors.push(`play ${i}: clock runs backwards`);
    if (prev) {
      if (e.period < prev.period) errors.push(`play ${i}: period goes back`);
      if (e.period === prev.period && e.clock_before_s > prev.clock_after_s)
        errors.push(`play ${i}: clock jumps back`);
      if (e.score_before.home !== prev.score_after.home || e.score_before.away !== prev.score_after.away)
        errors.push(`play ${i}: score doesn't follow the previous play`);
    }
    if (e.score_after.home < e.score_before.home || e.score_after.away < e.score_before.away)
      errors.push(`play ${i}: score goes down`);
  });
  const last = f.events[f.events.length - 1];
  if (last.score_after.home !== f.game.final.home || last.score_after.away !== f.game.final.away)
    errors.push(
      `final score ${f.game.final.away}-${f.game.final.home} doesn't match the last play (${last.score_after.away}-${last.score_after.home})`,
    );
  return errors.length ? { ok: false, errors: errors.slice(0, 20) } : { ok: true, replay: f };
}

// ---------------------------------------------------------------------------------------------
// hoopR rows → replay

export type HooprRow = Record<string, string>;
export type HooprInput = {
  gameId: string;
  rows: HooprRow[];
  kickoff: string;
  source: { url: string; retrieved_at: string; content_hash: string };
};
export type HooprResult =
  | { ok: true; file: NbaReplay; skipped: number }
  | { ok: false; errors: string[] };

const num = (v: string | undefined) => {
  if (v == null || v === "" || v === "NA") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const yes = (v: string | undefined) => v === "true" || v === "TRUE" || v === "1";
const periodLength = (p: number) => (p <= 4 ? 720 : 300);

function kindOf(row: HooprRow): NbaEvent["kind"] | null {
  const t = (row.type_text ?? "").replace(/\s+/g, " ").trim();
  if (t === "Substitution" || t === "End Game") return null;
  if (yes(row.shooting_play)) return /Free Throw/i.test(t) ? "free_throw" : "shot";
  if (/Rebound/i.test(t)) return "rebound";
  if (/Turnover|Traveling|Double Dribble|Discontinued Dribble|Palming|Backcourt|3-Second|Offensive Goaltending|Lane Violation Turnover/i.test(t))
    return "turnover";
  if (/Foul|Technical|Flagrant/i.test(t)) return "foul";
  if (/Timeout/i.test(t)) return "timeout";
  if (/Jump ?ball/i.test(t)) return "jump_ball";
  if (/End Period/i.test(t)) return "period_end";
  if (/Violation|Kicked Ball|Delay|Goaltending/i.test(t)) return "violation";
  return "other";
}

export function convertHoopr(input: HooprInput): HooprResult {
  const { gameId } = input;
  const rows = input.rows
    .filter((r) => r.game_id === gameId)
    .sort((a, b) => (num(a.game_play_number) ?? 0) - (num(b.game_play_number) ?? 0));
  if (!rows.length) return { ok: false, errors: [`no plays for game ${gameId}`] };
  const end = rows[rows.length - 1];
  if ((end.type_text ?? "").trim() !== "End Game")
    return { ok: false, errors: ["the game isn't over in the source yet (no End Game row)"] };
  const finalHome = num(end.home_score);
  const finalAway = num(end.away_score);
  if (finalHome == null || finalAway == null) return { ok: false, errors: ["the source has no final score"] };

  const homeId = end.home_team_id;
  const awayId = end.away_team_id;
  const sideOf = (teamId: string | undefined) =>
    teamId === homeId ? "home" : teamId === awayId ? "away" : null;
  const other = (s: "home" | "away") => (s === "home" ? "away" : "home");
  const teams = {
    home: {
      id: homeId,
      abbr: end.home_team_abbrev,
      name: `${end.home_team_name} ${end.home_team_mascot}`.trim(),
    },
    away: {
      id: awayId,
      abbr: end.away_team_abbrev,
      name: `${end.away_team_name} ${end.away_team_mascot}`.trim(),
    },
  };

  const events: NbaEvent[] = [];
  const errors: string[] = [];
  let skipped = 0;
  let score = { home: 0, away: 0 };
  let period = 0;
  let clock = 720;
  for (const row of rows) {
    const kind = kindOf(row);
    const p = num(row.period_number) ?? num(row.period);
    if (!kind || p == null) {
      skipped++;
      continue;
    }
    if (p !== period) {
      period = p;
      clock = periodLength(p);
    }
    const mins = num(row.clock_minutes);
    const secs = num(row.clock_seconds);
    const at = mins != null && secs != null ? Math.round((mins * 60 + secs) * 10) / 10 : clock;
    const before = clock;
    const after = kind === "period_end" ? 0 : Math.min(before, at);
    clock = after;

    const scoreAfter = {
      home: num(row.home_score) ?? score.home,
      away: num(row.away_score) ?? score.away,
    };
    if (scoreAfter.home < score.home || scoreAfter.away < score.away) {
      errors.push(`play ${row.game_play_number}: the source score goes down`);
      break;
    }

    const team = sideOf(row.team_id);
    const players: NbaEvent["players"] = [];
    const add = (role: NbaEvent["players"][number]["role"], n: 1 | 2 | 3, s: "home" | "away" | null) => {
      const id = row[`athlete_id_${n}`];
      const name = row[`athlete_name_${n}`];
      if (id && name && id !== "NA" && name !== "NA" && s) players.push({ role, id, name, team: s });
    };
    const text = row.text ?? "";
    const made = kind === "shot" || kind === "free_throw" ? yes(row.scoring_play) : null;
    if (kind === "shot" || kind === "free_throw") {
      add("shooter", 1, team);
      if (team && made && /assist/i.test(text)) add("assist", 2, team);
      if (team && !made && /block/i.test(text)) add("block", 2, other(team));
    } else if (kind === "rebound") add("rebounder", 1, team);
    else if (kind === "turnover") {
      add("turnover", 1, team);
      if (team && /steal/i.test(text)) add("steal", 2, other(team));
    } else if (kind === "foul") add("fouler", 1, team);
    else add("player", 1, team);

    const x = num(row.coordinate_x);
    const y = num(row.coordinate_y);
    const onCourt = x != null && y != null && Math.abs(x) <= 47 && Math.abs(y) <= 25;
    const attempted = num(row.points_attempted);
    events.push({
      sequence: events.length,
      period: p,
      clock_before_s: before,
      clock_after_s: after,
      team,
      kind,
      label: (row.type_text ?? "").replace(/\s+/g, " ").trim(),
      made,
      value:
        kind === "free_throw" ? 1 : kind === "shot" ? (attempted === 3 ? 3 : 2) : null,
      x: (kind === "shot" || kind === "free_throw") && onCourt ? x : null,
      y: (kind === "shot" || kind === "free_throw") && onCourt ? y : null,
      players,
      score_before: { ...score },
      score_after: scoreAfter,
    });
    score = scoreAfter;
  }
  if (errors.length) return { ok: false, errors };
  if (!events.length) return { ok: false, errors: ["no plays to show"] };
  const last = events[events.length - 1];
  if (last.score_after.home !== finalHome || last.score_after.away !== finalAway)
    return {
      ok: false,
      errors: [
        `the plays end ${last.score_after.away}-${last.score_after.home} but the source final is ${finalAway}-${finalHome}`,
      ],
    };
  const tip = rows.find((r) => r.game_date_time)?.game_date_time;
  return {
    ok: true,
    skipped,
    file: {
      schema_version: NBA_REPLAY_SCHEMA,
      kind: "source",
      game: {
        game_id: gameId,
        kickoff: input.kickoff || tip || "",
        teams,
        final: { home: finalHome, away: finalAway },
      },
      source: {
        provider: HOOPR.provider,
        license: HOOPR.license,
        retrieved_at: input.source.retrieved_at,
        url: input.source.url,
        content_hash: input.source.content_hash,
      },
      events,
    },
  };
}

/** The header plus one game's lines. hoopR writes one play per line (checked: no quoted newline
 * reaches past a row), so this skips parsing the rest of the season. */
export function hooprGameLines(csv: string, gameId: string) {
  const nl = csv.indexOf("\n");
  const header = csv.slice(0, nl);
  const col = header.split(",").indexOf("game_id");
  if (col < 0) return null;
  const tag = `,${gameId},`;
  const out = [header];
  let carry = "";
  for (const line of csv.slice(nl + 1).split("\n")) {
    // A quoted field with a newline ("Bad Pass\nTurnover") continues on the next line.
    const joined = carry ? `${carry}\n${line}` : line;
    if (((joined.match(/"/g)?.length ?? 0) & 1) === 1) {
      carry = joined;
      continue;
    }
    carry = "";
    if (joined.includes(tag)) out.push(joined);
  }
  return out.length > 1 ? out.join("\n") : null;
}

// ---------------------------------------------------------------------------------------------
// Words and numbers for the screen, all from the fields

const last = (name: string) => name.split(" ").slice(1).join(" ") || name;
const who = (e: NbaEvent, role: string) => e.players.find((p) => p.role === role);

/** Distance in feet from the basket the shot was taken at. */
export function shotFeet(e: NbaEvent) {
  if (e.x == null || e.y == null) return null;
  const rim = e.x >= 0 ? 41.75 : -41.75;
  return Math.round(Math.hypot(e.x - rim, e.y));
}

export function nbaPlayText(r: NbaReplay, e: NbaEvent) {
  const abbr = e.team ? r.game.teams[e.team].abbr : "";
  const p = e.players[0];
  const name = p ? last(p.name) : abbr;
  switch (e.kind) {
    case "shot": {
      const ft = shotFeet(e);
      const a = who(e, "assist");
      const b = who(e, "block");
      const kind = `${ft != null ? `${ft}-ft ` : ""}${e.value === 3 ? "three" : e.label.toLowerCase()}`;
      return `${name} ${e.made ? "makes" : "misses"} ${kind}${a ? ` · assist ${last(a.name)}` : ""}${b ? ` · blocked by ${last(b.name)}` : ""}`;
    }
    case "free_throw":
      return `${name} ${e.made ? "makes" : "misses"} free throw`;
    case "rebound":
      return `${p ? name : abbr} ${/offensive/i.test(e.label) ? "offensive" : "defensive"} rebound`;
    case "turnover": {
      const s = who(e, "steal");
      return `${p ? name : abbr} turnover${s ? ` · stolen by ${last(s.name)}` : ""}`;
    }
    case "foul":
      return `Foul on ${p ? name : abbr} · ${e.label.toLowerCase()}`;
    case "timeout":
      return `Timeout · ${abbr}`;
    case "jump_ball":
      return "Jump ball";
    case "period_end":
      return `End of ${e.period <= 4 ? `Q${e.period}` : e.period === 5 ? "OT" : `OT${e.period - 4}`}`;
    case "violation":
      return `${abbr} ${e.label.toLowerCase()}`;
    default:
      return `${abbr} ${e.label.toLowerCase()}`.trim();
  }
}

export type NbaLine = {
  id: string;
  name: string;
  team: "home" | "away";
  pts: number;
  fgm: number;
  fga: number;
  tpm: number;
  tpa: number;
  ftm: number;
  fta: number;
  reb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
};

/** Box score counted from the plays through `through` (inclusive). Every number traces to a play. */
export function nbaBox(r: NbaReplay, through = r.events.length - 1) {
  const lines = new Map<string, NbaLine>();
  const line = (p: { id: string; name: string; team: "home" | "away" }) => {
    let l = lines.get(p.id);
    if (!l) {
      l = { id: p.id, name: p.name, team: p.team, pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0 };
      lines.set(p.id, l);
    }
    return l;
  };
  for (const e of r.events.slice(0, through + 1)) {
    for (const p of e.players) {
      const l = line(p);
      if (p.role === "shooter" && e.kind === "shot") {
        l.fga++;
        if (e.value === 3) l.tpa++;
        if (e.made) {
          l.fgm++;
          if (e.value === 3) l.tpm++;
          l.pts += e.value ?? 0;
        }
      }
      if (p.role === "shooter" && e.kind === "free_throw") {
        l.fta++;
        if (e.made) {
          l.ftm++;
          l.pts += 1;
        }
      }
      if (p.role === "rebounder") l.reb++;
      if (p.role === "assist") l.ast++;
      if (p.role === "steal") l.stl++;
      if (p.role === "block") l.blk++;
      if (p.role === "turnover") l.tov++;
    }
  }
  return [...lines.values()];
}
