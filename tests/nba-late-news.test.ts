import assert from "node:assert/strict";
import test from "node:test";
import { lateScratches } from "../src/lib/nba-late-news";
import type { PlayerLine, Injury } from "../src/lib/nba-research-tab";

const NOW = Date.parse("2026-11-28T21:30:00Z");
const line = (player: string, team: string, min = 32) =>
  ({
    athlete_id: player,
    player,
    team,
    min,
    gp: 15,
    games: [],
  }) as unknown as PlayerLine;
const lines = [
  line("Anthony Davis", "Washington Wizards", 35),
  line("Trae Young", "Washington Wizards", 33),
  line("Alex Sarr", "Washington Wizards", 28),
  line("Paolo Banchero", "Orlando Magic", 34),
  line("Bench Guy", "Washington Wizards", 9),
];
const board = (at: string, market: string, players: string[]) => ({
  recorded_at: at,
  observed_at: at,
  payload: {
    book: "FanDuel",
    market,
    outcomes: players.flatMap((p) => [
      { name: "Over", description: p, point: 10.5, price: -110 },
      { name: "Under", description: p, point: 10.5, price: -110 },
    ]),
  },
});
const morning = ["Anthony Davis", "Trae Young", "Alex Sarr", "Bench Guy"];
const late = ["Trae Young", "Alex Sarr"];
const dtd: Injury[] = [
  {
    player: "Anthony Davis",
    team: "Washington Wizards",
    status: "Day-To-Day",
    injury: "Ankle",
  },
];

test("the real case: FanDuel pulled Davis while ESPN still had him Day-To-Day", () => {
  const snaps = ["player_points", "player_rebounds"].flatMap((m) => [
    board("2026-11-28T18:47:00Z", m, morning),
    board("2026-11-28T21:16:58Z", m, late),
  ]);
  assert.deepEqual(lateScratches(snaps, lines, dtd, NOW), [
    {
      player: "Anthony Davis",
      team: "Washington Wizards",
      status: "Day-To-Day",
      pulledAt: "2026-11-28T21:16:58Z",
    },
  ]);
});

test("no false alarms", () => {
  const both = (a: string[], b: string[], at = "2026-11-28T21:16:58Z") =>
    ["player_points", "player_rebounds"].flatMap((m) => [
      board("2026-11-28T18:47:00Z", m, a),
      board(at, m, b),
    ]);
  // Already reported Out: the board knows, and the "w/o" splits cover him.
  assert.deepEqual(
    lateScratches(
      both(morning, late),
      lines,
      [{ ...dtd[0], status: "Out" }],
      NOW,
    ),
    [],
  );
  // A stale newest board (over an hour old) proves nothing.
  assert.deepEqual(
    lateScratches(both(morning, late, "2026-11-28T20:00:00Z"), lines, dtd, NOW),
    [],
  );
  // A thin newest board (under half the players) is a partial snapshot, not a scratch.
  assert.deepEqual(
    lateScratches(
      both(
        ["Anthony Davis", "Trae Young", "Alex Sarr", "Paolo Banchero"],
        ["Trae Young"],
      ),
      lines,
      [],
      NOW,
    ),
    [],
  );
  // Off one market but still quoted in the other: a line came off, not the player.
  const split = [
    board("2026-11-28T18:47:00Z", "player_points", morning),
    board("2026-11-28T21:16:58Z", "player_points", late),
    board("2026-11-28T18:47:00Z", "player_rebounds", morning),
    board("2026-11-28T21:16:58Z", "player_rebounds", morning),
  ];
  assert.deepEqual(lateScratches(split, lines, dtd, NOW), []);
  // Bench players (under 20 minutes) and unknown names are ignored.
  assert.deepEqual(
    lateScratches(
      both(["Trae Young", "Alex Sarr", "Bench Guy", "Nobody Known"], late),
      lines,
      [],
      NOW,
    ),
    [],
  );
  // A single snapshot can't show anything being pulled.
  assert.deepEqual(
    lateScratches(
      [board("2026-11-28T21:16:58Z", "player_points", late)],
      lines,
      dtd,
      NOW,
    ),
    [],
  );
});

test("a player with no injury listing at all is still flagged (suspension, rest, late news)", () => {
  const snaps = ["player_points", "player_rebounds"].flatMap((m) => [
    board("2026-11-28T18:47:00Z", m, morning),
    board("2026-11-28T21:16:58Z", m, late),
  ]);
  const [s] = lateScratches(snaps, lines, [], NOW);
  assert.equal(s.player, "Anthony Davis");
  assert.equal(s.status, null);
});

test("a whole team's props vanishing at once is a market suspension, not a run of scratches", () => {
  // 2026-11-28 20:17 UTC: FanDuel briefly pulled every Wizards prop while it reacted to the Davis
  // news (all but his came back at 20:47). The newest board still has half the players (the Magic
  // side), so only the per-team rule tells this apart from three scratches.
  const wiz = ["Anthony Davis", "Trae Young", "Alex Sarr"];
  const magic = ["Paolo Banchero", "Franz Wagner", "Desmond Bane"];
  const more = [...lines, ...magic.map((p) => line(p, "Orlando Magic", 34))];
  const snaps = ["player_points", "player_rebounds"].flatMap((m) => [
    board("2026-11-28T19:31:47Z", m, [...wiz, ...magic]),
    board("2026-11-28T20:16:59Z", m, magic),
  ]);
  assert.deepEqual(
    lateScratches(snaps, more, dtd, Date.parse("2026-11-28T20:20:00Z")),
    [],
  );
});

test("Codex #329: a partial board that persists is still compared with the full board", () => {
  // Full board, then two snapshots with one player from each side. The second partial board must
  // not validate the first one: compare against the fullest earlier board.
  const full = [
    "Anthony Davis",
    "Trae Young",
    "Alex Sarr",
    "Paolo Banchero",
    "Franz Wagner",
    "Desmond Bane",
  ];
  const thin = ["Trae Young", "Paolo Banchero"];
  const more = [
    ...lines,
    ...["Paolo Banchero", "Franz Wagner", "Desmond Bane"].map((p) =>
      line(p, "Orlando Magic", 34),
    ),
  ];
  const snaps = ["player_points", "player_rebounds"].flatMap((m) => [
    board("2026-11-28T19:31:47Z", m, full),
    board("2026-11-28T20:16:59Z", m, thin),
    board("2026-11-28T20:46:59Z", m, thin),
  ]);
  assert.deepEqual(
    lateScratches(snaps, more, [], Date.parse("2026-11-28T20:50:00Z")),
    [],
  );
});

test("Codex #329: a suspension counts players already reported out before it decides", () => {
  // Three Wizards gone at once is a suspension even when one of them is already listed Out.
  const wiz = ["Anthony Davis", "Trae Young", "Alex Sarr"];
  const magic = ["Paolo Banchero", "Franz Wagner", "Desmond Bane"];
  const more = [...lines, ...magic.map((p) => line(p, "Orlando Magic", 34))];
  const snaps = ["player_points", "player_rebounds"].flatMap((m) => [
    board("2026-11-28T19:31:47Z", m, [...wiz, ...magic]),
    board("2026-11-28T20:16:59Z", m, magic),
  ]);
  const sarrOut: Injury[] = [
    {
      player: "Alex Sarr",
      team: "Washington Wizards",
      status: "Out",
      injury: "",
    },
  ];
  assert.deepEqual(
    lateScratches(snaps, more, sarrOut, Date.parse("2026-11-28T20:20:00Z")),
    [],
  );
});

test("Codex #329: absences that predate the latest transition do not make a later scratch a suspension", () => {
  // Two Wizards pulled earlier (already reported Out), then a third teammate pulled on his own. Only
  // players who vanished in the same snapshot count as one suspension, so the lone scratch is flagged.
  const wiz = ["Anthony Davis", "Trae Young", "Alex Sarr", "Bilal Coulibaly"];
  const magic = ["Paolo Banchero", "Franz Wagner", "Desmond Bane", "Jalen Suggs"];
  const more = [
    ...lines,
    line("Bilal Coulibaly", "Washington Wizards", 27),
    ...magic.map((p) => line(p, "Orlando Magic", 34)),
  ];
  const out = (player: string): Injury => ({
    player,
    team: "Washington Wizards",
    status: "Out",
    injury: "",
  });
  const known = [out("Alex Sarr"), out("Bilal Coulibaly")];
  const snaps = ["player_points", "player_rebounds"].flatMap((m) => [
    board("2026-11-28T18:00:00Z", m, [...wiz, ...magic]),
    board("2026-11-28T20:00:00Z", m, ["Anthony Davis", "Trae Young", ...magic]),
    board("2026-11-28T21:16:58Z", m, ["Trae Young", ...magic]),
  ]);
  assert.deepEqual(lateScratches(snaps, more, [...dtd, ...known], NOW), [
    {
      player: "Anthony Davis",
      team: "Washington Wizards",
      status: "Day-To-Day",
      pulledAt: "2026-11-28T21:16:58Z",
    },
  ]);
  // A suspension that persists across snapshots is still one suspension.
  const held = ["player_points", "player_rebounds"].flatMap((m) => [
    board("2026-11-28T19:31:47Z", m, [...wiz, ...magic]),
    board("2026-11-28T20:16:59Z", m, magic),
    board("2026-11-28T20:31:59Z", m, magic),
  ]);
  assert.deepEqual(
    lateScratches(held, more, [], Date.parse("2026-11-28T20:35:00Z")),
    [],
  );
});

test("Codex #329: a suspension visible in one market is not fragmented by the other", () => {
  // Points quotes two Wizards, rebounds three; then every Wizards prop goes in both markets. The
  // rebounds batch alone is a suspension, so nobody is flagged.
  const magic = ["Paolo Banchero", "Franz Wagner", "Desmond Bane", "Jalen Suggs"];
  const more = [...lines, ...magic.map((p) => line(p, "Orlando Magic", 34))];
  const snaps = [
    board("2026-11-28T19:31:47Z", "player_points", ["Anthony Davis", "Trae Young", ...magic]),
    board("2026-11-28T20:16:59Z", "player_points", magic),
    board("2026-11-28T19:31:47Z", "player_rebounds", ["Anthony Davis", "Trae Young", "Alex Sarr", ...magic]),
    board("2026-11-28T20:16:59Z", "player_rebounds", magic),
  ];
  assert.deepEqual(
    lateScratches(snaps, more, [], Date.parse("2026-11-28T20:20:00Z")),
    [],
  );
});

test("Codex #329: a stale board in the other market cannot vouch that a player is still offered", () => {
  // Points pulled Davis at 21:16:58; rebounds stopped updating at 18:47 with him still on it.
  const points = [
    board("2026-11-28T18:47:00Z", "player_points", morning),
    board("2026-11-28T21:16:58Z", "player_points", late),
  ];
  const flagged = [
    {
      player: "Anthony Davis",
      team: "Washington Wizards",
      status: "Day-To-Day",
      pulledAt: "2026-11-28T21:16:58Z",
    },
  ];
  assert.deepEqual(
    lateScratches([...points, board("2026-11-28T18:47:00Z", "player_rebounds", morning)], lines, dtd, NOW),
    flagged,
  );
  assert.deepEqual(
    lateScratches(
      [
        ...points,
        board("2026-11-28T17:00:00Z", "player_rebounds", morning),
        board("2026-11-28T18:47:00Z", "player_rebounds", morning),
      ],
      lines,
      dtd,
      NOW,
    ),
    flagged,
  );
  // A fresh rebounds board that still quotes him does veto it (one line came off, not the player).
  assert.deepEqual(
    lateScratches([...points, board("2026-11-28T21:16:58Z", "player_rebounds", morning)], lines, dtd, NOW),
    [],
  );
});

test("Codex #329: a suspension counts a teammate still quoted in the other market", () => {
  // Davis, Young and Sarr vanish together from rebounds; Sarr is still quoted for points. The
  // rebounds batch is a suspension, so neither Davis nor Young is flagged.
  const magic = ["Paolo Banchero", "Franz Wagner", "Desmond Bane", "Jalen Suggs"];
  const more = [...lines, ...magic.map((p) => line(p, "Orlando Magic", 34))];
  const wiz = ["Anthony Davis", "Trae Young", "Alex Sarr"];
  const snaps = [
    board("2026-11-28T19:31:47Z", "player_rebounds", [...wiz, ...magic]),
    board("2026-11-28T20:16:59Z", "player_rebounds", magic),
    board("2026-11-28T19:31:47Z", "player_points", [...wiz, ...magic]),
    board("2026-11-28T20:16:59Z", "player_points", ["Alex Sarr", ...magic]),
  ];
  assert.deepEqual(
    lateScratches(snaps, more, [], Date.parse("2026-11-28T20:20:00Z")),
    [],
  );
});

test("a suspension counts bench players pulled with it", () => {
  // Two rotation Wizards and three bench Wizards vanish together: a suspension, not two scratches.
  const magic = ["Paolo Banchero", "Franz Wagner", "Desmond Bane", "Jalen Suggs"];
  const bench = ["Bench Guy", "Bench Two", "Bench Three"];
  const more = [
    ...lines,
    line("Bench Two", "Washington Wizards", 8),
    line("Bench Three", "Washington Wizards", 7),
    ...magic.map((p) => line(p, "Orlando Magic", 34)),
  ];
  const snaps = ["player_points", "player_rebounds"].flatMap((m) => [
    board("2026-11-28T19:31:47Z", m, ["Anthony Davis", "Trae Young", ...bench, ...magic]),
    board("2026-11-28T20:16:59Z", m, magic),
  ]);
  assert.deepEqual(
    lateScratches(snaps, more, [], Date.parse("2026-11-28T20:20:00Z")),
    [],
  );
});
