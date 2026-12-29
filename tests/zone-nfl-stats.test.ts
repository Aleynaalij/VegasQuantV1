import { test } from "node:test";
import assert from "node:assert/strict";
import { nflWeekRows, parseCsv } from "../src/lib/zone-nfl-stats";

const HEAD = "player_id,player_name,player_display_name,position,season,week,season_type,game_id,team,opponent_team,passing_yards,rushing_yards,receiving_yards,receptions";

test("parses quoted CSV fields", () => {
  assert.deepEqual(parseCsv('a,b\r\n"x, y","say ""hi"""\n'), [["a", "b"], ["x, y", 'say "hi"']]);
});

test("keeps skill players and the four poll stats", () => {
  const rows = nflWeekRows(`${HEAD}
00-1,A.Sample,Avery Sample,QB,2026,7,REG,2026_07_HAR_SUM,HAR,SUM,287,12,0,0
00-2,B.Fixture,Blake Fixture,WR,2026,7,REG,2026_07_HAR_SUM,HAR,SUM,NA,,94,7
00-3,C.Kicker,Casey Kicker,K,2026,7,REG,2026_07_HAR_SUM,HAR,SUM,0,0,0,0
00-4,D.Pre,Drew Pre,RB,2026,1,PRE,2026_01_HAR_SUM,HAR,SUM,0,40,0,0
00-5,E.Bad,Eli Bad,RB,2026,7,REG,bad-game,HAR,SUM,0,40,0,0
`);
  assert.deepEqual(rows.map((r) => [r.name, r.passing_yards, r.rushing_yards, r.receiving_yards, r.receptions]), [
    ["Avery Sample", 287, 12, 0, 0],
    ["Blake Fixture", 0, 0, 94, 7],
  ]);
  assert.equal(rows[0].game_key, "2026_07_HAR_SUM");
});

test("an unexpected header yields nothing", () => {
  assert.deepEqual(nflWeekRows("player,yards\nX,1\n"), []);
  assert.deepEqual(nflWeekRows(""), []);
});
