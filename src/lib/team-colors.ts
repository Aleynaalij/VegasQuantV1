/**
 * Team colors for the replay screens: [primary, secondary] as hex. Keys are the abbreviations
 * each replay source uses (nflverse for NFL, ESPN for NBA). Colors only; no logos or marks.
 */
export const NFL_COLORS: Record<string, [string, string]> = {
  ARI: ["#97233F", "#FFB612"],
  ATL: ["#A71930", "#000000"],
  BAL: ["#241773", "#9E7C0C"],
  BUF: ["#00338D", "#C60C30"],
  CAR: ["#0085CA", "#101820"],
  CHI: ["#0B162A", "#C83803"],
  CIN: ["#FB4F14", "#000000"],
  CLE: ["#311D00", "#FF3C00"],
  DAL: ["#003594", "#869397"],
  DEN: ["#FB4F14", "#002244"],
  DET: ["#0076B6", "#B0B7BC"],
  GB: ["#203731", "#FFB612"],
  HOU: ["#03202F", "#A71930"],
  IND: ["#002C5F", "#A2AAAD"],
  JAX: ["#006778", "#D7A22A"],
  KC: ["#E31837", "#FFB81C"],
  LA: ["#003594", "#FFA300"],
  LAC: ["#0080C6", "#FFC20E"],
  LV: ["#000000", "#A5ACAF"],
  MIA: ["#008E97", "#FC4C02"],
  MIN: ["#4F2683", "#FFC62F"],
  NE: ["#002244", "#C60C30"],
  NO: ["#D3BC8D", "#101820"],
  NYG: ["#0B2265", "#A71930"],
  NYJ: ["#125740", "#FFFFFF"],
  PHI: ["#004C54", "#A5ACAF"],
  PIT: ["#FFB612", "#101820"],
  SEA: ["#002244", "#69BE28"],
  SF: ["#AA0000", "#B3995D"],
  TB: ["#D50A0A", "#34302B"],
  TEN: ["#0C2340", "#4B92DB"],
  WAS: ["#5A1414", "#FFB612"],
};

export const NBA_COLORS: Record<string, [string, string]> = {
  ATL: ["#E03A3E", "#C1D32F"],
  BKN: ["#000000", "#FFFFFF"],
  BOS: ["#007A33", "#BA9653"],
  CHA: ["#1D1160", "#00788C"],
  CHI: ["#CE1141", "#000000"],
  CLE: ["#860038", "#FDBB30"],
  DAL: ["#00538C", "#B8C4CA"],
  DEN: ["#0E2240", "#FEC524"],
  DET: ["#C8102E", "#1D42BA"],
  GS: ["#1D428A", "#FFC72C"],
  HOU: ["#CE1141", "#C4CED4"],
  IND: ["#002D62", "#FDBB30"],
  LAC: ["#C8102E", "#1D428A"],
  LAL: ["#552583", "#FDB927"],
  MEM: ["#5D76A9", "#12173F"],
  MIA: ["#98002E", "#F9A01B"],
  MIL: ["#00471B", "#EEE1C6"],
  MIN: ["#0C2340", "#78BE20"],
  NO: ["#0C2340", "#C8102E"],
  NY: ["#006BB6", "#F58426"],
  OKC: ["#007AC1", "#EF3B24"],
  ORL: ["#0077C0", "#C4CED4"],
  PHI: ["#006BB6", "#ED174C"],
  PHX: ["#1D1160", "#E56020"],
  POR: ["#E03A3E", "#000000"],
  SAC: ["#5A2D81", "#63727A"],
  SA: ["#C4CED4", "#000000"],
  TOR: ["#CE1141", "#000000"],
  UTAH: ["#002B5C", "#F9A01B"],
  WSH: ["#002B5C", "#E31837"],
};

const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

export type Kit = { fill: string; trim: string; text: string };

/**
 * A team's kit: jersey fill, trim and a number color that stays readable (secondary when it
 * contrasts enough, otherwise white or near-black). Unknown teams get a neutral kit.
 */
export function kit(colors: Record<string, [string, string]>, abbr: string, away = false): Kit {
  const pair = colors[abbr];
  if (!pair) return away ? { fill: "#f2f2f2", trim: "#333", text: "#15110a" } : { fill: "#333", trim: "#ccc", text: "#fff" };
  const [primary, secondary] = pair;
  const text =
    contrast(primary, secondary) >= 3 ? secondary : contrast(primary, "#ffffff") >= 3 ? "#ffffff" : "#15110a";
  return { fill: primary, trim: secondary, text };
}

/** Two kits that don't clash: if both primaries are close, the away team wears its secondary. */
export function matchKits(colors: Record<string, [string, string]>, home: string, away: string) {
  const h = kit(colors, home);
  let a = kit(colors, away, true);
  if (contrast(h.fill, a.fill) < 1.6 && colors[away]) {
    const [p, s] = colors[away];
    a = { fill: s, trim: p, text: contrast(s, p) >= 3 ? p : contrast(s, "#ffffff") >= 3 ? "#ffffff" : "#15110a" };
  }
  return { home: h, away: a };
}
