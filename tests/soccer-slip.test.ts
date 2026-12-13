import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  flipLeg,
  parseSlip,
  saveRequest,
  slipText,
  type SlipLeg,
} from "../src/lib/lay-slip";
import { showSoccerSlip, soccerSlipLeg } from "../src/lib/soccer-slip";
import type { PropRow } from "../src/lib/soccer-desk";
import type { SoccerCard } from "../src/lib/soccer-player-cards";
import type { SportGame } from "../src/lib/sport-contract";

const NOW = Date.parse("2026-12-13T12:00:00Z");
const H = 3600000;
const team = (abbreviation: string) => ({
  id: abbreviation,
  provider_id: "1",
  name: `${abbreviation} Fixture`,
  short_name: abbreviation,
  abbreviation,
});
const game = (o: Partial<SportGame> = {}): SportGame => ({
  id: "11111111-1111-4111-8111-111111111111",
  sport: "soccer",
  provider_id: "9001",
  slug: "fixture",
  home: team("HOM"),
  away: team("AWY"),
  start_time: new Date(NOW + 5 * H).toISOString(),
  start_time_tbd: false,
  season: 2026,
  season_type: 1,
  venue: null,
  neutral_site: null,
  status: "STATUS_SCHEDULED",
  completed: false,
  away_score: null,
  home_score: null,
  source: { url: "https://example.invalid", sha256: "0", retrieved_at: "" },
  updated_at: "2026-12-13T11:00:00Z",
  ...o,
});
const row = (
  line: number | null,
  o: Partial<PropRow["best"]> = {},
): PropRow => {
  const best = {
    book: "Caesars",
    price: 165,
    observedAt: new Date(NOW - H).toISOString(),
    ...o,
  };
  return {
    player: "Fixture Striker",
    line,
    best,
    quotes: [best],
    implied: 0.38,
  };
};
const card = (o: Partial<SoccerCard> = {}): SoccerCard => ({
  gameId: game().id,
  game: game(),
  player: " Fixture Striker ",
  club: null,
  photo: null,
  crest: null,
  scorer: row(null),
  shots: row(1.5, { book: "BetMGM", price: -120 }),
  assist: null,
  ...o,
});

test("an anytime goalscorer card becomes an over 0.5 GOAL leg at the best book", () => {
  const c = card();
  const leg = soccerSlipLeg(c, c.scorer!, NOW)!;
  assert.deepEqual(
    {
      key: leg.key,
      player: leg.player,
      sport: leg.sport,
      stat: leg.stat,
      line: leg.line,
      side: leg.side,
      over: leg.over,
      under: leg.under,
      book: leg.book,
      game: leg.game,
    },
    {
      key: `${c.game.id}|player_goal_scorer_anytime|soccer|fixture striker|0.5`,
      player: "Fixture Striker",
      sport: "soccer",
      stat: "GOAL",
      line: 0.5,
      side: "over",
      over: 165,
      under: null,
      book: "Caesars",
      game: "HOM v AWY",
    },
  );
  // The quote is good for 24 hours from when it was taken, but never past kickoff.
  assert.equal(leg.expiresAt, c.game.start_time);
});

test("shots and assists keep their line; the quote's 24 hours can end before kickoff", () => {
  const c = card({
    game: game({ start_time: new Date(NOW + 48 * H).toISOString() }),
  });
  const leg = soccerSlipLeg(c, c.shots!, NOW)!;
  assert.equal(leg.stat, "SOT");
  assert.equal(leg.line, 1.5);
  assert.equal(leg.expiresAt, new Date(NOW - H + 24 * H).toISOString());
  const a = card({ assist: row(0.5, { book: "FanDuel", price: 400 }) });
  assert.equal(soccerSlipLeg(a, a.assist!, NOW)!.stat, "AST");
});

test("rows that Save would refuse are not offered", () => {
  const c = card();
  for (const [why, x, r] of [
    [
      "kicked off",
      card({ game: game({ start_time: new Date(NOW - 60000).toISOString() }) }),
      null,
    ],
    [
      "time to be confirmed",
      card({ game: game({ start_time_tbd: true }) }),
      null,
    ],
    [
      "quote older than 24 hours",
      card({
        scorer: row(null, { observedAt: new Date(NOW - 25 * H).toISOString() }),
      }),
      null,
    ],
    [
      "future-stamped quote",
      card({
        scorer: row(null, { observedAt: new Date(NOW + 60000).toISOString() }),
      }),
      null,
    ],
    ["unknown book", card({ scorer: row(null, { book: "Somebook" }) }), null],
    ["no price", card({ scorer: row(null, { price: 50 }) }), null],
  ] as const) {
    assert.equal(soccerSlipLeg(x, r ?? x.scorer!, NOW), null, why);
  }
  // A row that is not one of the card's own lines.
  assert.equal(soccerSlipLeg(c, row(null), NOW), null);
});

test("soccer legs survive storage, never flip, and save without prices", () => {
  const c = card();
  const legs = [
    soccerSlipLeg(c, c.scorer!, NOW)!,
    soccerSlipLeg(c, c.shots!, NOW)!,
  ];
  const stored = parseSlip(JSON.stringify(legs));
  assert.deepEqual(stored, legs);
  assert.deepEqual(flipLeg(stored, legs[0].key), stored);
  assert.deepEqual(saveRequest(stored, NOW), [
    {
      game_id: c.game.id,
      sport: "soccer",
      market: "player_goal_scorer_anytime",
      player: "Fixture Striker",
      athlete_id: null,
      line: 0.5,
      side: "over",
    },
    {
      game_id: c.game.id,
      sport: "soccer",
      market: "player_shots_on_target",
      player: "Fixture Striker",
      athlete_id: null,
      line: 1.5,
      side: "over",
    },
  ]);
  assert.match(
    slipText(stored, NOW),
    /Fixture Striker over 0\.5 GOAL \(SOCCER · HOM v AWY\) \+165/,
  );
});

test("stored soccer legs that Save could not take are dropped", () => {
  const c = card();
  const ok = soccerSlipLeg(c, c.scorer!, NOW)!;
  const bad: Partial<SlipLeg>[] = [
    { side: "under" },
    { over: null },
    { book: undefined },
    { book: "Somebook" },
    { stat: "PTS" },
  ];
  for (const b of bad)
    assert.deepEqual(
      parseSlip(JSON.stringify([{ ...ok, ...b }])),
      [],
      JSON.stringify(b),
    );
});

test("the Soccer dock stays hidden without an active soccer leg", () => {
  const c = card();
  const soccer = soccerSlipLeg(c, c.scorer!, NOW)!;
  const nba: SlipLeg = { ...soccer, sport: "nba" };
  const expired = { ...soccer, expiresAt: new Date(NOW).toISOString() };
  const started = { ...soccer, tipoff: new Date(NOW).toISOString() };
  assert.equal(showSoccerSlip(true, [], NOW), false);
  assert.equal(showSoccerSlip(true, [nba], NOW), false);
  assert.equal(showSoccerSlip(true, [expired, started, nba], NOW), false);
  assert.equal(showSoccerSlip(false, [soccer], NOW), false);
  assert.equal(showSoccerSlip(true, [soccer], NOW), true);
  assert.equal(showSoccerSlip(true, [nba, soccer], NOW), true);
  assert.equal(showSoccerSlip(true, [soccer], Date.parse(soccer.tipoff)), false);
});

test("the Soccer desk adds to the shared slip and only members see it", () => {
  const src = readFileSync("src/components/sport/soccer-matchday.tsx", "utf8");
  assert.match(src, /const slip = useLaySlip\(\);/);
  assert.match(src, /\{showSoccerSlip\(access, slip\.legs, now\) \? <LaySlipDock slip=\{slip\} \/> : null\}/);
  // The "+" is inside the members-only Prop Finder list and re-checks the quote on tap.
  assert.match(
    src,
    /<AddToSlip c=\{c\} row=\{main\} label=\{label\} slip=\{slip\} \/>/,
  );
  assert.match(src, /const fresh = soccerSlipLeg\(c, row, Date\.now\(\)\);/);
});
