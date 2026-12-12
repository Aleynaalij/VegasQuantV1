import test from "node:test";
import assert from "node:assert/strict";
import { competitions, weekDays } from "../src/lib/soccer-competitions";
import { readDay, loadBoard } from "../src/lib/soccer-scoreboard";
import { GET } from "../src/app/api/soccer/fixtures/route";

const days = weekDays(Date.parse("2026-12-13T02:00Z"), 0);
test("Preserve the league's live detail and never infer a minute from kickoff", async () => {
  const data = await sample("por.1").json();
  const status = data.events[0].competitions[0].status;
  status.type = { state: "in", name: "STATUS_SECOND_HALF", shortDetail: "90'+5'" };
  const read = async () => (await readDay("por.1", days[0], async () => Response.json(data)))[0];
  const game = await read();
  assert.equal(game.detail, "90'+5'");
  assert.equal(game.home_score, 2);
  assert.equal(game.away_score, 0);
  delete status.type.shortDetail;
  assert.equal((await read()).detail, "");
});
function sample(slug: string) {
  return Response.json({
    leagues: [{ slug }],
    events: [
      {
        id: "12345678",
        season: { type: 1, year: 2026 },
        competitions: [
          {
            date: "2026-12-13T02:00Z",
            status: {
              type: { name: "STATUS_FINAL", state: "post", completed: true },
            },
            competitors: [
              {
                homeAway: "away",
                team: { id: "2", displayName: "Away" },
                score: "0",
              },
              {
                homeAway: "home",
                team: { id: "1", displayName: "Home" },
                score: "2",
              },
            ],
          },
        ],
      },
    ],
  });
}
test("Distinct competition identities and public schedule URLs for all 14 additions", async () => {
  assert.equal(new Set(competitions.map(([id]) => id)).size, 15);
  for (const [id] of competitions.slice(1)) {
    const [g] = await readDay(id, days[0], async (url) => {
      assert.equal(
        url,
        `https://site.api.espn.com/apis/site/v2/sports/soccer/${id}/scoreboard?dates=20261212&limit=1000`,
      );
      return sample(id);
    });
    assert.equal(g.id, id + ":12345678");
    assert.deepEqual([g.home_score, g.away_score], [2, 0]);
    assert.ok(!("body" in g.source));
  }
});
test("Only approved competition and week keys reach the schedule reader", async () => {
  for (const query of [
    "league=eng.1",
    "league=esp.1&week=4",
    "league=../",
    "league=constructor",
    "league=esp.1&week=-2",
  ]) {
    assert.equal(
      (await GET(new Request("https://example.org/?" + query))).status,
      400,
    );
  }
  await assert.rejects(readDay("esp.1", days[0], async () => sample("eng.1")));
  await assert.rejects(
    readDay("esp.1", days[0], async () => Response.json({})),
  );
});
test("Eastern dates cross DST and year boundaries without missing a day", () => {
  assert.equal(days[0], "2026-12-12");
  assert.equal(weekDays(Date.parse("2026-12-31T20:00Z"), 0)[1], "2027-01-01");
  assert.equal(weekDays(Date.parse("2026-11-01T04:15Z"), 0)[1], "2026-11-02");
});
test("Partial outages stay visible, duplicate and out-of-window matches stay off the board", async () => {
  const [g] = await readDay("esp.1", days[0], async () => sample("esp.1"));
  const board = await loadBoard("esp.1", days, async (_, day) => {
    if (day === days[3]) throw Error("timeout");
    return [g, { ...g, id: "other", start_time: "2026-12-12T01:00Z" }];
  });
  assert.deepEqual(board.missing, [days[3]]);
  assert.deepEqual(board.games, [g]);
});
