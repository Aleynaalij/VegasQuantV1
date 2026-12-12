/**
 * Premier League player cards (Mike, Dec 12): the best anytime-goalscorer and shots-on-target
 * prices per player across books, with an ESPN headshot where ESPN has one and the club crest
 * otherwise. Identity comes from ESPN club rosters (soccer-portraits.json): a player gets a club,
 * and so a photo or crest, only when exactly one roster entry of the two clubs in that match carries
 * his name. Anyone else keeps his prices but shows initials, never a guessed face or club.
 */
import registry from "./soccer-portraits.json";
import { faceKey } from "./zone-faces";
import { playerKey } from "./best-price";
import type { SportGame } from "./sport-contract";
import type { MatchProps, PropRow } from "./soccer-desk";

export type RosterEntry = { id: string; club: string; photo: boolean };
export type SoccerCard = {
  gameId: string;
  game: SportGame;
  player: string;
  /** The player's side in this match, when his identity is unambiguous. */
  club: { id: string; abbr: string; side: "home" | "away" } | null;
  photo: string | null;
  crest: string | null;
  scorer: PropRow | null;
  /** His lowest shots-on-target line (1+ before 2+). */
  shots: PropRow | null;
};

let index: Map<string, RosterEntry[]> | null = null;
/** ESPN roster entries keyed by folded name (faceKey). */
export function roster() {
  if (index) return index;
  index = new Map();
  const players = registry.players as unknown as Record<
    string,
    [string, string, number][]
  >;
  for (const [name, list] of Object.entries(players))
    for (const [id, club, photo] of list) {
      const k = faceKey(name);
      index.set(k, [...(index.get(k) ?? []), { id, club, photo: photo === 1 }]);
    }
  return index;
}

export const crestUrl = (clubId: string) =>
  /^\d{1,6}$/.test(clubId)
    ? `https://a.espncdn.com/i/teamlogos/soccer/500/${clubId}.png`
    : null;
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
  const hits = (clubs.get(faceKey(player)) ?? []).flatMap((e) =>
    sides
      .filter(([, t]) => t.provider_id === e.club)
      .map(([side, t]) => ({ e, side, abbr: t.abbreviation })),
  );
  return hits.length === 1 ? hits[0] : null;
}

/** Photo and crest for a player in this match: only from an unambiguous roster match (identify). */
export function playerFace(
  player: string,
  game: SportGame,
  clubs: Map<string, RosterEntry[]> = roster(),
) {
  const who = identify(player, game, clubs);
  return {
    who,
    photo: who?.e.photo ? photoUrl(who.e.id) : null,
    crest: who ? crestUrl(who.e.club) : null,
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
    shotsOnly: SoccerCard[] = [];
  for (const game of games) {
    const p = props.get(game.id);
    if (!p) continue;
    const lowest = new Map<string, PropRow>();
    for (const r of p.shots) {
      const k = playerKey(r.player),
        cur = lowest.get(k);
      if (!cur || (r.line ?? 0) < (cur.line ?? 0)) lowest.set(k, r);
    }
    const card = (
      player: string,
      scorer: PropRow | null,
      shots: PropRow | null,
    ) => {
      const { who, photo, crest } = playerFace(player, game, clubs);
      return {
        gameId: game.id,
        game,
        player,
        club: who ? { id: who.e.club, abbr: who.abbr, side: who.side } : null,
        photo,
        crest,
        scorer,
        shots,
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
  }
  const by =
    (pick: (c: SoccerCard) => PropRow | null) =>
    (a: SoccerCard, b: SoccerCard) =>
      pick(b)!.implied - pick(a)!.implied || a.player.localeCompare(b.player);
  return [
    ...withScorer.sort(by((c) => c.scorer)),
    ...shotsOnly.sort(by((c) => c.shots)),
  ].slice(0, limit);
}
