import { Fragment, isValidElement, type ReactNode } from "react";
import TeamBadge from "@/components/team-badge";
import { MARK_PATHS } from "@/components/brand-mark";
import { nbaNickname } from "./nba-home";
import {
  sheetPlayerKey,
  SHEET_FINALS,
  type Outcome,
  type Sheet,
  type Team,
} from "./nba-matchup-sheet-server";
import {
  edgeStatLabel,
  formChecks,
  hitCount,
  lineLabel,
  marketShort,
  matchupRead,
  playerBoard,
  propMarkets,
  READ_MIN_FINALS,
  type BoardRow,
  type Edge,
  type ReadTeam,
  type StoredLine,
} from "./nba-sheet-board";

const width = 1200,
  bg = "#08120f",
  panel = "#102019",
  inset = "#0b1813",
  stripe = "#152b21",
  edge = "#294438",
  pale = "#eaf6ef",
  muted = "#a7beb1",
  mint = "#72efab",
  gold = "#f4ce83",
  miss = "#3a4f45";
const tones = [mint, gold];
const encode = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[c]!,
  );
const fit = (s: string, n: number) =>
  s.length > n ? s.slice(0, n - 1) + "…" : s;
const one = (n: number | null | undefined) =>
  typeof n === "number" ? n.toFixed(1) : "—";
const signed = (n: number | undefined) =>
  typeof n === "number" ? (n > 0 ? "+" : "") + n.toFixed(1) : "—";
const price = (n: number | null | undefined) =>
  typeof n === "number" ? (n > 0 ? "+" : "") + n : "—";
const date = (s: string) =>
  new Date(s).toLocaleDateString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const time = (s?: string) =>
  s
    ? new Date(s).toLocaleTimeString("en-US", {
        timeZone: "America/New_York",
        hour: "numeric",
        minute: "2-digit",
      }) + " ET"
    : "Unavailable";
const abbr = (s: string) =>
  ({ NY: "NYK", GS: "GSW", SA: "SAS", NO: "NOP", WSH: "WAS" })[s] ?? s;
const avg = (numbers: number[]) =>
  numbers.length ? numbers.reduce((a, b) => a + b, 0) / numbers.length : null;
const marketName = (o: Outcome, s: string) => o.name === s;
const wrap = (s: string, n: number) =>
  s.split(/\s+/).reduce<string[]>((lines, word) => {
    const i = lines.length - 1;
    if (i < 0 || lines[i].length + word.length >= n) lines.push(word);
    else lines[i] += " " + word;
    return lines;
  }, []);

/** Two-sided FanDuel lines stored for a player, by market. */
export function storedLines(quotes: Sheet["quotes"], name: string) {
  return propMarkets.flatMap((market): StoredLine[] => {
    const found = quotes[market]?.outcomes.filter(
      (o) =>
        o.description && sheetPlayerKey(o.description) === sheetPlayerKey(name),
    );
    const over = found?.find((o) => o.name === "Over"),
      under = found?.find((o) => o.name === "Under");
    return over &&
      under &&
      typeof over.point === "number" &&
      over.point === under.point
      ? [{ market, point: over.point, over: over.price, under: under.price }]
      : [];
  });
}

const boardPlayers = (t: Team) =>
  t.players.map((p) => ({ name: p.name, minutes: p.stats.minutes, log: p.log }));

export function sheetBoard(sheet: Sheet) {
  return playerBoard(
    sheet.teams.map((t) => ({ players: boardPlayers(t) })),
    (name) => storedLines(sheet.quotes, name),
  );
}

/** SVG attribute names for the React props TeamBadge uses (react-dom/server is not allowed here). */
const SVG_ATTR: Record<string, string> = {
  className: "class",
  clipPath: "clip-path",
  strokeWidth: "stroke-width",
  strokeDasharray: "stroke-dasharray",
  strokeLinejoin: "stroke-linejoin",
  strokeLinecap: "stroke-linecap",
  fillOpacity: "fill-opacity",
  strokeOpacity: "stroke-opacity",
  textAnchor: "text-anchor",
  dominantBaseline: "dominant-baseline",
  paintOrder: "paint-order",
  fontSize: "font-size",
  fontWeight: "font-weight",
};
const xml = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Serializes an emblem's element tree (plain SVG elements, fragments, arrays and text). */
function svgMarkup(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return xml(String(node));
  if (Array.isArray(node)) return node.map(svgMarkup).join("");
  if (!isValidElement(node)) return "";
  const { children, ...props } = node.props as Record<string, unknown> & { children?: ReactNode };
  if (node.type === Fragment) return svgMarkup(children);
  if (typeof node.type !== "string") throw Error("Emblem markup must be plain SVG elements");
  const attrs = Object.entries(props)
    .filter(([, v]) => v != null && v !== false)
    .map(([k, v]) => ` ${SVG_ATTR[k] ?? k}="${xml(v === true ? "" : String(v))}"`)
    .join("");
  return `<${node.type}${attrs}>${svgMarkup(children)}</${node.type}>`;
}
/** The inside of the emblem's root <svg>, so the sheet keeps a single <svg> element. */
function svgChildren(root: ReactNode) {
  return isValidElement(root)
    ? svgMarkup((root.props as { children?: ReactNode }).children)
    : "";
}

export function nbaMatchupSheetSvg(sheet: Sheet) {
  const { game, teams, quotes, availability, cutoff } = sheet;
  const short = (t: Team) => nbaNickname(t.name);
  const city = (t: Team) => t.name.slice(0, -short(t).length).trim() || t.name;
  const readTeam = (t: Team): ReadTeam => ({
    name: t.name,
    short: city(t),
    finals: t.finals,
    players: boardPlayers(t),
  });
  const readTeams: [ReadTeam, ReadTeam] = [readTeam(teams[0]), readTeam(teams[1])];
  const read = matchupRead(readTeams);
  const board = sheetBoard(sheet);
  const checks = formChecks(board);

  const availabilityLines = wrap(
    availability?.text ?? "No linked official game report in the Dealer post.",
    118,
  );
  const leadLines = read ? wrap(read.lead, 78) : [];
  const draw: string[] = [];
  function rect(
    x: number,
    y: number,
    w: number,
    h: number,
    color: string,
    r = 0,
    stroke?: string,
  ) {
    draw.push(
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${color}"${stroke ? ` stroke="${stroke}"` : ""}/>`,
    );
  }
  function line(x: number, y: number, x2: number, y2: number, color = edge) {
    draw.push(
      `<path d="M${x} ${y}L${x2} ${y2}" stroke="${color}" fill="none"/>`,
    );
  }
  function text(
    s: string | number,
    x: number,
    y: number,
    size = 13,
    color = pale,
    weight = 500,
    anchor = "start",
  ) {
    draw.push(
      `<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}">${encode(String(s))}</text>`,
    );
  }
  function section(y: number, title: string, right?: string) {
    text(title, 38, y, 22, pale, 800);
    if (right) text(right, 1162, y, 12, muted, 800, "end");
  }

  // ---- Header ---------------------------------------------------------------
  draw.push(
    `<g transform="translate(38 24) scale(.082)">${MARK_PATHS.map(([fill, d]) => `<path fill="${fill}" d="${d}"/>`).join("")}</g>`,
  );
  text("VEGAS QUANT", 86, 47, 20, gold, 800);
  line(251, 29, 251, 53);
  text("NBA MATCHUP CHEAT SHEET", 269, 47, 16, pale, 800);
  rect(993, 27, 168, 24, "#342c1e", 5);
  text("RESEARCH ONLY", 1077, 44, 11, gold, 800, "middle");
  line(38, 66, 1162, 66);
  rect(38, 83, 1124, 132, panel, 13, edge);
  teams.forEach((t, i) => {
    const x = i === 0 ? 52 : 1040,
      label = i === 0 ? 176 : 1024,
      anchor = i === 0 ? "start" : "end";
    rect(x, 97, 108, 103, inset, 10, edge);
    // The team's original VQ emblem, drawn inline: no fetched league or team logo.
    // Its 40-unit drawing is inlined (no nested <svg>) and scaled to the 88px slot.
    const emblem = svgChildren(
      TeamBadge({ name: t.name, abbr: t.code, sport: "nba", size: 88 }),
    );
    draw.push(`<g transform="translate(${x + 10} 105) scale(2.2)">${emblem}</g>`);
    const nick = short(t),
      city = t.name.slice(0, -nick.length).trim();
    const wins = t.finals.filter((g) => g.won).length;
    text(
      (i === 0 ? "AWAY" : "HOME") + "  /  " + abbr(t.code),
      label,
      116,
      11,
      tones[i],
      800,
      anchor,
    );
    text(fit(city, 19), label, 148, 27, pale, 800, anchor);
    text(nick, label, 175, 22, pale, 700, anchor);
    text(
      t.finals.length
        ? `${wins}-${t.finals.length - wins}  |  Last ${t.finals.length} finals`
        : "No prior finals in sample",
      label,
      195,
      11,
      muted,
      600,
      anchor,
    );
  });
  line(426, 101, 426, 197);
  line(774, 101, 774, 197);
  text(date(game.tipoff).toUpperCase(), 600, 117, 13, muted, 700, "middle");
  text(time(game.tipoff), 600, 153, 32, pale, 800, "middle");
  text(
    fit(game.venue ?? "Venue unavailable", 45),
    600,
    179,
    13,
    muted,
    600,
    "middle",
  );

  // ---- Availability, right under the matchup --------------------------------
  let y = 228;
  const availH = 46 + availabilityLines.length * 20;
  rect(38, y, 1124, availH, inset, 10, edge);
  rect(54, y + 14, 92, 22, "#3a1d1d", 5);
  text("AVAILABILITY", 100, y + 30, 11, "#ffb4a8", 800, "middle");
  text(
    availability
      ? `Official NBA ${availability.label}  /  linked in the Dealer post`
      : "Coverage unavailable",
    160,
    y + 30,
    13,
    gold,
    700,
  );
  availabilityLines.forEach((v, i) =>
    text(v, 54, y + 58 + i * 20, 15, pale, 600),
  );
  y += availH + 12;

  // ---- Game lines -----------------------------------------------------------
  rect(38, y, 1124, 76, inset, 10, edge);
  text("FANDUEL", 55, y + 28, 17, mint, 800);
  text("Full game  /  Stored quotes", 55, y + 53, 11, muted);
  const marketLabels = ["SPREAD", "TOTAL", "MONEYLINE"];
  (["spreads", "totals", "h2h"] as const).forEach((m, i) => {
    const x = 266 + i * 297,
      q = quotes[m];
    line(x, y + 13, x, y + 63);
    const os =
      m === "totals"
        ? ["Over", "Under"].map((n) =>
            q?.outcomes.find((o) => marketName(o, n)),
          )
        : teams.map((t) => q?.outcomes.find((o) => marketName(o, t.name)));
    text(marketLabels[i], x + 14, y + 22, 10, muted, 800);
    const quoteText = os
      .map((o, n) =>
        o
          ? `${m === "totals" ? o.name : abbr(teams[n].code)} ${m === "spreads" ? signed(o.point) : m === "totals" ? one(o.point) : price(o.price)}`
          : null,
      )
      .filter(Boolean)
      .join("  /  ");
    text(quoteText || "No verified quote", x + 14, y + 45, 16, pale, 800);
    text(
      q
        ? `${m === "h2h" ? "" : os.map((o) => price(o?.price)).join(" / ") + "  ·  "}${time(q.time)}`
        : "—",
      x + 14,
      y + 64,
      10,
      muted,
      600,
    );
  });
  y += 104;

  // ---- The matchup read -----------------------------------------------------
  text("THE MATCHUP READ", 38, y, 13, mint, 800);
  if (read) {
    // Arial bold caps run about 0.68em per character; keep clear of the form table.
    const size = (h: string) => Math.min(32, Math.floor(760 / (h.length * 0.68)));
    text(read.headline[0], 38, y + 40, size(read.headline[0]), pale, 800);
    text(read.headline[1], 38, y + 80, size(read.headline[1]), mint, 800);
    leadLines.forEach((v, i) => text(v, 38, y + 112 + i * 22, 17, muted, 500));
  } else {
    text("NOT ENOUGH FINALS FOR A READ.", 38, y + 40, 28, pale, 800);
    leadLines.push("");
    text(
      `The read needs at least ${READ_MIN_FINALS} completed finals for each team this season.`,
      38,
      y + 72,
      17,
      muted,
    );
  }
  // Team form table
  const tx = 828;
  text(`TEAM FORM  /  LAST ${SHEET_FINALS} FINALS`, tx, y, 13, muted, 800);
  line(tx, y + 10, 1162, y + 10, pale);
  teams.forEach((t, i) =>
    text(abbr(t.code), 1042 + i * 80, y + 34, 14, tones[i], 800, "end"),
  );
  const form: [string, (t: Team) => string][] = [
    [
      "Record",
      (t) => {
        const w = t.finals.filter((g) => g.won).length;
        return t.finals.length ? `${w}-${t.finals.length - w}` : "—";
      },
    ],
    ["Points for", (t) => one(avg(t.finals.map((g) => g.points)))],
    ["Points allowed", (t) => one(avg(t.finals.map((g) => g.against)))],
    [
      "Margin",
      (t) => signed(avg(t.finals.map((g) => g.points - g.against)) ?? undefined),
    ],
  ];
  form.forEach(([label, f], i) => {
    const ry = y + 62 + i * 28;
    text(label, tx, ry, 15, pale, 600);
    teams.forEach((t, j) =>
      text(f(t), 1042 + j * 80, ry, 18, tones[j], 800, "end"),
    );
  });
  line(tx, y + 164, 1162, y + 164);
  y += Math.max(190, 120 + leadLines.length * 22);

  // ---- Where the matchup opens up -------------------------------------------
  section(y, "WHERE THE MATCHUP OPENS UP", `OPPONENT ALLOWANCE VS USUAL OUTPUT  /  LAST ${SHEET_FINALS} FINALS`);
  y += 16;
  const cards: [string, string, string, Edge | null][] = [
    ["ATTACK", "#1f8a4c", "#d9f5e3", read?.attack ?? null],
    ["CONSIDER", "#9a7a1f", "#f6ecd2", read?.consider ?? null],
    ["TIGHTER", "#1b2a24", "#dfe6e2", read?.tighter ?? null],
  ];
  cards.forEach(([kind, head, body, e], i) => {
    const x = 38 + i * 380,
      w = 364;
    rect(x, y, w, 212, body, 6);
    rect(x, y, w, 32, head, 6);
    rect(x, y + 26, w, 6, head);
    const dark = "#14231c";
    if (!e) {
      text(kind, x + 16, y + 22, 13, "#ffffff", 800);
      text("No qualifying edge in this sample.", x + 16, y + 70, 15, dark, 600);
      return;
    }
    const t = teams[e.team],
      o = teams[1 - e.team];
    const stat = edgeStatLabel(e.stat);
    text(
      `${kind}  /  ${abbr(t.code)} ${stat.toUpperCase()}`,
      x + 16,
      y + 22,
      13,
      "#ffffff",
      800,
    );
    text(
      `${abbr(o.code)} ALLOWS  /  ${stat.toUpperCase()} PER GAME`,
      x + 16,
      y + 56,
      13,
      head === "#1b2a24" ? "#4b5d55" : head,
      800,
    );
    text(one(e.allowed), x + 16, y + 98, 36, head === "#1b2a24" ? dark : head, 800);
    text(
      `${e.gap > 0 ? "+" : ""}${(e.gap * 100).toFixed(0)}% vs ${abbr(t.code)} usual`,
      x + w - 16,
      y + 98,
      16,
      dark,
      800,
      "end",
    );
    text(`${abbr(t.code)} averages ${one(e.usual)}`, x + 16, y + 122, 13, dark, 700);
    line(x + 16, y + 136, x + w - 16, y + 136, "#b9c7c0");
    if (e.leaders.length) {
      text(
        fit(e.leaders.map((l) => l.name.toUpperCase()).join(" / "), 40),
        x + 16,
        y + 160,
        13,
        dark,
        800,
      );
      text(
        `${e.leaders.map((l) => l.avg.toFixed(1)).join(" / ")} ${stat} per game, last ${SHEET_FINALS}`,
        x + 16,
        y + 182,
        13,
        "#3d4d45",
        600,
      );
    }
    text(
      e.gap > 0
        ? "The opponent gives up more than usual here."
        : "The opponent suppresses this output.",
      x + 16,
      y + 202,
      12,
      head === "#1b2a24" ? "#3d4d45" : head,
      700,
    );
  });
  y += 250;

  // ---- The player board -----------------------------------------------------
  section(y, "THE PLAYER BOARD", "FANDUEL LINES  /  HITS IN LAST 5, 10, 20");
  text(
    "Hit rates count appearances that cleared the stored line. REF marks a player with no stored line.",
    38,
    y + 24,
    13,
    muted,
  );
  y += 40;
  const col = { player: 54, line: 330, price: 470, l5: 570, l10: 640, l20: 712, read: 900 };
  rect(38, y, 1124, 34, "#0f2a1f", 4);
  for (const [k, x] of [
    ["PLAYER / TEAM", col.player],
    ["LINE", col.line],
    ["PRICE", col.price],
    ["L5", col.l5 + 20],
    ["L10", col.l10 + 22],
    ["LAST 20", col.l20],
    ["THE READ", col.read],
  ] as const)
    text(k, x, y + 22, 12, pale, 800, k === "L5" || k === "L10" ? "middle" : "start");
  y += 34;
  if (!board.length) {
    rect(38, y, 1124, 60, panel);
    text(
      "No player sample yet. Lines and hit rates appear once both rosters have completed finals.",
      54,
      y + 36,
      15,
      muted,
    );
    y += 60;
  }
  const strong = (h: number, of: number) => of > 0 && h / of >= 0.7;
  board.forEach((r: BoardRow, i) => {
    const ry = y + i * 66;
    rect(38, ry, 1124, 66, i % 2 ? panel : inset);
    rect(38, ry, 5, 66, tones[r.team]);
    rect(43, ry, 250, 66, i % 2 ? "#13261d" : "#0f1f18");
    const t = teams[r.team];
    text(fit(r.player, 22), col.player, ry + 29, 19, tones[r.team], 800);
    text(
      `${abbr(t.code)}  /  ${one(r.minutes)} avg min`,
      col.player,
      ry + 50,
      12,
      muted,
      600,
    );
    text(lineLabel(r), col.line, ry + 38, 19, pale, 800);
    text(
      r.side === "Ref" ? "REF" : price(r.price),
      col.price,
      ry + 38,
      18,
      r.side === "Ref" ? muted : pale,
      800,
    );
    if (r.side === "Ref")
      text("no stored line", col.price, ry + 54, 10, muted, 600);
    for (const [last, x, w] of [
      [5, col.l5, 44],
      [10, col.l10, 50],
    ] as const) {
      const { hit, of } = hitCount(r, last);
      if (strong(hit, of)) rect(x - 2, ry + 18, w, 30, "#1d4a33", 4);
      text(`${hit}/${of}`, x + w / 2 - 2, ry + 40, 18, strong(hit, of) ? mint : pale, 800, "middle");
    }
    const all = hitCount(r);
    text(`${all.hit}/${all.of}`, col.l20, ry + 34, 19, strong(all.hit, all.of) ? mint : pale, 800);
    text(
      all.of ? `${Math.round((100 * all.hit) / all.of)}%` : "—",
      col.l20 + 112,
      ry + 34,
      13,
      muted,
      700,
      "end",
    );
    // oldest to newest, left to right
    [...r.hits].reverse().forEach((h, k) =>
      rect(col.l20 + k * 8.4, ry + 44, 6.4, 6.4, h ? mint : miss, 1),
    );
    const recent = r.values.slice(0, 5).join(", ");
    const avg10 = avg(r.values.slice(0, 10));
    wrap(
      `Last 5 ${marketShort[r.market]}: ${recent}. Averaging ${one(avg10)} over the last ${Math.min(10, r.values.length)}.`,
      34,
    )
      .slice(0, 2)
      .forEach((v, k) => text(v, col.read, ry + 29 + k * 20, 14, pale, 500));
  });
  y += board.length * 66 + 14;
  text(
    "Green squares mark hits in up to 20 appearances, oldest to newest. Shaded splits show a hit rate of 70% or higher.",
    38,
    y + 8,
    12,
    muted,
  );
  y += 44;

  // ---- Form check -----------------------------------------------------------
  section(y, "FORM CHECK  /  THE NUMBER NEEDS CONTEXT");
  y += 16;
  checks.forEach((c, i) => {
    const x = 38 + i * 380,
      w = 364;
    rect(x, y, w, 160, "#0d1a14", 6, edge);
    rect(x, y, w, 4, tones[c.team]);
    text(fit(c.player.toUpperCase(), 26), x + 16, y + 30, 13, muted, 800);
    text(abbr(teams[c.team].code), x + w - 16, y + 30, 13, muted, 800, "end");
    text(c.count, x + 16, y + 72, 34, tones[c.team], 800);
    rect(x + w - 112, y + 50, 96, 26, "#1d4a33", 4);
    text(c.tag, x + w - 64, y + 68, 13, pale, 800, "middle");
    line(x + 16, y + 88, x + w - 16, y + 88);
    wrap(c.note, 40)
      .slice(0, 3)
      .forEach((v, k) => text(v, x + 16, y + 112 + k * 20, 15, pale, 500));
  });
  if (!checks.length)
    text("Form checks need at least ten appearances at a listed line.", 38, y + 30, 15, muted);
  y += (checks.length ? 160 : 40) + 40;

  // ---- Footer ---------------------------------------------------------------
  line(38, y, 1162, y, pale);
  const height = y + 76;
  text("PREGAME RESEARCH SNAPSHOT", 38, y + 26, 13, mint, 800);
  text(
    `${date(cutoff)}  ·  ${time(cutoff)}  |  Stored FanDuel quotes and recorded box scores. Historical hit rates are descriptive, not projections. Prices can change.`,
    38,
    y + 48,
    11,
    muted,
    600,
  );
  text("VEGASQUANT.APP", 1162, y + 26, 13, gold, 800, "end");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="${bg}"/><rect width="${width}" height="6" fill="${mint}"/><g font-family="Arial, sans-serif">${draw.join("")}</g></svg>`;
}
