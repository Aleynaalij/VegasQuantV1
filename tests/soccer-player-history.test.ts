import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appearances } from "../supabase/functions/soccer-paper/appearances";
import { logIdentity, type GameLog } from "../src/lib/epl-player-form";
import { research, results } from "../src/lib/epl-research";
import type { SportGame } from "../src/lib/sport-contract";

const event = "654321";
function summary(slug: string) {
  const sides = ["home", "away"].map((homeAway, i) => ({
    homeAway,
    team: { id: String(i + 21), displayName: homeAway + " side" },
    score: "0",
  }));
  return {
    header: {
      league: { slug },
      competitions: [
        {
          id: event,
          date: "2026-12-05T14:00Z",
          status: { type: { completed: true, name: "STATUS_FULL_TIME" } },
          competitors: sides,
        },
      ],
    },
    rosters: sides.map((t, j) => ({
      ...t,
      roster: Array.from({ length: 12 }, (_, i) => ({
        athlete: {
          id: String(500 + 100 * j + i),
          displayName: `Sample Player ${j}-${i}`,
        },
        starter: i < 11,
        subbedIn: false,
        subbedOut: false,
        plays: [],
        stats: Object.entries({
          appearances: i < 11 ? 1 : 0,
          redCards: 0,
          ownGoals: 0,
          totalGoals: 0,
          goalAssists: 0,
          shotsOnTarget: 0,
        }).map(([name, value]) => ({ name, value })),
      })),
    })),
  };
}

test("every domestic league parses its own summaries, with ESPN names and club ids", () => {
  const r = appearances(summary("esp.1"), event, "esp.1")!;
  assert.equal(r.players.length, 22);
  assert.equal(r.players[0].name, "Sample Player 0-0");
  assert.deepEqual([r.homeId, r.awayId], ["21", "22"]);
  // A summary from another competition is never filed under this one.
  assert.equal(appearances(summary("esp.1"), event), null);
  assert.equal(appearances(summary("fra.1"), event, "esp.1"), null);
  // Premier League rows keep their existing shape (no names).
  assert.equal(
    appearances(summary("eng.1"), event)!.players[0].name,
    undefined,
  );
});

test("a prop's player is matched by name only when exactly one appearance of either club fits", () => {
  const game = {
    home: { provider_id: "21", name: "Home" },
    away: { provider_id: "22", name: "Away" },
  } as Pick<SportGame, "home" | "away">;
  const p = (id: string, club: string, name: string) => ({
    id,
    club,
    name,
    start: true,
    goals: 0,
    assists: 0,
    shots: 0,
    minutes: 90,
    estimated: false,
  });
  const log: GameLog[] = [
    {
      club: "21",
      date: "2026-12-05T14:00Z",
      event,
      opponent: "Away",
      players: [p("501", "21", "Álex Ejemplo"), p("502", "21", "Sam Sample")],
    },
    {
      club: "22",
      date: "2026-12-05T14:00Z",
      event,
      opponent: "Home",
      players: [p("601", "22", "Sam Sample"), p("777", "99", "Jordan Test")],
    },
    {
      club: "21",
      date: "2026-11-28T14:00Z",
      event: "654320",
      opponent: "X",
      players: null,
    },
  ];
  assert.deepEqual(logIdentity(log, game, "Alex Ejemplo"), {
    id: "501",
    club: "21",
  });
  assert.equal(
    logIdentity(log, game, "Sam Sample"),
    null,
    "two players, two clubs: ambiguous",
  );
  assert.equal(
    logIdentity(log, game, "Jordan Test"),
    null,
    "a club outside this match",
  );
  assert.equal(logIdentity(log, game, "Nobody Here"), null);
});

test("the Premier League forecast publishes home/draw/away and holds the goals markets", () => {
  const day = 86400000;
  const now = Date.parse("2026-12-19T12:00Z");
  const teams = ["A", "B", "C", "D", "E", "F"];
  const rows = Array.from({ length: 330 }, (_, i) => {
    const h = teams[i % 6],
      a =
        teams[
          (i + 1 + Math.floor(i / 6)) % 6 === i % 6
            ? (i + 2) % 6
            : (i + 1 + Math.floor(i / 6)) % 6
        ];
    return [
      now - (i + 2) * day,
      h,
      a,
      (i * 7) % 4,
      (i * 3) % 3,
      null,
      null,
      null,
      null,
      false,
    ];
  }).filter((r) => r[1] !== r[2]);
  const g = {
    sport: "soccer",
    home: { name: "A" },
    away: { name: "B" },
    season: 2026,
    start_time: new Date(now + 3 * 3600000).toISOString(),
    start_time_tbd: false,
    status: "SCHEDULED",
  } as SportGame;
  const r = research(results(rows), g, now)!;
  assert.ok(r.model, "home/draw/away passed for the Premier League");
  assert.ok(Math.abs(r.model.p.reduce((s, x) => s + x, 0) - 1) < 1e-8);
  assert.equal(r.model.over, null);
  assert.equal(r.model.over15, null);
  assert.equal(r.model.btts, null);
});

test("competition player history SQL: members only, verified finals, bounded retries", () =>
  void execFileSync(
    process.execPath,
    ["tests/sql/competition-player-form.mjs"],
    {
      stdio: "pipe",
    },
  ));

test("competition sync reaches ESPN only through read(), which sends a User-Agent", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(
    "supabase/functions/competition-sync/index.ts",
    "utf8",
  );
  // ESPN answers Deno's default User-Agent with 403, so a bare fetch silently saves nothing.
  assert.equal(/\bfetch\(/.test(src), false);
  assert.match(
    src,
    /await read\(\s*`https:\/\/site\.api\.espn\.com[^`]*\/summary\?event=/,
  );
});

test("cup player history SQL: every competition for a cup fixture, verified reports, members only", () =>
  void execFileSync(process.execPath, ["tests/sql/cup-player-history.mjs"], {
    stdio: "pipe",
  }));

test("a cup fixture's history keeps each game's competition, and cups show recent form", async () => {
  const { playerForm, COMPETITION_SHORT } = await import(
    "../src/lib/epl-player-form"
  );
  const p = (id: string) => ({
    id,
    club: "21",
    start: true,
    goals: 1,
    assists: 0,
    shots: 2,
    minutes: 90,
    estimated: false,
  });
  const log: GameLog[] = Array.from({ length: 5 }, (_, i) => ({
    club: "21",
    date: new Date(
      Date.parse("2026-12-10T20:00Z") - i * 4 * 86400000,
    ).toISOString(),
    event: String(800000 + i),
    opponent: "Rival " + i,
    competition: i % 2 ? "uefa.champions" : "esp.1",
    players: Array.from({ length: 11 }, (_, j) => p(String(500 + j))),
  }));
  const f = playerForm(
    log,
    "21",
    "500",
    "goals",
    0.5,
    Date.parse("2026-12-19T20:00Z"),
    false,
  )!;
  assert.deepEqual(
    f.games.map((g) => COMPETITION_SHORT[g.competition!]),
    ["LaLiga", "UCL", "LaLiga", "UCL", "LaLiga"],
  );
  assert.deepEqual(f.windows[0], { n: 5, hits: 5, percent: 100 });
  const { readFileSync } = await import("node:fs");
  const src = readFileSync("src/components/sport/soccer-matchday.tsx", "utf8");
  const set = src.match(
    /const HISTORY = new Set<Competition>\(\[([^\]]*)\]/,
  )![1];
  for (const cup of [
    "uefa.champions",
    "uefa.europa",
    "eng.fa",
    "ita.coppa_italia",
  ])
    assert.ok(set.includes(`"${cup}"`), cup);
});

test("a club whose shots on target add up to fewer than its goals has unknown shots, never zeros", () => {
  const raw = summary("eng.fa");
  const c = raw.header.competitions[0];
  c.competitors[0].score = "2";
  const stats = (side: number, i: number, goals: number, shots: number) => {
    const s = raw.rosters[side].roster[i].stats;
    s.find((x) => x.name === "totalGoals")!.value = goals;
    s.find((x) => x.name === "shotsOnTarget")!.value = shots;
  };
  // Home: two goals, no shots on target recorded. Away: no goals, three shots on target.
  stats(0, 0, 2, 0);
  stats(1, 3, 0, 3);
  const r = appearances(raw, event, "eng.fa")!;
  assert.ok(r, "the report itself is still verified");
  assert.ok(
    r.players.filter((p) => p.club === "21").every((p) => p.shots === null),
  );
  assert.equal(r.players.find((p) => p.club === "21")!.goals, 2);
  assert.equal(
    r.players.filter((p) => p.club === "22").reduce((n, p) => n + p.shots!, 0),
    3,
  );
  // Real data is kept: two goals from three shots on target.
  stats(0, 1, 0, 3);
  assert.equal(
    appearances(raw, event, "eng.fa")!
      .players.filter((p) => p.club === "21")
      .reduce((n, p) => n + p.shots!, 0),
    3,
  );
});

test("stored FA Cup reports with impossible shot counts are corrected to unknown", () =>
  void execFileSync(process.execPath, ["tests/sql/cup-shots-unknown.mjs"], {
    stdio: "pipe",
  }));

test("a cup report without lineups is unverified, never a crash", () => {
  // ESPN sends some lower-tier cup ties with rosters that carry only the team, no players.
  const raw = summary("ita.coppa_italia") as any;
  assert.ok(appearances(raw, event, "ita.coppa_italia"), "the full report parses");
  for (const r of raw.rosters) delete r.roster;
  assert.equal(appearances(raw, event, "ita.coppa_italia"), null);
  const noTeam = summary("ita.coppa_italia") as any;
  delete noTeam.rosters[1].team;
  assert.equal(appearances(noTeam, event, "ita.coppa_italia"), null);
});
