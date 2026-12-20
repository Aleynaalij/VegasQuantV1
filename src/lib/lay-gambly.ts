import {
  inclusiveCopy,
  layLineCurrent,
  legClosed,
  type SlipLeg,
} from "./lay-slip";

const stats = {
  nba: { PTS: "points", REB: "rebounds" },
  nhl: { PTS: "points", GOALS: "goals", SOG: "shots on goal" },
  nfl: {
    "PASS YDS": "passing yards",
    "RUSH YDS": "rushing yards",
    "REC YDS": "receiving yards",
    REC: "receptions",
    "PASS TD": "passing touchdowns",
  },
} as const;

const gameDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "America/New_York",
});

const clean = (text: string) => text.trim().replace(/\s+/g, " ");

/** Copy-ready selection text only; no account metadata, prices, links, or automatic transmission. */
export function gamblySlipSelection(
  slip: readonly (SlipLeg & { sport?: string })[],
  now: number,
): string | null {
  if (slip.length < 2) return null;
  const lines: string[] = [];
  for (const leg of slip) {
    const sport = leg.sport ?? "nba";
    if (sport !== "nba" && sport !== "nhl" && sport !== "nfl") return null;
    if (
      legClosed(leg, now) ||
      (sport === "nba"
        ? !layLineCurrent(leg.observedAt, leg.tipoff, now)
        : !leg.expiresAt)
    )
      return null;
    const market = (stats[sport] as Readonly<Record<string, string>>)[
      clean(leg.stat).toUpperCase()
    ];
    const player = clean(leg.player);
    const game = clean(leg.game);
    if (!market || !player || !game || !Number.isFinite(leg.line)) return null;
    if (leg.inclusive) {
      lines.push(inclusiveCopy(leg));
      continue;
    }
    lines.push(
      `${sport.toUpperCase()}: ${player} ${leg.side} ${leg.line} ${market} (${game}, ${gameDate.format(new Date(leg.tipoff))} ET)`,
    );
  }
  return lines.join("\n");
}
