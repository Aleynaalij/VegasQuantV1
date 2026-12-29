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
00-6,F.Zero,Finn Zero,TE,2026,7,REG,2026_07_HAR_SUM,SUM,HAR,0,-3,0,0
00-7,G.Odd,Gale Odd,WR,2026,7,REG,2026_07_HAR_SUM,SUM,HAR,0,0,12.5,abc
`);
  // Blank, NA and malformed values are unknown (null), never 0; a true 0 and negative yards stay.
  assert.deepEqual(rows.map((r) => [r.name, r.passing_yards, r.rushing_yards, r.receiving_yards, r.receptions]), [
    ["Avery Sample", 287, 12, 0, 0],
    ["Blake Fixture", null, null, 94, 7],
    ["Finn Zero", 0, -3, 0, 0],
    ["Gale Odd", 0, 0, null, null],
  ]);
  assert.equal(rows[0].game_key, "2026_07_HAR_SUM");
});

test("a row must match its own game key: season, week, both teams, season type", () => {
  const rows = nflWeekRows(`${HEAD}
00-1,A,Right Row,QB,2026,7,REG,2026_07_HAR_SUM,HAR,SUM,1,1,1,1
00-2,B,Wrong Week,QB,2026,8,REG,2026_07_HAR_SUM,HAR,SUM,1,1,1,1
00-3,C,Wrong Season,QB,2025,7,REG,2026_07_HAR_SUM,HAR,SUM,1,1,1,1
00-4,D,Other Team,QB,2026,7,REG,2026_07_HAR_SUM,XYZ,SUM,1,1,1,1
00-5,E,Wrong Opponent,QB,2026,7,REG,2026_07_HAR_SUM,HAR,XYZ,1,1,1,1
00-6,F,Self Opponent,QB,2026,7,REG,2026_07_HAR_SUM,HAR,HAR,1,1,1,1
00-7,G,Post In Regular,QB,2026,7,POST,2026_07_HAR_SUM,HAR,SUM,1,1,1,1
00-8,H,Wild Card,QB,2026,19,POST,2026_19_HAR_SUM,SUM,HAR,1,1,1,1
00-9,I,Regular In Post,QB,2026,19,REG,2026_19_HAR_SUM,SUM,HAR,1,1,1,1
`);
  assert.deepEqual(rows.map((r) => r.name), ["Right Row", "Wild Card"]);
});

test("an unexpected header yields nothing", () => {
  assert.deepEqual(nflWeekRows("player,yards\nX,1\n"), []);
  assert.deepEqual(nflWeekRows(""), []);
});
