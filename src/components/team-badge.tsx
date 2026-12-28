/**
 * Original Vegas Quant team emblems (owner visual acceptance, Dec 28).
 *
 * Every team gets its own emblem, built only from VQ's own parts: one of five original shapes,
 * one of eight geometric motifs and one of twenty-four high-contrast palettes, with the team's
 * short factual identifier on top. The choice is a pure function of the team's canonical key
 * (sport + abbreviation, or sport + name), so a team looks the same on every screen and in every
 * sport view. No league or club marks, crests, colors-as-identity or remote images are used, and
 * nothing is fetched. A team whose identity is genuinely unknown gets the neutral VQ emblem rather
 * than an invented one.
 */

import type { ReactNode } from "react";

export function badgeText(name: string, abbr?: string | null) {
  const given = abbr?.trim();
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

const UNKNOWN = /^(tbd|tba|unk|unknown|n\/?a|to be (determined|announced))$/i;

/**
 * The canonical key an emblem is derived from; null when the team is not identified.
 *
 * A stable provider team ID wins when the caller has one ("nba:id:1610612738"), so a team keeps
 * one emblem however its name or abbreviation is spelled on a given screen. Without an ID the
 * key falls back to the abbreviation, then the name. TBD/TBA/UNK placeholders, in either field,
 * are unknown and get the neutral emblem.
 */
export function emblemKey(
  name: string | null | undefined,
  abbr?: string | null,
  sport?: string | null,
  id?: string | number | null,
): string | null {
  const league = (sport || "any").toLowerCase();
  const n = name?.trim() ?? "";
  const a = abbr?.trim() ?? "";
  const known = (v: string) => !!v && !UNKNOWN.test(v);
  if (!known(n) && !known(a)) return null;
  const stable = id == null ? "" : String(id).trim();
  if (stable && known(stable)) return `${league}:id:${stable}`;
  const who = (known(a) ? a : n)
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase();
  if (!who) return null;
  return `${league}:${who}`;
}

/** FNV-1a, 32-bit: small, stable and well spread for short keys. */
function hash(key: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

// [field, accent, ink]. Each pair keeps ink/field contrast at or above 4.5:1.
const PALETTES: [string, string, string][] = [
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

/** Geometric motifs, drawn in the accent color inside the shape. */
const MOTIFS: ((accent: string) => ReactNode)[] = [
  // diagonal sash
  (c) => <path d="M-2 31 L31 -2 H40 V4 L4 40 H-2 Z" fill={c} opacity={0.9} />,
  // chevron
  (c) => <path d="M0 29 L20 19 L40 29 V40 H0 Z" fill={c} />,
  // lower band
  (c) => <rect x={0} y={27} width={40} height={6} fill={c} />,
  // split field
  (c) => <rect x={20} y={0} width={20} height={40} fill={c} opacity={0.35} />,
  // inner ring
  (c) => <circle cx={20} cy={20} r={13.5} fill="none" stroke={c} strokeWidth={2} />,
  // top peak
  (c) => <path d="M7 0 H33 L20 11 Z" fill={c} />,
  // twin stripes
  (c) => (
    <>
      <rect x={7} y={0} width={3} height={40} fill={c} />
      <rect x={30} y={0} width={3} height={40} fill={c} />
    </>
  ),
  // corner star burst
  (c) => <path d="M0 0 H16 L0 16 Z M40 40 H24 L40 24 Z" fill={c} />,
];

export function emblemFor(key: string) {
  const h = hash(key);
  return {
    palette: PALETTES[h % PALETTES.length],
    shape: SHAPES[(h >>> 8) % SHAPES.length],
    motif: (h >>> 16) % MOTIFS.length,
  };
}

const textSize = (len: number) => (len <= 2 ? 14 : len === 3 ? 11 : 8.6);
/** Widest the identifier may run, so it never reaches the shape's edge. */
const textWidth = (len: number) => (len <= 2 ? undefined : len === 3 ? 25 : 27);

export default function TeamBadge({
  name,
  abbr,
  sport,
  teamId,
  size = 40,
  className,
}: {
  name: string;
  abbr?: string | null;
  /** The team's league, so the same abbreviation in two sports gets two emblems. */
  sport?: string | null;
  /** The provider's stable team ID, when known: the emblem then never depends on spelling. */
  teamId?: string | number | null;
  size?: number;
  /** Extra classes for the host layout, so older desk rules keep sizing the mark. */
  className?: string;
}) {
  const key = emblemKey(name, abbr, sport, teamId);
  if (!key) {
    // Genuinely unknown: the neutral VQ emblem, never an invented identity.
    return (
      <svg
        className={className ? `vq-team-badge ${className}` : "vq-team-badge"}
        data-unknown=""
        width={size}
        height={size}
        viewBox="0 0 40 40"
        aria-hidden="true"
      >
        <circle cx={20} cy={20} r={18} fill="#22131A" stroke="#D4A24C" strokeWidth={1.5} strokeDasharray="3 2.5" />
        <text x={20} y={20.5} textAnchor="middle" dominantBaseline="central" fill="#D4A24C" fontSize={11} fontWeight={800}>
          VQ
        </text>
      </svg>
    );
  }
  const text = badgeText(name, abbr && !UNKNOWN.test(abbr.trim()) ? abbr : null);
  const { palette, shape, motif } = emblemFor(key);
  const [field, accent, ink] = palette;
  const clip = `vqe-${hash(key).toString(36)}`;
  return (
    <svg
      className={className ? `vq-team-badge ${className}` : "vq-team-badge"}
      data-emblem={key}
      width={size}
      height={size}
      viewBox="0 0 40 40"
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clip}>
          <path d={shape} />
        </clipPath>
      </defs>
      <path d={shape} fill={field} />
      <g clipPath={`url(#${clip})`}>{MOTIFS[motif](accent)}</g>
      <path d={shape} fill="none" stroke={accent} strokeWidth={1.6} />
      <text
        x={20}
        y={20.5}
        textAnchor="middle"
        dominantBaseline="central"
        fill={ink}
        stroke={field}
        strokeWidth={2.4}
        paintOrder="stroke"
        fontSize={textSize(text.length)}
        textLength={textWidth(text.length)}
        lengthAdjust="spacingAndGlyphs"
        fontWeight={850}
      >
        {text}
      </text>
    </svg>
  );
}
