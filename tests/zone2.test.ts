import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  filterZone2Feed,
  zone2Publication,
  zone2Excerpt,
} from "../src/lib/zone2";
import { zoneFeed } from "../src/lib/zone-feed";
const post = {
  id: "one",
  title: "NBA rotation",
  body: "Observed minutes and role",
  sport: "nba",
  created_at: "2026-11-16T12:00:00Z",
  card: "vq-publication:v1",
};
test("research recognition uses actual publication markers, not author claims", () => {
  for (const card of [
    "vq-publication:v1",
    "nba-threes:2026-11-16",
    "nfl-wr:2026-11-15:1",
    "nfl-dvp:2026-11-15:2",
    "nhl-charts:00000000-0000-0000-0000-000000000001",
  ])
    assert.equal(zone2Publication({ card }), true);
  for (const card of [
    null,
    "",
    "TheDealer",
    "vq-publication:v1-fake",
    "nba-threes:bad",
    "nhl-charts:bad",
  ])
    assert.equal(zone2Publication({ card }), false);
});
test("search filters only authorized loaded content without mutating order/data", () => {
  const rows = zoneFeed(
    [post, { ...post, id: "two", card: null }],
    [{ id: "lay", created_at: post.created_at, title: "NBA lay" }],
  );
  assert.deepEqual(
    filterZone2Feed(rows, { query: " ROLE ", researchOnly: true }).map(
      (x) => x.id,
    ),
    ["one"],
  );
  assert.equal(
    filterZone2Feed(rows, { query: "nba", researchOnly: false }).length,
    3,
  );
  assert.equal(
    filterZone2Feed(rows, { query: "missing", researchOnly: false }).length,
    0,
  );
  assert.equal(rows.length, 3);
});
test("compact excerpts retain prose without making URLs primary content", () => {
  assert.equal(
    zone2Excerpt("Report\n https://example.com/a\n injury unknown"),
    "Report injury unknown",
  );
  assert.equal(zone2Excerpt("x".repeat(300)).length, 238);
});
test("Zone2 opts into existing social engine without changing legacy defaults", () => {
  const source = readFileSync("src/components/community-feed.tsx", "utf8");
  assert.match(source, /experience = "legacy"/);
  assert.match(source, /router.push\(`\$\{basePath\}/);
  assert.match(
    source,
    /Zone2Publication enabled=\{zone2 && zone2Publication\(p\)\}/,
  );
});

test("publication source mounts the research only near the screen and keeps the freshness disclosure", () => {
  // Presentation module imports CSS, so verify the mount guard at the boundary
  // without pretending this source check is rendered browser acceptance.
  const source = readFileSync(
    "src/components/zone2/zone2-presentation.tsx",
    "utf8",
  );
  assert.match(source, /near \? \(/);
  assert.match(source, /new IntersectionObserver\(/);
  assert.match(source, /rootMargin: "600px 0px"/);
  assert.match(source, /Publication time is not source freshness/);
});

test("stories are retired and no page carries a sport chip row", () => {
  // Mike, Dec 9: remove stories altogether; the Zone filters by sport inside its feed.
  for (const file of ["src/components/community-feed.tsx", "src/components/ui.tsx", "src/components/home2/home2.tsx", "src/components/vq-lobby.tsx"])
    assert.doesNotMatch(readFileSync(file, "utf8"), /CommunityStories|community-stories/, file);
  const shell = readFileSync("src/components/ui.tsx", "utf8");
  // Mike, Dec 30: the chip row left every desk too; the Sports Desk menu moves between sports.
  assert.doesNotMatch(shell, /sports-rail|aria-label="Sport selection"/);
});

test("Zone2 exposes feed filters as native grouped toggles and keeps refresh an action", () => {
  const source = readFileSync("src/components/community-feed.tsx", "utf8");
  assert.match(source, /role=\{zone2 \? "group" : "tablist"\}/);
  assert.match(source, /role=\{zone2 \? undefined : "tab"\}/);
  assert.match(source, /aria-selected=\{zone2 \? undefined : on\}/);
  assert.match(source, /aria-pressed=\{zone2 \? on : undefined\}/);
  assert.match(
    source,
    /className="zone-sports" role="group" aria-label="Sport"/,
  );
});

test("Zone2 is one community discussion feed: no categories, Dealer tabs, in-feed search box or Follow", () => {
  const source = readFileSync("src/components/community-feed.tsx", "utf8");
  assert.doesNotMatch(source, /Zone2Tools|researchQuery|Search loaded content/);
  // Mike, Dec 28: "the zone should ONLY be community discussion, no categories or filters".
  assert.doesNotMatch(source, /\["Members", membersOnly, "members"\]/);
  assert.doesNotMatch(source, /\["All", !followingOnly && !dealerOnly && !membersOnly, "all"\]/);
  assert.doesNotMatch(source, /<div className="zx-top">/);
  assert.match(source, /const routeMembers = zone2 && !hasTargetPost && !targetLay;/);
  assert.match(source, /const routeDealer =\s*!zone2 &&/);
  assert.match(
    source,
    /\{zone2 \? \(\s*<>\s*<h2 className="zd-feed-label">\s*<MessageSquare[^>]*\/> The Feed · Community discussion\s*<\/h2>[\s\S]*?<div className="zq-tabs" role="group" aria-label="Feed filter">[\s\S]*?<\/>\s*\) : \(\s*<>\s*\{feedTabs\}\s*\{sportChips\}\s*<\/>\s*\)\}/,
  );
  // Quantum Zone (Mike, Dec 30 spec): two filters over the same discussion feed, All Activity and
  // Verified Only (staff authors, client-side). My Follows was dropped with Follow (Mike, Dec 30).
  // No sport categories, no Dealer/Members tabs, and no Follow button.
  assert.match(source, /\["All Activity", !verifiedOnly, "all"\],\s*\["Verified Only", verifiedOnly, "verified"\]/);
  assert.doesNotMatch(source, /"My Follows"/);
  // Follow and other members' profile links left The Zone (Mike, Dec 28), in both modes.
  assert.doesNotMatch(source, /\["Following", followingOnly, "following"\]/);
  assert.doesNotMatch(source, /zone-follow|member_follows|void follow\(/);
  assert.match(source, /const routeFollowing = false;/);
  assert.doesNotMatch(source, /memberProfileLink\(/);
  // Same order and authorization, now via account/day-scoped state and mounted keys (Elo #615).
  assert.match(source, /const daily = useZoneDailyCards\(zone2 && authReady && socialReady && !fixtureDaily \? uid : null, dailyAuthEpoch\)/);
  assert.match(source, /sessionUid\.current = id;\s*advanceDailyAuthEpoch\(value => value \+ 1\);/);
  assert.match(source, /<div className="zd-daily">\s*\{fixtureDaily \? <BetOfDayCard pick=\{fixtureDaily\.pick\} \/> : <ResearchSpotlightCard spotlight=\{spotlight\} uid=\{combinedViewer \? null : dailyUid\} \/>\}\s*<ThisOrThatCard\s+key=\{\x60poll:\$\{daily\.scope \?\? "fixture-or-guest"\}\x60\}\s+poll=\{fixtureDaily \? fixtureDaily\.poll : daily\.value\.poll\}\s+now=\{daily\.now\}\s+onVote=\{fixtureDaily \|\| !daily\.scope \? undefined : daily\.vote\}\s+\/>\s*<TriviaCard\s+key=\{\x60trivia:\$\{daily\.scope \?\? "fixture-or-guest"\}\x60\}\s+trivia=\{fixtureDaily \? fixtureDaily\.trivia : daily\.value\.trivia\}\s+now=\{daily\.now\}\s+onAnswer=\{fixtureDaily \|\| !daily\.scope \? undefined : daily\.answer\}\s+\/>\s*<\/div>\s*\)\}\s*(?:\{\/\*[^*]*\*\/\}\s*)?<div className="zd-main">\s*\{zone2 && broadcast \? <ZoneLiveBroadcastCard key=\{broadcast\.videoId\} broadcast=\{broadcast\} \/> : null\}\s*<form className="zone-composer"/);
  // A configured public YouTube stream is separate from the protected member feed.
  assert.match(source, /\{zone2 && authReady && !uid && broadcast \? <ZoneLiveBroadcastCard key=\{broadcast\.videoId\} broadcast=\{broadcast\} \/> : null\}\s*\{!authReady \?/);
  assert.ok(source.indexOf('className="zone-composer"') < source.indexOf('className="zd-feed-label"'));
  // Dealer research lives in the Daily Cards sheet; no pinned strip, bookmarks or lays in the feed.
  assert.doesNotMatch(source, /<ZoneSheetPins/);
  assert.match(source, /\{uid && !zone2 && <DealerBookmarks/);
  assert.match(source, /zone2 \|\| followingOnly \|\| dealerOnly \|\|/);
  // The Dealer is identified by the server registry (zone_dealer_identity), not by posts; the
  // All-sport publication Spotlight remains separate from identity; members view fails closed without it.
  assert.match(source, /supabase\.rpc\("zone_dealer_identity"\)[\s\S]*community_dealer_feed", \{ p_sport: "all", p_limit: SPOTLIGHT_LIMIT \}/);
  assert.match(source, /if \(membersOnly && !dealerIdentity\) \{\s*setFeedError\("Member posts could not refresh\. Please retry\."\);\s*return;/);
  assert.match(source, /!membersOnly \|\| p\.user_id !== dealerIdentity/);
  assert.match(source, /setPublisher\(dealerOnly \? [^;]*: dealerIdentity\)/);
  assert.doesNotMatch(source, /community_dealer_feed", \{ p_sport: "all", p_limit: 1 \}/);
  // Paging counts what the server returned, so hiding Dealer posts never removes "Load more".
  assert.match(source, /setFetched\(\(\(r\.data \|\| \[\]\) as Post\[\]\)\.length\)/);
  assert.match(source, /rows\.length >= limit \|\| fetched >= limit/);
});

test("Zone2 reads like a feed: sticky filters, avatar gutter, next page loads on scroll", () => {
  const source = readFileSync("src/components/community-feed.tsx", "utf8");
  const css = readFileSync("src/components/zone2/zone-x.css", "utf8");
  assert.match(source, /import "\.\/zone2\/zone-x\.css";/);
  // Infinite scroll only in Zone2, and the button stays as a fallback for every reader.
  assert.match(source, /zone2 && !loading && !feedError \? \(\s*<AutoMore onMore=\{\(\) => setLimit\(\(n\) => n \+ 20\)\} \/>/);
  assert.match(source, /new IntersectionObserver/);
  assert.match(source, /Load more posts/);
  assert.match(css, /\.zx-top \{[^}]*position: sticky/);
  // The lay cards keep their own comment starter.
  assert.match(css, /\.zone-post:not\(\.zone-lay\) > \.zone-comment-peek/);
  // Posts host popovers (reaction picker, menus); paint containment would clip them.
  assert.doesNotMatch(css, /content-visibility|contain:\s*(paint|strict|content)/);
});

test("Zone2 daily cards come only from the server's zone_daily_cards, answer and vote RPCs", () => {
  const feed = readFileSync("src/components/community-feed.tsx", "utf8");
  const hook = readFileSync("src/components/zone2/use-zone-daily-cards.ts", "utf8");
  // Same exact server RPCs now centralized behind the scoped hook, not called directly by the feed.
  assert.doesNotMatch(feed, /supabase\.rpc\("zone_(daily_cards|trivia_answer|poll_vote)"/);
  assert.match(hook, /supabase\.rpc\("zone_daily_cards"\)/);
  assert.match(hook, /supabase\.rpc\("zone_trivia_answer", \{ p_day: id, p_choice: choice \}\)/);
  assert.match(hook, /supabase\.rpc\("zone_poll_vote", \{ p_poll: id, p_option: option \}\)/);
  assert.match(hook, /const scope = dailyScope\(uid, accountEpoch, day\)/);
  assert.match(hook, /value: scopedDaily\(scope, snapshot, empty\)/);
  assert.match(hook, /const accepts = gate\.beginRead\(\)[\s\S]*viewerAuth\.getSession\(\)[\s\S]*supabase\.rpc\("zone_daily_cards"\)[\s\S]*const verified = await viewerAuth\.getSession\(\)[\s\S]*verified\.data\.session\?\.user\.id !== uid/);
  assert.match(hook, /const write = owner\.gate\.beginWrite\(\)[\s\S]*viewerAuth\.getSession\(\)[\s\S]*const \{ data, error \} = await operation\(\)[\s\S]*const verified = await viewerAuth\.getSession\(\)[\s\S]*verified\.data\.session\?\.user\.id !== owner\.uid/);
  const sql = readFileSync("supabase/migrations/20261229002150_zone_daily_trivia_polls.sql", "utf8");
  // Imports always land pending; members never read the tables directly.
  assert.match(sql, /r->>'external_key', 'pending'/);
  assert.match(sql, /revoke all on public\.zone_trivia_questions, public\.zone_trivia_days, public\.zone_trivia_answers,\s*public\.zone_polls, public\.zone_poll_votes from public, anon, authenticated;/);
});
