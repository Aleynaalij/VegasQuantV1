import test from "node:test";
import assert from "node:assert/strict";
import {
  dealerCard,
  planAddition,
  ticketItems,
  type DealerPost,
  type Editorial,
} from "../src/lib/dealer-post";
import {
  parseSlip,
  combinedPrice,
  saveRequest,
  flipLeg,
  SLIP_MAX,
} from "../src/lib/lay-slip";
import { gamblySlipSelection } from "../src/lib/lay-gambly";

const post: DealerPost = {
  id: "alert",
  kind: "talk",
  user_id: "owner",
  author_name: "TheDealer",
  sport: "nba",
  created_at: "2026-12-20T03:28:00Z",
  title: "Live pick update",
  body: "Final (CHI 107, DAL 128): our Gafford O 7.5 REB missed, 5 REB, final. Official result after grading.",
  legs: [],
};
test("only the server-identified Dealer gets a card; watchlists stay watchlists", () => {
  assert.equal(dealerCard(post, "other"), null);
  assert.equal(dealerCard(post, undefined), null);
  assert.equal(
    dealerCard(
      {
        ...post,
        card: "vq-publication:v1",
        sport: "nfl",
        title: "VQ early watchers",
        legs: ["A", "B"],
      },
      "owner",
    ),
    null,
  );
});
test("alert deltas are directional, pushes neutral, contradictions fail closed", () => {
  const alert = (body: string) => {
    const c = dealerCard({ ...post, body }, "owner");
    assert.ok(c?.variant === "pick_update");
    return c;
  };
  assert.equal(alert(post.body).progress?.delta, -2.5);
  assert.equal(
    alert(post.body.replace(" O ", " U ").replace("missed", "hit")).progress
      ?.delta,
    2.5,
  );
  assert.equal(
    alert(post.body.replace("7.5", "5").replace("missed", "pushed")).status,
    "PUSH",
  );
  assert.equal(
    alert("Daniels O 8.5 REB cleared (ORL 91, ATL 99, Q4): 9 REB, cleared.")
      .final,
    false,
  );
  assert.equal(
    dealerCard({ ...post, body: post.body.replace("missed", "hit") }, "owner"),
    null,
  );
});

const now = Date.parse("2026-12-20T15:00:00Z"),
  expiry = "2026-12-20T18:00:00Z";
const items = ticketItems(
  ["30+ rushing yards", "2+ receptions"].map((market, i) => ({
    name: "Player " + i,
    market: "Full game · " + market,
    game_id: "00000000-0000-0000-0000-00000000000" + i,
    kickoff: expiry,
    matchup: "Away @ Home",
    parlay_group: "week15",
  })),
  expiry,
);
test("inclusive targets round trip without becoming quoted Overs or a priced save", () => {
  const { legs } = planAddition([], items, now);
  const restored = parseSlip(JSON.stringify(legs));
  assert.deepEqual(restored, legs);
  assert.equal(
    gamblySlipSelection(restored, now),
    "Player 0 30+ rushing yards\nPlayer 1 2+ receptions",
  );
  assert.deepEqual(flipLeg(restored, legs[0].key), legs);
  assert.equal(combinedPrice(restored, now), null);
  assert.deepEqual(saveRequest(restored, now), []);
  assert.equal(gamblySlipSelection(restored, Date.parse(expiry)), null);
});
test("bulk preserves queued legs, reports missing and conflicting legs, respects capacity and expiry", () => {
  const first = items[0].slipLeg!;
  const plan = planAddition(
    [first],
    [...items, { playerName: "missing", market: "missing" }],
    now,
  );
  assert.deepEqual([plan.added, plan.duplicate, plan.unavailable], [1, 1, 1]);
  assert.equal(
    planAddition([{ ...first, key: "other" }], items, now).conflict,
    1,
  );
  assert.equal(planAddition([], items, Date.parse(expiry)).unavailable, 2);
  assert.equal(
    planAddition(
      Array.from({ length: SLIP_MAX }, (_, i) => ({
        ...first,
        key: String(i),
        player: String(i),
      })),
      items,
      now,
    ).full,
    2,
  );
});
test("exact current editorial journal match enables the board key; unsupported metrics and incomplete form stay absent", () => {
  const title = "Daniel Gafford Over 7.5 rebounds";
  const single = {
    ...post,
    title,
    legs: [title + " (-114 at FanDuel, observed Dec 20 9:59 AM ET)"],
    created_at: "2026-12-20T14:59:45Z",
    card: "vq-publication:v1",
  };
  const pick: Editorial = {
    id: "pick",
    game_id: "g",
    market: "player_rebounds",
    book: "FanDuel",
    direction: "Over",
    line: 7.5,
    odds: -114,
    player: "Daniel Gafford",
    published_at: single.created_at,
    quote_observed_at: "2026-12-20T14:59:00Z",
    expires_at: expiry,
    supersedes_id: null,
    game: {
      id: "g",
      away_team: "Chicago Bulls",
      home_team: "Dallas Mavericks",
      home_abbreviation: "DAL",
      away_abbreviation: "CHI",
      tipoff: expiry,
      tipoff_tbd: false,
      status: "STATUS_SCHEDULED",
      slug: "game",
      provider_id: "1",
      venue: null,
      season: 2027,
      season_type: 2,
      away_score: null,
      home_score: null,
      source: "",
      updated_at: single.created_at,
    },
    history: Array.from({ length: 10 }, (_, i) => ({
      game_id: "g" + i,
      team: "Dallas Mavericks",
      athlete_id: "123",
      player: "Daniel Gafford",
      minutes: 21,
      points: 3,
      rebounds: i,
      tipoff: new Date(now - (i + 1) * 86400000).toISOString(),
    })),
  };
  const render = (p: Editorial) => {
    const c = dealerCard(single, "owner", [p], now);
    assert.ok(c?.variant === "single_play");
    return c;
  };
  assert.equal(render(pick).slipLeg?.key, "g|player_rebounds|123|7.5");
  assert.equal(render(pick).form?.filter((x) => x > 0).length, 2);
  assert.equal(render(pick).modelEdge, undefined);
  assert.equal(render({ ...pick, odds: -112 }).slipLeg, undefined);
  assert.equal(
    render({ ...pick, history: pick.history!.slice(1) }).form,
    undefined,
  );
  assert.equal(
    render({ ...pick, expires_at: new Date(now).toISOString() }).slipLeg,
    undefined,
  );
});

test("ten Dealer legs fit alongside six regular legs and survive reopening Lays", () => {
  const regular = Array.from({ length: 6 }, (_, i) => ({
    ...items[0].slipLeg!,
    inclusive: undefined,
    over: -110,
    key: "game|player_rush_yds|" + i,
    player: "Regular " + i,
  }));
  const ticket = Array.from({ length: 10 }, (_, i) => ({
    ...items[0],
    slipLeg: {
      ...items[0].slipLeg!,
      player: "Ticket " + i,
      key: "game" + i + "|player_rush_yds|ticket",
    },
  }));
  for (const expired of [false, true]) {
    const previous = expired
      ? regular.map((l) => ({ ...l, expiresAt: new Date(now).toISOString() }))
      : regular;
    const plan = planAddition(previous, ticket, now);
    assert.deepEqual([plan.added, plan.full], [10, 0]);
    const restored = parseSlip(JSON.stringify(plan.legs));
    assert.equal(restored.length, expired ? 10 : 16);
    assert.equal(planAddition(restored, ticket, now).duplicate, 10);
    assert.deepEqual(saveRequest(restored, now), []);
  }
});
