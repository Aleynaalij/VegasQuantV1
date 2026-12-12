import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { headshotUrl, parseHeadlines, teamLogo } from "../src/lib/home-headlines";

const row = (over: Record<string, unknown> = {}) => ({
  id: "00000000-0000-4000-8000-000000000001",
  kind: "big_game",
  sport: "nba",
  headline: "Fixture Scorer scores 54 in win over CCC",
  dek: "Final: AAA 117, CCC 111",
  player: "Fixture Scorer",
  athlete_id: "1001",
  team_abbr: "AAA",
  opp_abbr: "CCC",
  link: "/nba",
  source_url: null,
  ...over,
});

test("headlines: ESPN headshot by athlete id, team logos otherwise", () => {
  const [h] = parseHeadlines([row()]);
  assert.equal(h.photo, "https://a.espncdn.com/i/headshots/nba/players/full/1001.png");
  assert.deepEqual(h.logos, [
    "https://a.espncdn.com/i/teamlogos/nba/500/aaa.png",
    "https://a.espncdn.com/i/teamlogos/nba/500/ccc.png",
  ]);
  const [u] = parseHeadlines([row({ kind: "result", sport: "ncaab", athlete_id: null, team_id: "57", opp_id: "58" })]);
  assert.equal(u.photo, null);
  assert.deepEqual(u.logos, [
    "https://a.espncdn.com/i/teamlogos/ncaa/500/57.png",
    "https://a.espncdn.com/i/teamlogos/ncaa/500/58.png",
  ]);
  assert.equal(headshotUrl("soccer", "1"), null);
  assert.equal(headshotUrl("nba", "../x"), null);
  assert.equal(teamLogo("nba", "A/B", null), null);
});

test("headlines: malformed rows are dropped, links stay in-app, sources are https", () => {
  const out = parseHeadlines([
    row({ id: "nope" }),
    row({ kind: "rumour" }),
    row({ headline: "short" }),
    row({ link: "https://elsewhere.example", source_url: "javascript:alert(1)" }),
    row({ id: "00000000-0000-4000-8000-000000000002", kind: "custom", source_url: "https://example.com/fight" }),
    null,
  ]);
  assert.equal(out.length, 2);
  assert.equal(out[0].link, null);
  assert.equal(out[0].sourceUrl, null);
  assert.equal(out[1].sourceUrl, "https://example.com/fight");
  assert.deepEqual(parseHeadlines({ not: "an array" }), []);
  assert.equal(parseHeadlines(Array.from({ length: 9 }, () => row())).length, 6);
});

test("headlines: Home reads approved headlines only, admin page needs MFA admin, nothing self-publishes", () => {
  const sql = readFileSync("supabase/migrations/20261212120000_home_headlines.sql", "utf8");
  assert.match(sql, /status text not null default 'draft'/);
  assert.match(sql, /where status = 'approved' and publish_until > now\(\)/);
  assert.match(sql, /kind <> 'custom' or source_url is not null/);
  assert.match(sql, /revoke all on private\.home_headlines from public, anon, authenticated/);
  // The drafter only ever inserts drafts.
  const drafter = sql.slice(sql.indexOf("create function private.draft_home_headlines"), sql.indexOf("create function private.require_headline_admin"));
  assert.doesNotMatch(drafter, /'approved'/);
  const home = readFileSync("src/components/home3/home3.tsx", "utf8");
  assert.match(home, /<HeadlineHero \/>\s*<Headliner/);
  const hero = readFileSync("src/components/home3/headline-hero.tsx", "utf8");
  assert.match(hero, /rpc\("home_headlines"\)/);
  assert.match(hero, /prefers-reduced-motion: reduce/);
  const queue = readFileSync("src/components/headline-queue.tsx", "utf8");
  assert.match(queue, /useIsAdmin\(\)/);
});
