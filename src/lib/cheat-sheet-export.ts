import sharp from "sharp";
import { MARK_PATHS } from "@/components/brand-mark";
import { EXPORT_FONT_FAMILY, ensureExportFonts } from "./export-fonts";
import {
  lineLabel,
  marketLabels,
  type CheatSheetFilters,
  type CheatSheetRow,
} from "./nba-cheat-sheet-contract";
import type { SheetMarket } from "./nba-cheat-sheet-scoring";
import {
  ladderGroups,
  sheetTemplate,
  type SheetTemplate,
} from "./cheat-sheet-template";

/** Tonight's game as the sheet header names it. */
export type SheetGameInfo = {
  id: string;
  away: string;
  home: string;
  awayAbbr: string | null;
  homeAbbr: string | null;
  tipoff: string | null;
};
type Input = {
  slate: string;
  /** The answers in words (sheetFilterLabel). */
  filters: string;
  /** This page's rows, in sheet order. */
  rows: readonly CheatSheetRow[];
  /** Defaults to NBA, the first sheet. */
  sport?: "nba" | "nhl";
  /** The member's answers; the layout follows them (defaults: full game, recent form, everything). */
  answers?: CheatSheetFilters;
  /** Resolved from every row on the sheet; defaults to this page's rows. */
  template?: SheetTemplate;
  page?: number;
  pages?: number;
  games?: readonly SheetGameInfo[];
  /** NBA: the recorded values each row is scored on, most recent first, by row id. */
  values?: Readonly<Record<string, readonly number[]>>;
  /** Empty sheet: what looser answers would show. */
  loosen?: readonly { label: string; count: number }[];
};

const W = 1200,
  bg = "#08120f",
  panel = "#102019",
  inset = "#0b1813",
  stripe = "#152b21",
  edge = "#294438",
  pale = "#eaf6ef",
  muted = "#a7beb1",
  mint = "#72efab",
  gold = "#f4ce83",
  rose = "#f2a0a8",
  miss = "#3a4f45",
  push = "#7b8f85";
const DEFAULT_ANSWERS: CheatSheetFilters = {
  period: "full",
  side: "",
  games: [],
  markets: [],
  books: [],
  min: 0,
  basis: "recent",
  lines: "main",
};
const SHORT: Record<SheetMarket, string> = {
  points: "PTS",
  rebounds: "REB",
  assists: "AST",
  threes: "3PM",
  shots: "SOG",
  goals: "G",
  pra: "PRA",
  pr: "P+R",
  pa: "P+A",
  ra: "R+A",
  steals: "STL",
  blocks: "BLK",
  stocks: "STL+BLK",
  turnovers: "TO",
};
const encode = (s: string) =>
  [...s.replace(/[\u0000-\u001f\u007f]/g, " ")]
    .join("")
    .replace(
      /[&<>"']/g,
      (c) =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!,
    );
const fit = (s: string, n: number) =>
  [...s].length > n ? [...s].slice(0, n - 1).join("") + "…" : s;
const wrap = (s: string, n: number) =>
  s.split(/\s+/).reduce<string[]>((lines, word) => {
    const i = lines.length - 1;
    if (i < 0 || lines[i].length + word.length >= n) lines.push(word);
    else lines[i] += " " + word;
    return lines;
  }, []);
const eastern = (s: string | null | undefined, opts: Intl.DateTimeFormatOptions) =>
  s && Number.isFinite(Date.parse(s))
    ? new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", ...opts }).format(
        new Date(s),
      )
    : "";
const tipTime = (s: string | null | undefined) => {
  const t = eastern(s, { hour: "numeric", minute: "2-digit" });
  return t ? t + " ET" : "";
};
const pct = (r: CheatSheetRow) => (r.sample ? Math.round((100 * r.hits) / r.sample) : 0);
const tone = (r: CheatSheetRow) =>
  !r.sample ? muted : pct(r) >= 80 ? mint : pct(r) >= 60 ? gold : muted;
/** "O 24.5", "U 3.5" or "25+", with the prop when the sheet mixes props. */
function shortLine(r: CheatSheetRow, single: boolean) {
  const m = single ? "" : " " + SHORT[r.market];
  if (r.alt && r.side === "over" && Number.isInteger(r.line + 0.5))
    return `${r.line + 0.5}+${m}`;
  return `${r.side === "over" ? "O" : "U"} ${r.line}${m}`;
}
/** Book and price, with the price withheld once it is no longer a current quote. */
function quoteText(r: CheatSheetRow): [string, string] {
  const at = eastern(r.observedAt, { hour: "numeric", minute: "2-digit" });
  if (r.status === "current" && r.price !== null && r.book)
    return [`${r.book} ${r.price > 0 ? "+" : ""}${r.price}`, at ? `Captured ${at} ET` : "Current quote"];
  if (r.status === "stale")
    return [r.book ?? "Book unavailable", "Last recorded · price withheld"];
  if (r.status === "reference")
    return r.alt ? ["ALT LINE", "No sportsbook price"] : ["REF", "Research line, no price"];
  return ["—", "Price unavailable"];
}
function parseMatchup(m: string) {
  const [away, home] = m.split(" @ ");
  return { away: away ?? m, home: home ?? "" };
}

export function buildCheatSheetExportSvg(input: Input) {
  const {
    slate,
    filters,
    rows,
    sport = "nba",
    page = 0,
    pages = 1,
    values = {},
    loosen = [],
  } = input;
  const answers = input.answers ?? DEFAULT_ANSWERS;
  const t = input.template ?? sheetTemplate(answers, rows, sport);
  const games = new Map((input.games ?? []).map((g) => [g.id, g]));
  const gameOf = (id: string, matchup: string): SheetGameInfo => {
    const g = games.get(id);
    if (g) return g;
    const p = parseMatchup(matchup);
    return { id, away: p.away, home: p.home, awayAbbr: p.away, homeAbbr: p.home, tipoff: null };
  };
  const draw: string[] = [];
  const rect = (x: number, y: number, w: number, h: number, fill: string, r = 0, stroke?: string) =>
    draw.push(
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"${stroke ? ` stroke="${stroke}"` : ""}/>`,
    );
  const line = (x: number, y: number, x2: number, y2: number, color = edge) =>
    draw.push(`<path d="M${x} ${y}L${x2} ${y2}" stroke="${color}" fill="none"/>`);
  const text = (
    s: string | number,
    x: number,
    y: number,
    size = 13,
    color = pale,
    weight = 500,
    anchor: "start" | "middle" | "end" = "start",
  ) =>
    draw.push(
      `<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}">${encode(String(s))}</text>`,
    );
  /** Up to ten hit squares, oldest to newest, for a row's recorded values. */
  const squares = (r: CheatSheetRow, x: number, y: number, size = 9, gap = 3) => {
    const v = values[r.id];
    if (!v?.length) return false;
    [...v.slice(0, 10)].reverse().forEach((n, i) => {
      const hit = r.side === "over" ? n > r.line : n < r.line;
      rect(x + i * (size + gap), y, size, size, n === r.line ? push : hit ? mint : miss, 1.5);
    });
    return true;
  };
  const record = (r: CheatSheetRow, n?: number) => {
    const v = values[r.id];
    if (!v || n === undefined) return { hits: r.hits, sample: r.sample };
    const part = v.slice(0, n);
    return {
      hits: part.filter((x) => (r.side === "over" ? x > r.line : x < r.line)).length,
      sample: part.length,
    };
  };
  const readText = (r: CheatSheetRow) => {
    const v = values[r.id];
    const label = SHORT[r.market];
    if (v?.length) {
      const avg = v.reduce((a, b) => a + b, 0) / v.length;
      return [
        `Last ${Math.min(5, v.length)} ${label}: ${v.slice(0, 5).join(", ")}.`,
        `Averaging ${avg.toFixed(1)} over the last ${v.length}.`,
      ];
    }
    return r.sample
      ? [
          `Cleared ${r.hits} of ${r.sample} recorded games.`,
          `Missed ${r.misses}${r.pushes ? ` · ${r.pushes} ${r.pushes === 1 ? "push" : "pushes"}` : ""}.`,
        ]
      : ["No recorded games for this sample."];
  };
  const accent = (r: CheatSheetRow) => {
    if (t.side === "both") return r.side === "over" ? mint : rose;
    const g = gameOf(r.gameId, r.matchup);
    if (!r.team) return mint;
    return r.team === (g.homeAbbr ?? g.home) || r.team === g.home ? gold : mint;
  };
  /** "HCH / AWAY": the matchup is already in the header or the game's section. */
  const teamLine = (r: CheatSheetRow) => {
    const g = gameOf(r.gameId, r.matchup);
    if (!r.team) return r.matchup;
    const home = r.team === (g.homeAbbr ?? g.home) || r.team === g.home;
    // The slate board names each game in its section bar; a slate ladder has no sections.
    const named = t.scope === "slate" && t.body === "ladder";
    return `${r.team} / ${home ? "HOME" : "AWAY"}${named ? " / " + r.matchup : ""}`;
  };
  const basisNote =
    t.basis === "vs"
      ? "Hit rates count each player’s games against tonight’s opponent this season."
      : t.basis === "split"
        ? "Hit rates count each player’s last 10 home or road games, matching tonight."
        : "Hit rates count each player’s last 10 recorded games.";

  // ---- Header ----------------------------------------------------------------------------------
  draw.push(
    `<g transform="translate(38 24) scale(.082)">${MARK_PATHS.map(([fill, d]) => `<path fill="${fill}" d="${d}"/>`).join("")}</g>`,
  );
  text("VEGAS QUANT", 86, 47, 20, gold, 800);
  line(251, 29, 251, 53);
  text(`${sport === "nhl" ? "NHL" : "NBA"} CHEAT SHEET`, 269, 47, 16, pale, 800);
  if (pages > 1) text(`SHEET ${page + 1} OF ${pages}`, 975, 44, 12, muted, 800, "end");
  rect(993, 27, 168, 24, "#342c1e", 5);
  text("RESEARCH ONLY", 1077, 44, 11, gold, 800, "middle");
  line(38, 66, 1162, 66);

  // ---- Title -----------------------------------------------------------------------------------
  let y = 98;
  text(t.kicker, 38, y, 12, mint, 800);
  y += 38;
  for (const l of wrap(t.title, 52).slice(0, 2)) {
    text(l, 38, y, 34, pale, 800);
    y += 40;
  }
  for (const l of wrap(filters, 130).slice(0, 2)) {
    text(l, 38, y, 14, muted, 600);
    y += 20;
  }
  y += 10;

  // ---- Scope: one matchup or the slate ---------------------------------------------------------
  const shownGames = [...new Set(rows.map((r) => r.gameId))].map((id) =>
    gameOf(id, rows.find((r) => r.gameId === id)!.matchup),
  );
  if (t.scope === "matchup" && shownGames.length <= 1) {
    const g =
      shownGames[0] ??
      (answers.games[0] ? games.get(answers.games[0]) : undefined) ??
      null;
    rect(38, y, 1124, 118, panel, 13, edge);
    if (g) {
      ([["away", g.away, g.awayAbbr, mint], ["home", g.home, g.homeAbbr, gold]] as const).forEach(
        ([side, name, abbr, color], i) => {
          const box = i === 0 ? 52 : 1052;
          rect(box, y + 14, 96, 90, inset, 10, edge);
          text(fit(abbr ?? name, 4), box + 48, y + 69, 26, color, 800, "middle");
          const x = i === 0 ? 166 : 1036,
            anchor = i === 0 ? "start" : "end";
          text(`${side.toUpperCase()}${abbr && abbr !== name ? " / " + abbr : ""}`, x, y + 38, 11, color, 800, anchor);
          text(fit(name, 26), x, y + 72, 28, pale, 800, anchor);
        },
      );
      const tip = tipTime(g.tipoff);
      // Without a stored start time (NHL rows carry none) the panel names the slate's date.
      const day = (iso: string | null | undefined) =>
        eastern(iso, { month: "short", day: "numeric", year: "numeric" }).toUpperCase();
      text(tip ? day(g.tipoff) || slate : "SLATE", 600, y + 40, 13, muted, 700, "middle");
      text(tip || day(/^\d{4}-\d{2}-\d{2}$/.test(slate) ? slate + "T17:00:00Z" : null) || slate, 600, y + 78, 30, pale, 800, "middle");
    } else text("No game on this sheet", 600, y + 66, 20, muted, 700, "middle");
    y += 136;
  } else {
    const list = shownGames.length
      ? shownGames
      : [...games.values()].filter((g) => !answers.games.length || answers.games.includes(g.id));
    text(`TONIGHT’S SLATE / ${list.length} ${list.length === 1 ? "GAME" : "GAMES"} ON THIS SHEET`, 38, y + 12, 12, muted, 800);
    y += 24;
    const shown = list.slice(0, 8);
    shown.forEach((g, i) => {
      const x = 38 + (i % 4) * 284,
        top = y + Math.floor(i / 4) * 58;
      rect(x, top, 272, 48, panel, 10, edge);
      text(fit(`${g.awayAbbr ?? g.away} @ ${g.homeAbbr ?? g.home}`, 20), x + 16, top + 30, 17, pale, 800);
      text(tipTime(g.tipoff), x + 256, top + 30, 13, gold, 700, "end");
    });
    y += Math.ceil(Math.max(1, shown.length) / 4) * 58;
    if (list.length > shown.length) {
      text(`+${list.length - shown.length} more games`, 38, y + 6, 12, muted, 700);
      y += 20;
    }
    y += 10;
  }

  // ---- First quarter band ----------------------------------------------------------------------
  if (t.period === "q1") {
    rect(38, y, 1124, 40, "#2b2615", 9, "#5a4c25");
    text("1ST QUARTER", 56, y + 26, 13, gold, 800);
    text("Research references from recorded first quarters, not sportsbook quotes.", 176, y + 26, 13, pale, 600);
    y += 56;
  }

  // ---- Body ------------------------------------------------------------------------------------
  const single = t.market !== null;
  if (t.body === "empty") {
    rect(38, y, 1124, 220, panel, 13, edge);
    text("NOTHING CLEARS THIS BAR TONIGHT", 64, y + 52, 24, pale, 800);
    text("No line on tonight’s slate meets every answer. Edit your answers to widen the sheet:", 64, y + 84, 15, muted, 600);
    const options = loosen.filter((o) => o.count > 0).slice(0, 3);
    if (options.length)
      options.forEach((o, i) => {
        const x = 64 + i * 360;
        rect(x, y + 108, 340, 78, inset, 10, edge);
        text(fit(o.label, 34), x + 18, y + 138, 15, pale, 700);
        text(`${o.count} ${o.count === 1 ? "line" : "lines"}`, x + 18, y + 168, 20, mint, 800);
      });
    else text("No lines are listed for tonight yet. Check back closer to tip-off.", 64, y + 140, 16, pale, 700);
    y += 240;
  } else if (t.body === "spotlight") {
    rows.forEach((r, i) => {
      const x = 38 + (i % 2) * 570,
        top = y + Math.floor(i / 2) * 282;
      const color = accent(r);
      rect(x, top, 554, 266, panel, 13, edge);
      rect(x, top, 6, 266, color, 3);
      const g = gameOf(r.gameId, r.matchup);
      text(fit(r.player, 24), x + 28, top + 42, 26, color, 800);
      text(fit(`${r.team ? r.team + " / " : ""}${g.awayAbbr ?? g.away} @ ${g.homeAbbr ?? g.home}${tipTime(g.tipoff) ? " / " + tipTime(g.tipoff) : ""}`, 50), x + 28, top + 66, 13, muted, 700);
      text(fit(lineLabel(r).toUpperCase() + (r.period === "q1" ? " / 1Q" : ""), 30), x + 28, top + 112, 24, pale, 800);
      const [q1, q2] = quoteText(r);
      text(q1, x + 28, top + 138, 14, pale, 700);
      text(q2, x + 28, top + 158, 12, muted, 600);
      text(r.sample ? `${r.hits}/${r.sample}` : "—", x + 526, top + 112, 44, tone(r), 800, "end");
      text(r.sample ? `${pct(r)}% CLEARED` : "NO GAMES", x + 526, top + 136, 12, muted, 800, "end");
      const sq = squares(r, x + 28, top + 182, 14, 5);
      readText(r).forEach((l, j) => text(fit(l, 62), x + 28, top + (sq ? 220 : 190) + j * 18, 13, pale, 600));
    });
    y += Math.ceil(rows.length / 2) * 282 + 4;
  } else if (t.body === "board") {
    const price = true;
    // NHL rows (and any row without a stored log) carry the record only: one RECORD column.
    const logged = rows.some((r) => values[r.id]?.length);
    const cols = { player: 54, line: 330, price: 470, a: 640, b: 712, last: 790, read: 930 };
    rect(38, y, 1124, 34, "#0f241a", 6);
    text("PLAYER / TEAM", cols.player, y + 22, 11, pale, 800);
    text(single ? `LINE / ${SHORT[t.market!]}` : "LINE", cols.line, y + 22, 11, pale, 800);
    if (price) text("PRICE", cols.price, y + 22, 11, pale, 800);
    if (!logged) {
      text("RECORD", cols.a + 18, y + 22, 11, pale, 800, "middle");
      text("MISSED", cols.b + 26, y + 22, 11, pale, 800, "middle");
    } else {
      if (t.basis === "vs") text("VS OPP", cols.a + 18, y + 22, 11, pale, 800, "middle");
      else if (t.basis === "split") text("SPLIT", cols.a + 18, y + 22, 11, pale, 800, "middle");
      else text("L5", cols.a + 18, y + 22, 11, pale, 800, "middle");
      text(t.basis === "vs" ? "GAMES" : "L10", cols.b + 26, y + 22, 11, pale, 800, "middle");
    }
    text(t.floor === 100 ? "RECORD" : "HIT RATE", cols.last, y + 22, 11, pale, 800);
    text("THE READ", cols.read, y + 22, 11, pale, 800);
    y += 34;
    // The slate sheet sections rows by game (in the order of each game's best line).
    const order =
      t.scope === "slate"
        ? [...new Set(rows.map((r) => r.gameId))].flatMap((id) => rows.filter((r) => r.gameId === id))
        : rows;
    let lastGame = "";
    order.forEach((r, i) => {
      if (t.scope === "slate" && r.gameId !== lastGame) {
        lastGame = r.gameId;
        const g = gameOf(r.gameId, r.matchup);
        rect(38, y + 4, 1124, 28, "#1b3327", 5);
        text(`${g.awayAbbr ?? g.away} @ ${g.homeAbbr ?? g.home}${tipTime(g.tipoff) ? "  /  " + tipTime(g.tipoff) : ""}`, 54, y + 23, 12, gold, 800);
        y += 36;
      }
      const h = 62;
      rect(38, y, 1124, h, i % 2 ? stripe : panel);
      rect(38, y, 4, h, accent(r));
      text(fit(r.player, 22), cols.player, y + 27, 18, accent(r), 800);
      text(fit(teamLine(r), 30), cols.player, y + 47, 11, muted, 700);
      if (t.side === "both") {
        text(r.side === "over" ? "OVER" : "UNDER", cols.line, y + 18, 10, r.side === "over" ? mint : rose, 800);
        text(shortLine(r, single).replace(/^[OU] /, ""), cols.line, y + 42, 20, pale, 800);
      } else text(shortLine(r, single), cols.line, y + 37, 20, pale, 800);
      const [q1, q2] = quoteText(r);
      text(fit(q1, 18), cols.price, y + 30, 15, r.status === "current" ? pale : muted, 800);
      text(fit(q2, 32), cols.price, y + 47, 10, muted, 600);
      const box = (x: number, rec: { hits: number; sample: number }, w = 46) => {
        const full = rec.sample > 0 && rec.hits === rec.sample;
        rect(x, y + 17, w, 28, full ? "#1d4a33" : inset, 5);
        text(rec.sample ? `${rec.hits}/${rec.sample}` : "—", x + w / 2, y + 37, 15, full ? mint : pale, 800, "middle");
      };
      if (!logged) {
        box(cols.a - 4, record(r));
        text(r.sample ? String(r.misses) + (r.pushes ? ` + ${r.pushes}P` : "") : "—", cols.b + 26, y + 37, 15, pale, 800, "middle");
      } else {
        if (t.basis === "split") {
          const g = gameOf(r.gameId, r.matchup);
          const home = r.team ? r.team === (g.homeAbbr ?? g.home) || r.team === g.home : null;
          text(home === null ? "—" : home ? "HOME" : "ROAD", cols.a + 18, y + 37, 12, home ? gold : mint, 800, "middle");
        } else box(cols.a - 4, t.basis === "vs" ? record(r) : record(r, 5));
        if (t.basis === "vs") text(String(r.sample), cols.b + 26, y + 37, 15, pale, 800, "middle");
        else box(cols.b, record(r, 10), 52);
      }
      text(r.sample ? `${pct(r)}%` : "—", cols.last + 128, y + 30, 14, tone(r), 800, "end");
      if (!squares(r, cols.last, y + 40, 9, 3)) {
        rect(cols.last, y + 40, 116, 8, miss, 4);
        if (r.sample) rect(cols.last, y + 40, Math.max(4, (116 * r.hits) / r.sample), 8, tone(r), 4);
      }
      readText(r).forEach((l, j) => text(fit(l, 36), cols.read, y + 27 + j * 18, 12, pale, 600));
      y += h;
    });
    y += 10;
    if (logged) {
      text("Squares mark each recorded game, oldest to newest: green cleared, dark missed, grey pushed.", 38, y + 8, 12, muted, 600);
      y += 24;
    }
  } else {
    // Ladder: one row per player and prop; each rung with its record, easiest first.
    const groups = ladderGroups(rows);
    rect(38, y, 1124, 34, "#0f241a", 6);
    text("PLAYER / PROP", 54, y + 22, 11, pale, 800);
    text("ALTERNATE LADDER / GAMES CLEARED", 380, y + 22, 11, pale, 800);
    y += 34;
    groups.forEach((list, i) => {
      const r = list[0];
      const h = 100;
      rect(38, y, 1124, h, i % 2 ? stripe : panel);
      rect(38, y, 4, h, accent(r));
      text(fit(r.player, 22), 54, y + 32, 18, accent(r), 800);
      text(fit(teamLine(r), 30), 54, y + 52, 11, muted, 700);
      text(`${marketLabels[r.market]} ${r.side === "over" ? "overs" : "unders"}${r.period === "q1" ? " / 1Q" : ""}`.toUpperCase(), 54, y + 70, 10, muted, 800);
      list.forEach((rung, j) => {
        const x = 380 + j * 128;
        const full = rung.sample > 0 && rung.hits === rung.sample;
        rect(x, y + 12, 116, 76, full ? "#1d4a33" : inset, 8, full ? "#2f7a52" : edge);
        text(shortLine(rung, true), x + 58, y + 34, 16, pale, 800, "middle");
        text(rung.sample ? `${rung.hits}/${rung.sample}` : "—", x + 58, y + 56, 14, full ? mint : tone(rung), 800, "middle");
        // A rung moved onto a quoted line keeps that quote's provenance (price withheld if stale).
        const quote =
          rung.status === "current"
            ? quoteText(rung)[0]
            : rung.status === "stale"
              ? "Price withheld"
              : rung.status === "reference"
                ? "No price"
                : "Price unavailable";
        text(fit(quote, 18), x + 58, y + 76, 10, rung.status === "current" ? gold : muted, 700, "middle");
      });
      y += h;
    });
    y += 10;
    const quoted = groups.some((list) => list.some((r) => r.status !== "reference"));
    text(
      quoted
        ? "Each rung counts the recorded games that cleared it. Rungs on a sportsbook line show its stored quote; the rest have no price."
        : "Each rung counts the recorded games that cleared it. Alternate lines carry no stored sportsbook price.",
      38, y + 8, 12, muted, 600,
    );
    y += 24;
  }

  // ---- Notes and footer ------------------------------------------------------------------------
  y += 6;
  text(basisNote, 38, y + 8, 12, muted, 600);
  y += 28;
  line(38, y, 1162, y);
  y += 26;
  text("PREGAME RESEARCH SNAPSHOT", 38, y, 13, mint, 800);
  text("VEGASQUANT.APP", 1162, y, 13, gold, 800, "end");
  y += 22;
  text(
    `${slate} · Stored sportsbook quotes and recorded box scores. Historical hit rates are descriptive, not projections. Prices can change.`,
    38,
    y,
    11,
    muted,
    600,
  );
  const height = y + 30;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${height}" viewBox="0 0 ${W} ${height}" font-family="${EXPORT_FONT_FAMILY}, sans-serif">` +
    `<rect width="100%" height="100%" fill="${bg}"/><rect width="100%" height="6" fill="${mint}"/>` +
    draw.join("") +
    "</svg>"
  );
}
export function renderCheatSheetExportPng(input: Input) {
  ensureExportFonts();
  return sharp(Buffer.from(buildCheatSheetExportSvg(input)))
    .png()
    .toBuffer();
}
