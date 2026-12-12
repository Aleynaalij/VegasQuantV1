/**
 * Premier League lineups from ESPN's public match summary (the same site.api.espn.com feed the
 * soccer fixtures come from). Clubs announce their XI about an hour before kickoff; until then
 * ESPN's rosters are empty and the lineup is "pending". Identity and position only: never a
 * prediction, and no predicted XI is shown.
 */
export type LineupPlayer = {
  id?: string;
  name: string;
  /** Squad number, or null. */
  number: string | null;
  /** ESPN position code: G, CD-L, LB, AM, F… */
  pos: string | null;
  /** ESPN formation slot (1 = goalkeeper), used to order the XI back to front. */
  place: number | null;
};
export type LineupSide = {
  side: "home" | "away";
  abbr: string;
  formation: string | null;
  starters: LineupPlayer[];
  bench: LineupPlayer[];
};
export type Lineups =
  | { state: "pending"; retrievedAt: string }
  | { state: "confirmed"; teams: LineupSide[]; retrievedAt: string };

type Raw = {
  rosters?: {
    homeAway?: string;
    formation?: string;
    team?: { abbreviation?: string };
    roster?: {
      starter?: boolean;
      jersey?: string;
      formationPlace?: string;
      position?: { abbreviation?: string };
      athlete?: { id?: string; displayName?: string };
    }[];
  }[];
};

const text = (v: unknown, max = 60) =>
  typeof v === "string" && v.trim() && v.length <= max ? v.trim() : null;

/** Parse ESPN's summary. Confirmed only when both clubs list exactly eleven starters. */
export function parseLineups(raw: Raw, retrievedAt: string): Lineups {
  const teams: LineupSide[] = [];
  for (const t of raw.rosters ?? []) {
    const side =
      t.homeAway === "home" || t.homeAway === "away" ? t.homeAway : null;
    if (!side) continue;
    const players = (t.roster ?? []).flatMap((p) => {
      const name = text(p.athlete?.displayName);
      if (!name) return [];
      const n = text(p.jersey, 3);
      const place = Number(p.formationPlace);
      return [
        {
          starter: p.starter === true,
          player: {
            id: p.athlete?.id,
            name,
            number: n && /^\d{1,2}$/.test(n) ? n : null,
            pos: text(p.position?.abbreviation, 8),
            place: Number.isInteger(place) && place > 0 ? place : null,
          },
        },
      ];
    });
    const starters = players
      .filter((p) => p.starter)
      .map((p) => p.player)
      .sort((a, b) => (a.place ?? 99) - (b.place ?? 99));
    const formation = text(t.formation, 12);
    teams.push({
      side,
      abbr: text(t.team?.abbreviation, 6) ?? side.toUpperCase(),
      formation:
        formation && /^\d(-\d){2,4}$/.test(formation) ? formation : null,
      starters,
      bench: players.filter((p) => !p.starter).map((p) => p.player),
    });
  }
  const sides = new Set(teams.map((t) => t.side));
  if (
    sides.size !== 2 ||
    teams.length !== 2 ||
    teams.some((t) => t.starters.length !== 11)
  )
    return { state: "pending", retrievedAt };
  teams.sort(
    (a, b) => (a.side === "home" ? 0 : 1) - (b.side === "home" ? 0 : 1),
  );
  return { state: "confirmed", teams, retrievedAt };
}

/** Whether to ask for lineups yet: from 2 hours before kickoff until 3 hours after. */
export function lineupWindow(start: string, now: number) {
  const t = Date.parse(start);
  return (
    Number.isFinite(t) && now >= t - 2 * 3600_000 && now <= t + 3 * 3600_000
  );
}

/**
 * The XI back to front by ESPN position code: goalkeeper, defence, midfield, attack. ESPN's
 * formation slot numbers are not in row order, so rows come from the position, left to right.
 */
export function rows(side: LineupSide): LineupPlayer[][] {
  const line = (pos: string | null) => {
    const p = (pos ?? "").toUpperCase();
    if (p === "G" || p === "GK") return 0;
    if (/^(CD|D|SW|LB|RB|LWB|RWB|CB)(-|$)/.test(p)) return 1;
    if (/^(DM|CM|LM|RM|M)(-|$)/.test(p)) return 2;
    if (/^(AM)(-|$)/.test(p)) return 3;
    if (/^(F|CF|S|ST|LW|RW|LF|RF)(-|$)/.test(p)) return 4;
    return 2;
  };
  const lane = (pos: string | null) => {
    const p = (pos ?? "").toUpperCase();
    if (/^L/.test(p)) return 0; // LB, LWB, LM, LW: touchline
    if (/-L$/.test(p)) return 1; // CD-L, AM-L: left of centre
    if (/^R/.test(p)) return 4;
    if (/-R$/.test(p)) return 3;
    return 2;
  };
  const out: LineupPlayer[][] = [[], [], [], [], []];
  for (const p of side.starters) out[line(p.pos)].push(p);
  return out
    .map((r) => r.sort((a, b) => lane(a.pos) - lane(b.pos)))
    .filter((r) => r.length);
}

export type LineupStatus = "starting" | "bench" | "out";

/**
 * Where a book's player name sits in the confirmed teams: in an XI, on a bench, or (only when his
 * club is known to be in this match) left out. Null while lineups are pending or the name cannot
 * be matched to one player. Matching: same folded name, or one name's words all in the other's
 * (two words at least), or same surname and first initial; it must point to exactly one player.
 */
export function lineupStatus(
  player: string,
  lineups: Lineups | null,
  clubSide: "home" | "away" | null,
): LineupStatus | null {
  if (lineups?.state !== "confirmed") return null;
  const fold = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter(Boolean);
  const want = fold(player);
  if (!want.length) return null;
  const all = lineups.teams.flatMap((t) => [
    ...t.starters.map((p) => ({ w: fold(p.name), s: "starting" as const })),
    ...t.bench.map((p) => ({ w: fold(p.name), s: "bench" as const })),
  ]);
  const pick = (ok: (w: string[]) => boolean) => {
    const hits = all.filter((p) => ok(p.w));
    return hits.length === 1 ? hits[0].s : hits.length > 1 ? "many" : null;
  };
  const exact = pick((w) => w.join(" ") === want.join(" "));
  if (exact) return exact === "many" ? null : exact;
  const nested = pick((w) => {
    const [a, b] = w.length <= want.length ? [w, want] : [want, w];
    return a.length >= 2 && a.every((x) => b.includes(x));
  });
  if (nested) return nested === "many" ? null : nested;
  const initial = pick(
    (w) =>
      want.length >= 2 &&
      w.length >= 2 &&
      w[w.length - 1] === want[want.length - 1] &&
      w[0][0] === want[0][0],
  );
  if (initial) return initial === "many" ? null : initial;
  return clubSide ? "out" : null;
}
