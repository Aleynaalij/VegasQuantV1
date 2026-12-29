/**
 * Premier League player cards (Mike, Dec 12): the best anytime-goalscorer and shots-on-target
 * prices per player across books, with an ESPN headshot where ESPN has one and the original VQ emblem
 * otherwise. Identity comes from ESPN club rosters (soccer-portraits.json): a player gets a club,
 * and so a photo or emblem, only when exactly one roster entry of the two clubs in that match carries
 * his name (or, failing that, a shorter or fuller form of it: see identify). Anyone else keeps his prices but shows initials, never a guessed face or club.
 */
import registry from "./soccer-portraits.json";
import { faceKey } from "./zone-faces";
import { playerKey } from "./best-price";
import type { SportGame } from "./sport-contract";
import type { MatchProps, PropRow } from "./soccer-desk";

export type RosterEntry = {
  id: string;
  club: string;
  photo: boolean;
  /** Squad number from ESPN, or "" when ESPN lists none. */
  jersey?: string;
};
export type SoccerCard = {
  gameId: string;
  game: SportGame;
  player: string;
  /** The player's side in this match, when his identity is unambiguous. */
  club: {
    id: string;
    abbr: string;
    side: "home" | "away";
    /** Club colour (#rrggbb) for the no-photo card, or null. */
    color: string | null;
    /** Squad number, or null when ESPN lists none. */
    number: string | null;
  } | null;
  photo: string | null;
  scorer: PropRow | null;
  /** His lowest shots-on-target line (1+ before 2+). */
  shots: PropRow | null;
  assist: PropRow | null;
};

let index: Map<string, RosterEntry[]> | null = null;
/** ESPN roster entries keyed by folded name (faceKey). */
export function roster() {
  if (index) return index;
  index = new Map();
  const players = registry.players as unknown as Record<
    string,
    [string, string, number, string?][]
  >;
  for (const [name, list] of Object.entries(players))
    for (const [id, club, photo, jersey] of list) {
      const k = faceKey(name);
      index.set(k, [
        ...(index.get(k) ?? []),
        { id, club, photo: photo === 1, jersey: jersey ?? "" },
      ]);
    }
  return index;
}

/** Club colour from the ESPN registry (#rrggbb), or null. */
export function clubColor(clubId: string) {
  const c = (registry as { colors?: Record<string, string> }).colors?.[clubId];
  return c && /^#[0-9a-f]{6}$/.test(c) ? c : null;
}

const PARTICLES = new Set([
  "van",
  "von",
  "de",
  "da",
  "dos",
  "das",
  "di",
  "del",
  "der",
  "le",
  "la",
  "ten",
  "ter",
]);
/** The name a shirt would carry: the last word, keeping particles ("van Dijk", "De Bruyne"). */
export function shirtName(player: string) {
  const w = player.trim().split(/\s+/);
  let i = w.length - 1;
  while (i > 1 && PARTICLES.has(w[i - 1].toLowerCase())) i--;
  return w.slice(i).join(" ");
}

/** Verify a canonical ESPN club identity before deriving any branded mark. */
export const verifiedSoccerClubId = (team: SportGame["home"]): string | null =>
  /^\d{1,9}$/.test(team.provider_id) &&
  team.id === `soccer:espn:${team.provider_id}` ? team.provider_id : null;
const photoUrl = (id: string) =>
  `https://a.espncdn.com/i/headshots/soccer/players/full/${id}.png`;

/** The player's roster entry among this match's two clubs, or null when absent or ambiguous. */
export function identify(
  player: string,
  game: SportGame,
  clubs: Map<string, RosterEntry[]> = roster(),
) {
  const sides = [
    ["home", game.home],
    ["away", game.away],
  ] as const;
  const at = (list: RosterEntry[]) =>
    list.flatMap((e) =>
      sides
        .filter(([, t]) => t.provider_id === e.club)
        .map(([side, t]) => ({ e, side, abbr: t.abbreviation })),
    );
  const key = faceKey(player);
  const exact = at(clubs.get(key) ?? []);
  if (exact.length) return exact.length === 1 ? exact[0] : null;
  // Books often print a fuller legal name than ESPN ("Erling Braut Haaland" / "Erling Haaland",
  // "Igor Thiago Nascimento Rodrigues" / "Igor Thiago"). Accept one name's words all appearing in
  // the other's, two words at least, and only when exactly one player at these two clubs fits.
  const words = key.split(" ");
  const loose = [...clubs].flatMap(([k, list]) =>
    nested(words, k.split(" ")) ? at(list) : [],
  );
  if (loose.length) return loose.length === 1 ? loose[0] : null;
  // Then spelling variants of the first name ("Brendan"/"Brenden", "Joseph"/"Joe"): same surname
  // and first initial, again only when exactly one player at these two clubs fits.
  const sur = (w: string[]) => `${w[0]?.[0]}|${w[w.length - 1]}`;
  if (words.length < 2) return null;
  const initial = [...clubs].flatMap(([k, list]) => {
    const w = k.split(" ");
    return w.length >= 2 && sur(w) === sur(words) ? at(list) : [];
  });
  return initial.length === 1 ? initial[0] : null;
}

/** Every word of the shorter name is in the longer one, and the shorter has two words or more. */
function nested(a: string[], b: string[]) {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 2 && short.every((w) => long.includes(w));
}

/** Photo and club mark for an unambiguous roster match with a verified ESPN club identity. */
export function playerFace(
  player: string,
  game: SportGame,
  clubs: Map<string, RosterEntry[]> = roster(),
) {
  const match = identify(player, game, clubs);
  const who = match && verifiedSoccerClubId(game[match.side]) === match.e.club ? match : null;
  const club: SoccerCard["club"] = who ? {
    id: who.e.club,
    abbr: who.abbr,
    side: who.side,
    color: clubColor(who.e.club),
    number: /^\d{1,2}$/.test(who.e.jersey ?? "") ? who.e.jersey! : null,
  } : null;
  return {
    who,
    club,
    photo: who?.e.photo ? photoUrl(who.e.id) : null,
  };
}

/**
 * Cards for every upcoming match with prices, most likely scorers first. Players quoted only for
 * shots follow, by their shots price. `props` is matchProps per game id.
 */
export function soccerCards(
  games: SportGame[],
  props: Map<string, MatchProps>,
  limit = 12,
  clubs: Map<string, RosterEntry[]> = roster(),
): SoccerCard[] {
  const withScorer: SoccerCard[] = [],
    shotsOnly: SoccerCard[] = [], assistOnly: SoccerCard[] = [];
  for (const game of games) {
    const p = props.get(game.id);
    if (!p) continue;
    const lowestLines = (rows: PropRow[]) => {
      const lowest = new Map<string, PropRow>();
      for (const r of rows) {
        const k = playerKey(r.player), cur = lowest.get(k);
        if (!cur || (r.line ?? 0) < (cur.line ?? 0)) lowest.set(k, r);
      }
      return lowest;
    };
    const lowest = lowestLines(p.shots), assists = lowestLines(p.assists);
    const card = (
      player: string,
      scorer: PropRow | null,
      shots: PropRow | null,
    ) => {
      const { club, photo } = playerFace(player, game, clubs);
      return {
        gameId: game.id,
        game,
        player,
        club,
        photo,
        scorer,
        shots,
        assist: assists.get(playerKey(player)) ?? null,
      };
    };
    const seen = new Set<string>();
    for (const r of p.scorers) {
      const k = playerKey(r.player);
      if (seen.has(k)) continue;
      seen.add(k);
      withScorer.push(card(r.player, r, lowest.get(k) ?? null));
    }
    for (const [k, r] of lowest)
      if (!seen.has(k)) shotsOnly.push(card(r.player, null, r));
    for (const [k, r] of assists)
      if (!seen.has(k) && !lowest.has(k)) assistOnly.push(card(r.player, null, null));
  }
  const by =
    (pick: (c: SoccerCard) => PropRow | null) =>
    (a: SoccerCard, b: SoccerCard) =>
      pick(b)!.implied - pick(a)!.implied || a.player.localeCompare(b.player);
  return [
    ...withScorer.sort(by((c) => c.scorer)),
    ...shotsOnly.sort(by((c) => c.shots)),
    ...assistOnly.sort(by((c) => c.assist)),
  ].slice(0, limit);
}
