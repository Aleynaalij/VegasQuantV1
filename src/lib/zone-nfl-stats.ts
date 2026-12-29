/**
 * nflverse weekly player stats → the rows The Zone's NFL This or That needs (Mike, Dec 29).
 * Source: github.com/nflverse/nflverse-data, release "stats_player", stats_player_week_<season>.csv
 * (the same file the NFL desk reads). Only offensive skill players and the four poll stats are kept.
 */
export type NflWeekRow = {
  season: number;
  week: number;
  season_type: "REG" | "POST";
  player_id: string;
  name: string;
  position: string;
  team: string;
  opponent: string;
  game_key: string;
  passing_yards: number;
  rushing_yards: number;
  receiving_yards: number;
  receptions: number;
};

const POSITIONS = new Set(["QB", "RB", "FB", "WR", "TE"]);

/** RFC 4180 CSV: quoted fields, doubled quotes, commas and newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.length > 1 || r[0] !== "");
}

const int = (v: string | undefined) => {
  const n = Number(v);
  return v !== undefined && v !== "" && v !== "NA" && Number.isFinite(n) ? Math.round(n) : 0;
};

/** Rows for the poll stats, or [] when the header is not the expected nflverse layout. */
export function nflWeekRows(text: string): NflWeekRow[] {
  const [head, ...body] = parseCsv(text);
  if (!head) return [];
  const col = Object.fromEntries(head.map((h, i) => [h.trim(), i]));
  const need = ["player_id", "player_display_name", "position", "season", "week", "season_type", "game_id",
    "team", "opponent_team", "passing_yards", "rushing_yards", "receiving_yards", "receptions"];
  if (need.some((k) => col[k] === undefined)) return [];
  const out: NflWeekRow[] = [];
  for (const r of body) {
    const get = (k: string) => r[col[k]]?.trim() ?? "";
    const position = get("position");
    const type = get("season_type");
    const season = int(get("season"));
    const week = int(get("week"));
    const id = get("player_id");
    const name = get("player_display_name");
    const team = get("team");
    const game = get("game_id");
    if (!POSITIONS.has(position) || (type !== "REG" && type !== "POST")) continue;
    if (!id || !name || name.length > 80 || !/^[A-Z]{2,3}$/.test(team) || !/^\d{4}_\d{2}_[A-Z]{2,3}_[A-Z]{2,3}$/.test(game)) continue;
    if (season < 2000 || week < 1 || week > 23) continue;
    out.push({
      season,
      week,
      season_type: type,
      player_id: id.slice(0, 40),
      name,
      position,
      team,
      opponent: get("opponent_team"),
      game_key: game,
      passing_yards: int(get("passing_yards")),
      rushing_yards: int(get("rushing_yards")),
      receiving_yards: int(get("receiving_yards")),
      receptions: int(get("receptions")),
    });
  }
  return out;
}
