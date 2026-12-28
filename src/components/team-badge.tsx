/**
 * An original Vegas Quant team badge: the team's short abbreviation in a quiet circle. No league or
 * club marks, colors or crests (Mike/Elo design contract, Dec 28), so it is safe on every sport,
 * signed in or out, and in exports.
 */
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

export default function TeamBadge({
  name,
  abbr,
  size = 40,
}: {
  name: string;
  abbr?: string | null;
  size?: number;
}) {
  const text = badgeText(name, abbr);
  return (
    <span
      className="vq-team-badge"
      data-len={text.length}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {text}
    </span>
  );
}
