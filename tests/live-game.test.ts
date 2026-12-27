import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  clockSeconds,
  parseGameSummary,
  remainingShare,
} from "../src/lib/live-game";
import {
  halfLineAtOrBelow,
  halftimeReads,
  parlayPrice,
} from "../src/lib/halftime-reads";

const fixture = (name: string) =>
  JSON.parse(
    readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"),
  );

test("NBA summary mid-3rd: score, periods, share left, box and plays", () => {
  const s = parseGameSummary("nba", fixture("espn-nba-den-tor-q3"))!;
  assert.equal(s.state, "in");
  assert.equal(s.away.abbreviation, "DEN");
  assert.equal(s.home.abbreviation, "TOR");
  assert.deepEqual([s.away.score, s.home.score], [59, 60]);
  assert.deepEqual(s.home.periods, [30, 22, 8]);
  // 0.0 left in the 3rd: one 12-minute quarter of four.
  assert.equal(s.remaining, 0.25);
  assert.ok(s.teamStats.some((r) => r.label === "FG"));
  const barnes = s.players.find((p) => p.name === "Scottie Barnes")!;
  assert.equal(barnes.side, "home");
  assert.equal(typeof barnes.points, "number");
  assert.equal(typeof barnes.minutes, "number");
  assert.ok(s.box.every((t) => t.groups[0].title === "Players"));
  assert.ok(s.plays.length > 0 && s.plays.length <= 15);
  assert.ok(
    s.plays.every((p) => p.team === null || ["DEN", "TOR"].includes(p.team)),
  );
});

test("NFL halftime: exactly half left, props groups only, yards per player", () => {
  const s = parseGameSummary("nfl", fixture("espn-nfl-car-tb-half"))!;
  assert.equal(s.halftime, true);
  assert.equal(s.remaining, 0.5);
  assert.equal(s.detail, "Halftime");
  assert.deepEqual(
    [s.away.abbreviation, s.away.score, s.home.abbreviation, s.home.score],
    ["CAR", 17, "TB", 7],
  );
  assert.deepEqual(
    s.box[0].groups.map((g) => g.name),
    ["passing", "rushing", "receiving"],
  );
  const hubbard = s.players.find((p) => p.name === "Chuba Hubbard")!;
  assert.equal(hubbard.rushYds, 97);
  assert.equal(hubbard.recYds, 15);
  assert.equal(hubbard.receptions, 2);
  assert.equal(
    s.players.find((p) => p.name === "Baker Mayfield")!.passYds,
    134,
  );
  assert.ok(s.teamStats.some((r) => r.key === "possessionTime"));
});

test("NFL final: nothing left to read", () => {
  const s = parseGameSummary("nfl", fixture("espn-nfl-ne-lac-final"))!;
  assert.equal(s.state, "post");
  assert.equal(s.remaining, 0);
  assert.deepEqual([s.away.score, s.home.score], [35, 10]);
  assert.deepEqual(
    halftimeReads(
      s.players,
      [
        {
          player: "Rhamondre Stevenson",
          market: "player_rush_yds",
          line: 77.5,
        },
      ],
      s.remaining,
    ),
    [],
  );
});

test("clock and share-left arithmetic", () => {
  assert.equal(clockSeconds("7:42"), 462);
  assert.equal(clockSeconds("12.3"), 12);
  assert.equal(clockSeconds(""), null);
  assert.equal(remainingShare("nfl", "in", 3, "15:00", false), 0.5);
  assert.equal(remainingShare("nba", "in", 1, "12:00", false), 1);
  assert.equal(remainingShare("nhl", "in", 4, "3:00", false), 0);
  assert.equal(remainingShare("ncaab", "pre", null, null, false), 1);
  assert.equal(parseGameSummary("nba", { header: {} }), null);
});

test("halftime reads: the Nov 30 card from the live box and the pregame lines", () => {
  const s = parseGameSummary("nfl", fixture("espn-nfl-car-tb-half"))!;
  const reads = halftimeReads(
    s.players,
    [
      {
        player: "Chuba Hubbard",
        market: "player_rush_yds",
        line: 65.5,
        price: -113,
      },
      { player: "Emeka Egbuka", market: "player_reception_yds", line: 37.5 },
      { player: "Baker Mayfield", market: "player_pass_yds", line: 203.5 },
      { player: "Nobody Here", market: "player_rush_yds", line: 40.5 },
      { player: "Chuba Hubbard", market: "player_tackles", line: 1.5 },
    ],
    s.remaining,
  );
  assert.deepEqual(reads.map((r) => r.player).sort(), [
    "Baker Mayfield",
    "Chuba Hubbard",
    "Emeka Egbuka",
  ]);
  const hubbard = reads.find((r) => r.player === "Chuba Hubbard")!;
  // 97 + 65.5 × 0.5 = 129.75; buffer 8% of 65.5 = 5.24 → 124.51 → take ≤ 124.5.
  assert.equal(hubbard.projected, 129.8);
  assert.equal(hubbard.takeAtOrBelow, 124.5);
  assert.equal(hubbard.cleared, true);
  assert.equal(
    reads.find((r) => r.player === "Baker Mayfield")!.cleared,
    false,
  );
  // Ordered by how far ahead of pace.
  assert.ok(reads[0].pace >= reads[1].pace && reads[1].pace >= reads[2].pace);
});

test("lines and parlay price helpers", () => {
  assert.equal(halfLineAtOrBelow(25.76), 25.5);
  assert.equal(halfLineAtOrBelow(25.5), 25.5);
  assert.equal(halfLineAtOrBelow(25.4), 24.5);
  // Six legs at −114 each: about +4,300 if independent.
  assert.equal(parlayPrice([-114, -114, -114, -114, -114, -114]), 4276);
  assert.equal(parlayPrice([-300]), -300);
  assert.equal(parlayPrice([]), null);
});

test("pregame lines: newest FanDuel Over per player and market, before the start only", async () => {
  const { latestPregameLines } = await import("../src/lib/game-lines");
  const snap = (
    at: string,
    market: string,
    point: number,
    book = "FanDuel",
  ) => ({
    recorded_at: at,
    payload: {
      book,
      market,
      outcomes: [
        { name: "Over", description: "Chuba Hubbard", point, price: -113 },
        { name: "Under", description: "Chuba Hubbard", point, price: -113 },
      ],
    },
  });
  const lines = latestPregameLines(
    [
      snap("2026-12-01T00:00:00Z", "player_rush_yds", 62.5),
      snap("2026-12-01T01:00:00Z", "player_rush_yds", 65.5),
      snap("2026-12-01T01:30:00Z", "player_rush_yds", 120.5), // after kickoff: live, ignored
      snap("2026-12-01T01:00:00Z", "player_rush_yds", 70.5, "DraftKings"),
      snap("2026-12-01T01:00:00Z", "player_tackles", 1.5),
    ],
    "2026-12-01T01:15:00Z",
  );
  assert.deepEqual(lines, [
    {
      player: "Chuba Hubbard",
      market: "player_rush_yds",
      line: 65.5,
      price: -113,
    },
  ]);
});

test("Codex #336: an NFL game without an ESPN id is found on its own date's scoreboard", async () => {
  const { fetchGameSummary } = await import("../src/lib/live-fetch");
  const urls: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    urls.push(url);
    if (url.includes("/scoreboard"))
      return new Response(
        JSON.stringify({
          events: [
            {
              id: "401873094",
              date: "2026-12-01T01:15Z",
              status: { type: { state: "post", shortDetail: "Final" } },
              competitions: [
                {
                  competitors: [
                    {
                      homeAway: "away",
                      score: "38",
                      team: {
                        displayName: "Carolina Panthers",
                        abbreviation: "CAR",
                      },
                    },
                    {
                      homeAway: "home",
                      score: "20",
                      team: {
                        displayName: "Tampa Bay Buccaneers",
                        abbreviation: "TB",
                      },
                    },
                  ],
                },
              ],
            },
          ],
        }),
      );
    const response = fixture("espn-nfl-car-tb-half");
    response.header.id = "401873094";
    // The synthetic halftime response must carry a current transport receipt.
    // The historical event date is intentionally independent of this HTTP Date.
    return new Response(JSON.stringify(response), {
      headers: { date: new Date().toUTCString() },
    });
  }) as typeof fetch;
  try {
    const s = await fetchGameSummary("nfl", {
      away: "Carolina Panthers",
      home: "Tampa Bay Buccaneers",
      start: "2026-12-01T01:15:00Z",
    });
    // Monday night, Nov 30 Eastern, whatever today is.
    assert.match(urls[0], /scoreboard\?dates=20261130/);
    assert.match(urls[1], /summary\?event=401873094/);
    assert.equal(s?.away.abbreviation, "CAR");
    assert.equal(s?.state, "in");
    assert.ok(s?.sourceReceivedAt, "live summary retains its transport receipt");
  } finally {
    globalThis.fetch = real;
  }
});

test("Codex #336: a card never shows fewer legs than its price counts", async () => {
  const { drawParlayCard, MAX_CARD_LEGS } = await import(
    "../src/lib/parlay-card"
  );
  const leg = { player: "P", label: "Points", line: "O 10.5", odds: "-115" };
  const card = {
    title: "t",
    subtitle: "s",
    status: "Halftime",
    away: { abbreviation: "A", score: 1 },
    home: { abbreviation: "B", score: 2 },
    legs: Array.from({ length: MAX_CARD_LEGS + 1 }, () => leg),
    price: "+100",
  };
  assert.throws(
    () => drawParlayCard({} as CanvasRenderingContext2D, card),
    /at most 8 legs/,
  );
});

test("play dedup uses only stable provider IDs, not identical descriptions", () => {
  const data = fixture("espn-nfl-car-tb-half");
  const p = {
    text: "Same play",
    period: { number: 2 },
    clock: { displayValue: "1:00" },
  };
  data.plays = [{ ...p, id: "1" }, { ...p, id: "1" }, { ...p, id: "2" }, p, p];
  const s = parseGameSummary("nfl", data)!;
  assert.equal(s.plays.length, 4);
  assert.deepEqual(
    s.plays.filter((p) => p.id).map((p) => p.id),
    ["2", "1"],
  );
});
test("explicit canceled game is not a final", () => {
  const data = fixture("espn-nfl-ne-lac-final");
  data.header.competitions[0].status.type.name = "STATUS_CANCELED";
  assert.equal(parseGameSummary("nfl", data), null);
});
test("exact summary fetch rejects wrong or missing provider identity", async () => {
  const { fetchGameSummary } = await import("../src/lib/live-fetch");
  const real = globalThis.fetch;
  try {
    for (const identity of [undefined, "999", "401873140"]) {
      const data = fixture("espn-nfl-ne-lac-final");
      data.header.id = identity;
      const date = "Fri, 25 Dec 2026 04:30:00 GMT";
      globalThis.fetch = async () =>
        new Response(JSON.stringify(data), { headers: { date } });
      const s = await fetchGameSummary("nfl", { id: "401873140" });
      if (identity === "401873140") {
        assert.equal(s?.eventId, identity);
        assert.equal(s?.sourceReceivedAt, "2026-12-25T04:30:00.000Z");
      } else assert.equal(s, null);
    }
  } finally {
    globalThis.fetch = real;
  }
});
