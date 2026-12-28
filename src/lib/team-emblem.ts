/**
 * Original Vegas Quant team emblems: one pure, deterministic model that both the React badge
 * (components/team-badge.tsx) and server-side SVG exports draw from. No React, no DOM, no
 * network: nothing here fetches or embeds a league or club mark.
 *
 * Identity (owner visual acceptance + Elo/Codex review, Dec 28):
 * - NFL, NBA and NHL teams are identified by their canonical team code. Every provider spelling
 *   we see is mapped through an explicit alias table (ESPN "GS", "NY", "WSH", "UTAH"…), so the
 *   same team gets the same emblem on Home, every desk, live scores and exports. Each league's
 *   teams get guaranteed-distinct looks.
 * - Every other competition (college, soccer…) is identified by the ESPN team ID when the caller
 *   has it ("ncaab:espn:2509"); without it, by the normalized team name.
 * - Event IDs are never identities. TBD/TBA/UNK placeholders are unknown and get the neutral VQ
 *   emblem rather than an invented identity.
 */

export type EmblemInput = {
  name: string | null | undefined;
  abbr?: string | null;
  sport?: string | null;
  /** ESPN's team ID: the identity for competitions without a canonical code table. */
  espnId?: string | number | null;
};

const UNKNOWN = /^(tbd|tba|unk|unknown|n\/?a|to be (determined|announced))$/i;
const known = (v: string | null | undefined): v is string =>
  !!v && !!v.trim() && !UNKNOWN.test(v.trim());
const squash = (v: string) =>
  v
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase();

/** Canonical codes per league, in a fixed order that also fixes each team's look. */
const CODES: Record<string, string[]> = {
  nfl: "ARI ATL BAL BUF CAR CHI CIN CLE DAL DEN DET GB HOU IND JAX KC LV LAC LAR MIA MIN NE NO NYG NYJ PHI PIT SF SEA TB TEN WAS".split(" "),
  nba: "ATL BOS BKN CHA CHI CLE DAL DEN DET GSW HOU IND LAC LAL MEM MIA MIL MIN NOP NYK OKC ORL PHI PHX POR SAC SAS TOR UTA WAS".split(" "),
  nhl: "ANA BOS BUF CAR CBJ CGY CHI COL DAL DET EDM FLA LAK MIN MTL NJD NSH NYI NYR OTT PHI PIT SEA SJS STL TBL TOR UTA VAN VGK WPG WSH".split(" "),
};

/** Provider spellings → canonical code. Only verified one-to-one aliases. */
const ALIASES: Record<string, Record<string, string>> = {
  nfl: { WSH: "WAS", JAC: "JAX", GNB: "GB", KAN: "KC", NWE: "NE", NOR: "NO", SFO: "SF", TAM: "TB", LVR: "LV" },
  nba: { GS: "GSW", NY: "NYK", NO: "NOP", SA: "SAS", UTAH: "UTA", WSH: "WAS", PHO: "PHX", BRK: "BKN", CHO: "CHA" },
  nhl: { LA: "LAK", NJ: "NJD", SJ: "SJS", TB: "TBL", WAS: "WSH", MON: "MTL", NAS: "NSH", CLB: "CBJ", CAL: "CGY", VEG: "VGK", UTAH: "UTA" },
};

/** Full team names → canonical code, so a screen with only the name still finds the team. */
const NAMES: Record<string, Record<string, string>> = {
  nfl: {
    "Arizona Cardinals": "ARI", "Atlanta Falcons": "ATL", "Baltimore Ravens": "BAL", "Buffalo Bills": "BUF",
    "Carolina Panthers": "CAR", "Chicago Bears": "CHI", "Cincinnati Bengals": "CIN", "Cleveland Browns": "CLE",
    "Dallas Cowboys": "DAL", "Denver Broncos": "DEN", "Detroit Lions": "DET", "Green Bay Packers": "GB",
    "Houston Texans": "HOU", "Indianapolis Colts": "IND", "Jacksonville Jaguars": "JAX", "Kansas City Chiefs": "KC",
    "Las Vegas Raiders": "LV", "Los Angeles Chargers": "LAC", "Los Angeles Rams": "LAR", "Miami Dolphins": "MIA",
    "Minnesota Vikings": "MIN", "New England Patriots": "NE", "New Orleans Saints": "NO", "New York Giants": "NYG",
    "New York Jets": "NYJ", "Philadelphia Eagles": "PHI", "Pittsburgh Steelers": "PIT", "San Francisco 49ers": "SF",
    "Seattle Seahawks": "SEA", "Tampa Bay Buccaneers": "TB", "Tennessee Titans": "TEN", "Washington Commanders": "WAS",
  },
  nba: {
    "Atlanta Hawks": "ATL", "Boston Celtics": "BOS", "Brooklyn Nets": "BKN", "Charlotte Hornets": "CHA",
    "Chicago Bulls": "CHI", "Cleveland Cavaliers": "CLE", "Dallas Mavericks": "DAL", "Denver Nuggets": "DEN",
    "Detroit Pistons": "DET", "Golden State Warriors": "GSW", "Houston Rockets": "HOU", "Indiana Pacers": "IND",
    "LA Clippers": "LAC", "Los Angeles Clippers": "LAC", "Los Angeles Lakers": "LAL", "Memphis Grizzlies": "MEM",
    "Miami Heat": "MIA", "Milwaukee Bucks": "MIL", "Minnesota Timberwolves": "MIN", "New Orleans Pelicans": "NOP",
    "New York Knicks": "NYK", "Oklahoma City Thunder": "OKC", "Orlando Magic": "ORL", "Philadelphia 76ers": "PHI",
    "Phoenix Suns": "PHX", "Portland Trail Blazers": "POR", "Sacramento Kings": "SAC", "San Antonio Spurs": "SAS",
    "Toronto Raptors": "TOR", "Utah Jazz": "UTA", "Washington Wizards": "WAS",
  },
  nhl: {
    "Anaheim Ducks": "ANA", "Boston Bruins": "BOS", "Buffalo Sabres": "BUF", "Carolina Hurricanes": "CAR",
    "Columbus Blue Jackets": "CBJ", "Calgary Flames": "CGY", "Chicago Blackhawks": "CHI", "Colorado Avalanche": "COL",
    "Dallas Stars": "DAL", "Detroit Red Wings": "DET", "Edmonton Oilers": "EDM", "Florida Panthers": "FLA",
    "Los Angeles Kings": "LAK", "Minnesota Wild": "MIN", "Montreal Canadiens": "MTL", "Montréal Canadiens": "MTL",
    "New Jersey Devils": "NJD", "Nashville Predators": "NSH", "New York Islanders": "NYI", "New York Rangers": "NYR",
    "Ottawa Senators": "OTT", "Philadelphia Flyers": "PHI", "Pittsburgh Penguins": "PIT", "Seattle Kraken": "SEA",
    "San Jose Sharks": "SJS", "St. Louis Blues": "STL", "Tampa Bay Lightning": "TBL", "Toronto Maple Leafs": "TOR",
    "Utah Mammoth": "UTA", "Utah Hockey Club": "UTA", "Vancouver Canucks": "VAN", "Vegas Golden Knights": "VGK",
    "Winnipeg Jets": "WPG", "Washington Capitals": "WSH",
  },
};
// Explicit nickname aliases used by existing short-name schedule readers; no suffix/fuzzy guess.
const SHORT_NAMES: Record<string,string> = {
  nfl:"Cardinals:ARI Falcons:ATL Ravens:BAL Bills:BUF Panthers:CAR Bears:CHI Bengals:CIN Browns:CLE Cowboys:DAL Broncos:DEN Lions:DET Packers:GB Texans:HOU Colts:IND Jaguars:JAX Chiefs:KC Raiders:LV Chargers:LAC Rams:LAR Dolphins:MIA Vikings:MIN Patriots:NE Saints:NO Giants:NYG Jets:NYJ Eagles:PHI Steelers:PIT 49ers:SF Seahawks:SEA Buccaneers:TB Titans:TEN Commanders:WAS",
  nba:"Hawks:ATL Celtics:BOS Nets:BKN Hornets:CHA Bulls:CHI Cavaliers:CLE Mavericks:DAL Nuggets:DEN Pistons:DET Warriors:GSW Rockets:HOU Pacers:IND Clippers:LAC Lakers:LAL Grizzlies:MEM Heat:MIA Bucks:MIL Timberwolves:MIN Pelicans:NOP Knicks:NYK Thunder:OKC Magic:ORL 76ers:PHI Suns:PHX TrailBlazers:POR Kings:SAC Spurs:SAS Raptors:TOR Jazz:UTA Wizards:WAS",
  nhl:"Ducks:ANA Bruins:BOS Sabres:BUF Hurricanes:CAR BlueJackets:CBJ Flames:CGY Blackhawks:CHI Avalanche:COL Stars:DAL RedWings:DET Oilers:EDM Panthers:FLA Kings:LAK Wild:MIN Canadiens:MTL Devils:NJD Predators:NSH Islanders:NYI Rangers:NYR Senators:OTT Flyers:PHI Penguins:PIT Kraken:SEA Sharks:SJS Blues:STL Lightning:TBL MapleLeafs:TOR Mammoth:UTA Canucks:VAN GoldenKnights:VGK Jets:WPG Capitals:WSH",
};
const NAME_CODES: Record<string, Map<string, string>> = Object.fromEntries(
  Object.entries(NAMES).map(([league, m]) => [
    league,
    new Map([...Object.entries(m).map(([n, c]) => [squash(n), c] as [string,string]), ...SHORT_NAMES[league].split(" ").map(pair=>pair.split(":") as [string,string]).map(([n,c])=>[squash(n),c] as [string,string])]),
  ]),
);

/** The league's canonical code for a provider abbreviation or full team name, or null. */
export function canonicalCode(
  sport: string,
  abbr: string | null | undefined,
  name?: string | null,
) {
  const codes = CODES[sport];
  if (!codes) return null;
  const named=known(name)?NAME_CODES[sport]?.get(squash(name))??null:null;
  if (known(abbr)) {
    const a = squash(abbr);
    const code = ALIASES[sport]?.[a] ?? a;
    if (codes.includes(code)) return named&&named!==code?null:code;
  }
  return named;
}

/** The short identifier printed on the emblem. */
export function badgeText(name: string, abbr?: string | null) {
  const given = known(abbr) ? abbr.trim() : "";
  if (given) return given.slice(0, 4).toUpperCase();
  const words = name
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return "?";
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words
    .slice(0, 3)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

/** The canonical identity an emblem is derived from; null when the team is not identified. */
export function emblemKey({ name, abbr, sport, espnId }: EmblemInput): string | null {
  const league = (sport || "any").toLowerCase();
  if (!known(name) && !known(abbr)) return null;
  if (CODES[league]) {
    const code = canonicalCode(league, abbr, name);
    if (code) return `${league}:${code}`;
    return null;
  } else {
    const id = espnId == null ? "" : String(espnId).trim();
    if (/^\d{1,9}$/.test(id)) return `${league}:espn:${id}`;
  }
  const who = squash(known(name) ? name : (abbr as string));
  return who ? `${league}:name:${who}` : null;
}

/** FNV-1a, 32-bit: small, stable and well spread for short keys. */
export function emblemHash(key: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

// [field, accent, ink]. Each pair keeps ink/field contrast at or above 4.5:1.
export const PALETTES: [string, string, string][] = [
  ["#0B3D2E", "#E5B85C", "#FFFFFF"],
  ["#1D2B64", "#F28C28", "#FFFFFF"],
  ["#5B1A33", "#F4C95D", "#FFFFFF"],
  ["#0F4C81", "#9AD1F5", "#FFFFFF"],
  ["#2A2A2E", "#E63946", "#FFFFFF"],
  ["#5E1A8A", "#FFD54F", "#FFFFFF"],
  ["#004D40", "#80CBC4", "#FFFFFF"],
  ["#9B1B1B", "#FFE082", "#FFFFFF"],
  ["#1B5E20", "#C5E1A5", "#FFFFFF"],
  ["#263238", "#4FC3F7", "#FFFFFF"],
  ["#4A2A22", "#FF8A65", "#FFFFFF"],
  ["#0D47A1", "#FFCA28", "#FFFFFF"],
  ["#4A148C", "#80DEEA", "#FFFFFF"],
  ["#880E4F", "#F8BBD0", "#FFFFFF"],
  ["#B33F00", "#1A237E", "#FFFFFF"],
  ["#F2B705", "#1F1F1F", "#1F1F1F"],
  ["#00695C", "#FFAB40", "#FFFFFF"],
  ["#37474F", "#CFD8DC", "#FFFFFF"],
  ["#1A237E", "#EF5350", "#FFFFFF"],
  ["#A61E1E", "#263238", "#FFFFFF"],
  ["#2E6B30", "#FFEB3B", "#FFFFFF"],
  ["#283593", "#E0E0E0", "#FFFFFF"],
  ["#9C1450", "#FFD180", "#FFFFFF"],
  ["#005C61", "#FFD54F", "#FFFFFF"],
];

const SHAPES = [
  // shield
  "M20 2 L36 7 V19 C36 29 29 35 20 38 C11 35 4 29 4 19 V7 Z",
  // hexagon
  "M20 2 L36 11 V29 L20 38 L4 29 V11 Z",
  // roundel
  "M20 2 A18 18 0 1 1 19.99 2 Z",
  // octagon
  "M13.5 2 H26.5 L38 13.5 V26.5 L26.5 38 H13.5 L2 26.5 V13.5 Z",
  // rounded square
  "M12 2 H28 A10 10 0 0 1 38 12 V28 A10 10 0 0 1 28 38 H12 A10 10 0 0 1 2 28 V12 A10 10 0 0 1 12 2 Z",
];

/** One drawing primitive: an SVG element name and its (SVG-spelled) attributes. */
export type EmblemPrim = { tag: "path" | "rect" | "circle"; attrs: Record<string, string | number> };

/** Geometric motifs, drawn in the accent color inside the shape. */
const MOTIFS: ((c: string) => EmblemPrim[])[] = [
  (c) => [{ tag: "path", attrs: { d: "M-2 31 L31 -2 H40 V4 L4 40 H-2 Z", fill: c, opacity: 0.9 } }],
  (c) => [{ tag: "path", attrs: { d: "M0 29 L20 19 L40 29 V40 H0 Z", fill: c } }],
  (c) => [{ tag: "rect", attrs: { x: 0, y: 27, width: 40, height: 6, fill: c } }],
  (c) => [{ tag: "rect", attrs: { x: 20, y: 0, width: 20, height: 40, fill: c, opacity: 0.35 } }],
  (c) => [{ tag: "circle", attrs: { cx: 20, cy: 20, r: 13.5, fill: "none", stroke: c, "stroke-width": 2 } }],
  (c) => [{ tag: "path", attrs: { d: "M7 0 H33 L20 11 Z", fill: c } }],
  (c) => [
    { tag: "rect", attrs: { x: 7, y: 0, width: 3, height: 40, fill: c } },
    { tag: "rect", attrs: { x: 30, y: 0, width: 3, height: 40, fill: c } },
  ],
  (c) => [{ tag: "path", attrs: { d: "M0 0 H16 L0 16 Z M40 40 H24 L40 24 Z", fill: c } }],
];
export const MOTIF_COUNT = MOTIFS.length;
const LEAGUE_OFFSET: Record<string, number> = { nfl: 0, nba: 7, nhl: 13 };

/** Palette, shape and motif indices for a key. Teams in a coded league never share a look. */
export function emblemLook(key: string) {
  const [league, code] = key.split(":");
  const index = CODES[league]?.indexOf(code) ?? -1;
  if (index >= 0) {
    // (i mod 24, i mod 5) is unique for i < 120: every coded team in a league differs.
    const i = index + LEAGUE_OFFSET[league];
    return { palette: i % PALETTES.length, shape: i % SHAPES.length, motif: (i * 3 + 1) % MOTIFS.length };
  }
  const h = emblemHash(key);
  return {
    palette: h % PALETTES.length,
    shape: (h >>> 8) % SHAPES.length,
    motif: (h >>> 16) % MOTIFS.length,
  };
}

export type EmblemModel =
  | { unknown: true; key: null; label: "VQ" }
  | {
      unknown: false;
      key: string;
      label: string;
      field: string;
      accent: string;
      ink: string;
      shape: string;
      motif: EmblemPrim[];
      fontSize: number;
      textLength: number | null;
    };

/** Everything needed to draw a team's emblem in a 40×40 box. */
export function emblemModel(input: EmblemInput): EmblemModel {
  const key = emblemKey(input);
  if (!key) return { unknown: true, key: null, label: "VQ" };
  const league = key.split(":")[0];
  const code = canonicalCode(league, input.abbr, input.name);
  // A source ID has stable geometry; its varying abbreviation is not a verified canonical label.
  // The surrounding row preserves the full team name; use the VQ mark until a reviewed code exists.
  const label = code ?? (key.includes(":espn:") ? "VQ" : badgeText(input.name ?? "", null));
  const look = emblemLook(key);
  const [field, accent, ink] = PALETTES[look.palette];
  const n = label.length;
  return {
    unknown: false,
    key,
    label,
    field,
    accent,
    ink,
    shape: SHAPES[look.shape],
    motif: MOTIFS[look.motif](accent),
    fontSize: n <= 2 ? 14 : n === 3 ? 11 : 8.6,
    // Widest the identifier may run, so it never reaches the shape's edge.
    textLength: n <= 2 ? null : n === 3 ? 25 : 27,
  };
}

const xml = (v: string | number) =>
  String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const el = (tag: string, attrs: Record<string, string | number | null | undefined>, body = "") =>
  `<${tag}${Object.entries(attrs)
    .filter(([, v]) => v != null)
    .map(([k, v]) => ` ${k}="${xml(v as string | number)}"`)
    .join("")}>${body}</${tag}>`;

/** A safe XML id fragment. */
const idPart = (v: string) => v.replace(/[^A-Za-z0-9_-]/g, "-");

/**
 * The emblem's drawing in the 40×40 box as SVG markup, for embedding in a larger SVG (exports).
 * `idPrefix` must be unique within the document so clip paths never collide.
 */
export function emblemSvgBody(input: EmblemInput, idPrefix: string) {
  const m = emblemModel(input);
  if (m.unknown)
    return (
      el("circle", { cx: 20, cy: 20, r: 18, fill: "#22131A", stroke: "#D4A24C", "stroke-width": 1.5, "stroke-dasharray": "3 2.5" }) +
      el("text", { x: 20, y: 20.5, "text-anchor": "middle", "dominant-baseline": "central", fill: "#D4A24C", "font-size": 11, "font-weight": 800 }, "VQ")
    );
  const clip = `${idPart(idPrefix)}-clip`;
  return (
    el("defs", {}, el("clipPath", { id: clip }, el("path", { d: m.shape }))) +
    el("path", { d: m.shape, fill: m.field }) +
    el("g", { "clip-path": `url(#${clip})` }, m.motif.map((p) => el(p.tag, p.attrs)).join("")) +
    el("path", { d: m.shape, fill: "none", stroke: m.accent, "stroke-width": 1.6 }) +
    el(
      "text",
      {
        x: 20,
        y: 20.5,
        "text-anchor": "middle",
        "dominant-baseline": "central",
        fill: m.ink,
        stroke: m.field,
        "stroke-width": 2.4,
        "paint-order": "stroke",
        "font-size": m.fontSize,
        textLength: m.textLength,
        lengthAdjust: m.textLength == null ? null : "spacingAndGlyphs",
        "font-weight": 850,
      },
      xml(m.label),
    )
  );
}

/** A standalone emblem SVG document. */
export function emblemSvg(input: EmblemInput, size = 40, idPrefix = "vqe") {
  return el(
    "svg",
    { xmlns: "http://www.w3.org/2000/svg", width: size, height: size, viewBox: "0 0 40 40" },
    emblemSvgBody(input, idPrefix),
  );
}

