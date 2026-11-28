/**
 * Late lineup news for the Prop Finder (Mike, 2026-11-28): a player FanDuel quoted earlier today but
 * pulled from its newest prop board, while the injury report still lists him as available or only
 * day-to-day, is probably a late scratch. On 2026-11-28 FanDuel pulled Anthony Davis's props about
 * 45 minutes before Magic @ Wizards while ESPN still had him Day-To-Day, so every Wizards projection
 * (built on minutes played next to him) read as an under.
 *
 * Pure: the slate passes one game's prop snapshots, the season lines and that game's injury report.
 */
import { nameKey, type Injury, type PlayerLine } from "./nba-research-tab";

export type LateScratch = {
  player: string;
  team: string;
  /** The injury report's status for him, if he is on it at all. */
  status: string | null;
  /** When FanDuel's newest board without him was observed. */
  pulledAt: string;
};

type Snapshot = {
  recorded_at: string;
  observed_at?: string | null;
  payload: {
    book?: string;
    market?: string;
    provider_updated_at?: string;
    outcomes?: { description?: string }[];
  };
};

const MARKETS = ["player_points", "player_rebounds"];
/** Rotation players only: a bench player's props coming off the board says little about the rest. */
const MIN_MINUTES = 20;
/**
 * FanDuel suspends a whole team's props while it reacts to news (2026-11-28 20:17 UTC: every Wizards
 * prop vanished, then all but Davis's came back at 20:47). More than this many players of one team
 * (bench included) pulled in the same snapshot is a suspension, not that many scratches.
 */
const MAX_PER_TEAM = 2;
/** Statuses that already tell the board he is not playing (and drive the "w/o" splits). */
const KNOWN_OUT = new Set(["Out", "Doubtful"]);

/**
 * Players FanDuel quoted in an earlier snapshot today but in none of its newest boards, who average
 * MIN_MINUTES or more and are not already reported Out or Doubtful. A newest board that is stale
 * (over an hour old) or thin (under half the players of the fullest earlier board) proves nothing, so
 * that market is ignored; so does a team with more than MAX_PER_TEAM players pulled in the same
 * snapshot (a suspension).
 */
export function lateScratches(
  snapshots: Snapshot[],
  lines: PlayerLine[],
  injuries: Injury[],
  now: number,
  book = "FanDuel",
): LateScratch[] {
  const players = (s: Snapshot) =>
    new Set(
      (s.payload.outcomes || [])
        .map((o) => (o.description || "").trim())
        .filter(Boolean)
        .map(nameKey),
    );
  const at = (s: Snapshot) =>
    s.observed_at || s.payload.provider_updated_at || s.recorded_at;
  const pulled = new Map<string, { at: string; batches: string[] }>();
  const current = new Set<string>();
  for (const market of MARKETS) {
    const boards = snapshots
      .filter((s) => s.payload?.book === book && s.payload?.market === market)
      .sort((a, b) => Date.parse(b.recorded_at) - Date.parse(a.recorded_at));
    if (!boards.length) continue;
    const [newest, ...older] = boards;
    const latest = players(newest);
    const age = now - Date.parse(at(newest));
    // A stale board proves nothing either way: it cannot flag a player, nor vouch that one is still
    // offered when the other market has pulled him (Codex review, #329).
    if (!(age >= -5 * 60000 && age <= 60 * 60000)) continue;
    for (const p of latest) current.add(p);
    if (!older.length) continue;
    // Thin against the fullest earlier board, so a partial board that persists for two snapshots
    // cannot vouch for itself (Codex review, #329).
    const fullest = Math.max(...older.map((b) => players(b).size));
    if (latest.size < fullest / 2) continue;
    // Each missing player's batch in this market is the first board without him (right after his
    // last quote), so players pulled together share one and an absence that predates them does not.
    // Every market's batch is kept, so one market cannot fragment a suspension the other shows
    // (Codex review, #329).
    const seen = boards.map(players);
    for (const p of new Set(seen.slice(1).flatMap((b) => [...b]))) {
      if (latest.has(p)) continue;
      const last = seen.findIndex((b) => b.has(p));
      const batch = `${market}|${boards[last - 1].recorded_at}`;
      const prior = pulled.get(p);
      if (prior) prior.batches.push(batch);
      else pulled.set(p, { at: at(newest), batches: [batch] });
    }
  }
  const byName = new Map(lines.map((l) => [nameKey(l.player), l]));
  const report = new Map(injuries.map((i) => [nameKey(i.player), i]));
  const gone: (LateScratch & {
    known: boolean;
    quoted: boolean;
    bench: boolean;
    batches: string[];
  })[] = [];
  for (const [key, { at: pulledAt, batches }] of pulled) {
    const line = byName.get(key);
    if (!line) continue;
    const listed = report.get(key);
    gone.push({
      player: line.player,
      team: line.team,
      status: listed?.status ?? null,
      pulledAt,
      known: !!listed && KNOWN_OUT.has(listed.status),
      // Still quoted in the other market: a line came off one board, not the player.
      quoted: current.has(key),
      bench: line.min < MIN_MINUTES,
      batches,
    });
  }
  // A suspension is decided on every player of one team pulled in the same snapshot of a market,
  // bench players, players already reported out and players still quoted in the other market
  // included; a player in any such batch is ignored, and only then are the bench, known-out and
  // still-quoted filters applied (Codex review, #329).
  const perBatch = new Map<string, number>();
  for (const s of gone)
    for (const b of s.batches)
      perBatch.set(`${s.team}|${b}`, (perBatch.get(`${s.team}|${b}`) || 0) + 1);
  const suspended = (s: (typeof gone)[number]) =>
    s.batches.some((b) => (perBatch.get(`${s.team}|${b}`) || 0) > MAX_PER_TEAM);
  return gone
    .filter((s) => !s.bench && !s.known && !s.quoted && !suspended(s))
    .map(({ known: _k, quoted: _q, bench: _b, batches: _batches, ...s }) => s)
    .sort((a, b) => a.player.localeCompare(b.player));
}
