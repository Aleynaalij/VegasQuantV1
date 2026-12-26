import test from "node:test";
import assert from "node:assert/strict";
import { reports } from "../src/lib/nfl-report-batch";
import { counter } from "../src/lib/nfl-counter";
import { acceptDeskBox, deskEvents } from "../src/lib/nfl-desk-box";
import { finalLine, pregameTotal, storedFinal, storedFinalState } from "../src/lib/nfl-finals";
import type { Stored } from "../src/lib/nfl-slate";
const kickoff = "2026-12-19T22:00:00Z",
  start = Date.parse(kickoff);
const before = reports(start)[0];
const game = {
  id: before.baseline!.game,
  provider_id: "401000001",
  kickoff,
  away_team: "Seattle Seahawks",
  home_team: "Philadelphia Eagles",
};
const quote: Stored = {
  game_id: game.id,
  kind: "odds",
  recorded_at: "2026-12-19T21:45:09Z",
  observed_at: "2026-12-19T21:44:44Z",
  payload: {
    book: "FanDuel",
    market: "totals",
    outcomes: ["Over", "Under"].map((name) => ({
      name,
      point: 40.5,
      price: -110,
    })),
  },
};
const stored = {
  ...quote,
  kind: "score",
  source: "https://www.espn.com/nfl/game/_/gameId/401000001",
  observed_at: null,
  recorded_at: "2026-12-20T01:00:07Z",
  payload: {
    away: { team: game.away_team, score: "25" },
    home: { team: game.home_team, score: "17" },
    status: { type: { name: "STATUS_FINAL", state: "post", completed: true } },
  },
} as unknown as Stored;
test("Thursday or Saturday final survives scoreboard rotation and compares against pregame only", () => {
  const score = storedFinal(game, [stored])!;
  assert.equal(
    finalLine(score, pregameTotal(game, [quote]))?.label,
    "25–17 · Over 40.5",
  );
  assert.equal(finalLine(score, 51.5)?.grade, "Under");
  assert.equal(finalLine(score, 42)?.grade, "Push");
  assert.equal(finalLine(score)?.label, "25–17");
  assert.equal(finalLine({ ...score, state: "in" }, 40), undefined);
  assert.equal(
    storedFinal({ ...game, home_team: "other" }, [stored]),
    undefined,
  );
  for (const r of [
    { ...quote, recorded_at: kickoff },
    { ...quote, observed_at: kickoff },
    { ...quote, game_id: "wrong" },
    { ...quote, payload: { ...quote.payload, outcomes: [] } },
  ])
    assert.equal(pregameTotal(game, [r]), undefined);
});
test("Wilson's reviewed 49 yards settle exactly once across both views", () => {
  const after = reports(Date.parse("2026-12-20T13:08Z"))[0];
  assert.equal(before.value, 562);
  assert.equal(after.value, 611);
  assert.equal(after.throughWeek, 15);
  assert.equal(after.settled?.game, game.id);
  assert.equal(after.baseline, null);
  assert.deepEqual(deskEvents([after], start + 86400000), []);
});
test("Desk credit without visiting the room, corrections, and one poll per active event", () => {
  const b = before.baseline!;
  assert.deepEqual(deskEvents([before], start - 1), []);
  assert.deepEqual(deskEvents([before, before], start), [b.event]);
  const raw = {
    event: b.event,
    season: 2026,
    start,
    observed: start + 2,
    teams: ["SEA", "PHI"],
    phase: "post",
    credits: [{ player: b.athlete, team: b.team, stats: { rushingYards: 49 } }],
  };
  const box = acceptDeskBox(b.event, raw, start + 3)!;
  const read = counter(b, box, undefined, start + 3);
  assert.equal(read.current, 611);
  assert.equal(counter(b, box, read.last, start + 3).current, 611);
  assert.equal(
    acceptDeskBox(
      b.event,
      { ...raw, phase: "in", observed: start + 3 },
      start + 4,
      box,
    ),
    box,
  );
  assert.equal(acceptDeskBox("other", raw, start + 3), undefined);
  const updated = acceptDeskBox(
    b.event,
    {
      ...raw,
      observed: start + 4,
      credits: [{ ...raw.credits[0], stats: { rushingYards: 37 } }],
    },
    start + 5,
    box,
  );
  assert.equal(counter(b, updated, read.last, start + 5).current, 599);
});

test("an exact-game terminal receipt survives newer nonterminal or invalid score rows", () => {
  // Synthetic representation of the HOU–PHI final regression.
  const matchup = {
    ...game,
    id: "fixture-hou-phi-401873140",
    provider_id: "401873140",
    kickoff: "2026-12-25T01:15:00Z",
    away_team: "Houston Texans",
    home_team: "Philadelphia Eagles",
  };
  const payload = {
    away: { team: matchup.away_team, score: "17" },
    home: { team: matchup.home_team, score: "13" },
    status: { type: { name: "STATUS_FINAL", state: "post", completed: true } },
  };
  const final = {
    ...stored,
    game_id: matchup.id,
    source: "https://www.espn.com/nfl/game/_/gameId/401873140",
    observed_at: "2026-12-25T04:29:00Z",
    recorded_at: "2026-12-25T04:30:00Z",
    payload,
  } as unknown as Stored;
  const newer = {
    ...final,
    recorded_at: "2026-12-25T04:40:00Z",
    observed_at: "2026-12-25T04:39:00Z",
  };
  const invalid = [
    {
      ...newer,
      payload: {
        ...payload,
        status: { type: { state: "in", completed: false } },
      },
    },
    {
      ...newer,
      payload: { ...payload, away: { team: "Wrong team", score: "17" } },
    },
    {
      ...newer,
      payload: { ...payload, home: { team: matchup.home_team, score: null } },
    },
    {
      ...newer,
      payload: {
        ...payload,
        status: { type: { state: "post", completed: false } },
      },
    },
    { ...newer, game_id: "other-game" },
  ] as unknown as Stored[];
  assert.equal(
    finalLine(storedFinal(matchup, [...invalid, final]))?.label,
    "17–13",
  );
  assert.equal(storedFinal(matchup, invalid), undefined);
  assert.equal(
    storedFinal({ ...matchup, kickoff_tbd: true }, [final]),
    undefined,
  );

  const correction = {
    ...newer,
    payload: { ...payload, home: { team: matchup.home_team, score: "14" } },
  } as unknown as Stored;
  assert.equal(
    finalLine(storedFinal(matchup, [final, correction]))?.label,
    "17–14",
  );
});

test("terminal score conflicts need authoritative observation order, not arrival order", () => {
  const corrected = {
    ...stored,
    recorded_at: "2026-12-20T01:10:00Z",
    payload: { ...stored.payload, home: { team: game.home_team, score: "18" } },
  } as unknown as Stored;
  // Live ESPN legacy receipts have no observation timestamp. Conflicting
  // finals cannot be ordered, even if one was inserted much later.
  for (const rows of [
    [stored, corrected],
    [corrected, stored],
  ]) {
    assert.equal(storedFinal(game, rows), undefined);
  }
  assert.equal(
    finalLine(
      storedFinal(game, [
        stored,
        { ...stored, recorded_at: corrected.recorded_at },
      ]),
    )?.label,
    "25–17",
  );
  const old = { ...stored, observed_at: "2026-12-20T01:00:00Z" };
  const fresh = { ...corrected, observed_at: "2026-12-20T01:09:00Z" };
  const replay = { ...old, recorded_at: "2026-12-20T01:20:00Z" };
  assert.equal(
    finalLine(storedFinal(game, [replay, fresh, old]))?.label,
    "25–18",
  );
  const tied = { ...fresh, observed_at: old.observed_at };
  for (const rows of [
    [old, tied],
    [tied, old],
  ])
    assert.equal(storedFinal(game, rows), undefined);
  assert.equal(
    storedFinal(game, [old, { ...fresh, observed_at: "invalid" }])?.home.score,
    17,
  );
  assert.equal(
    storedFinal(game, [old, { ...fresh, observed_at: "2026-12-20T01:11:00Z" }])
      ?.home.score,
    17,
  );
});

test("exact source, valid kickoff and explicit terminal status are required", () => {
  const invalid = [
    { ...stored, source: "https://www.espn.com/nfl/game/_/gameId/401999999" },
    { ...stored, source: undefined },
    { ...stored, recorded_at: "invalid" },
    { ...stored, recorded_at: "2026-12-19T21:00:00Z" },
    {
      ...stored,
      payload: {
        ...stored.payload,
        status: {
          type: { name: "STATUS_CANCELED", completed: true, state: "post" },
        },
      },
    },
    {
      ...stored,
      payload: {
        ...stored.payload,
        status: {
          type: { name: "STATUS_IN_PROGRESS", completed: true, state: "post" },
        },
      },
    },
  ] as unknown as Stored[];
  for (const row of invalid) assert.equal(storedFinal(game, [row]), undefined);
  assert.equal(
    storedFinal({ ...game, kickoff: "invalid" }, [stored]),
    undefined,
  );
  const retracted = {
    ...stored,
    recorded_at: "2026-12-20T01:10:00Z",
    payload: {
      ...stored.payload,
      status: {
        type: { name: "STATUS_CANCELED", completed: true, state: "post" },
      },
    },
  } as unknown as Stored;
  assert.equal(storedFinal(game, [stored, retracted]), undefined);
  assert.equal(storedFinal(game, [retracted, stored]), undefined);
  const oldRetraction = { ...retracted, observed_at: "2026-12-20T00:55:00Z" };
  const final = { ...stored, observed_at: "2026-12-20T01:00:00Z" };
  assert.equal(
    finalLine(storedFinal(game, [oldRetraction, final]))?.label,
    "25–17",
  );
});

test("terminal absence, conflict and retraction are different states", () => {
  const conflict = {...stored, payload: {...stored.payload, home: {team: game.home_team, score: "18"}}} as Stored;
  const retracted = {...stored, payload: {...stored.payload, status: {type: {name: "STATUS_CANCELED"}}}} as unknown as Stored;
  assert.equal(storedFinalState(game, []).kind, "absent");
  assert.equal(storedFinalState(game, [stored]).kind, "verified");
  assert.equal(storedFinalState(game, [stored, conflict]).kind, "conflict");
  assert.equal(storedFinalState(game, [retracted]).kind, "retracted");
});
