import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { headshotUrl, parseHeadlines, sized, teamLogo } from "../src/lib/home-headlines";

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
  assert.equal(teamLogo("nfl", "LAR", null), "https://a.espncdn.com/i/teamlogos/nfl/500/lar.png");
  assert.equal(teamLogo("other", "LAR", null), null);
  const cards = parseHeadlines([
    { id: "00000000-0000-4000-8000-000000000001", kind: "custom", sport: "nba", headline: "Sample sheet builder is live", link: "/nba/cheat-sheet" },
    { id: "00000000-0000-4000-8000-000000000002", kind: "custom", sport: "nba", headline: "Sample story without art", link: "/nba/cheat-sheets-archive" },
    { id: "00000000-0000-4000-8000-000000000003", kind: "custom", sport: "other", headline: "Sample fighter wins", player: "Sample Fighter", link: "/boxing" },
    { id: "00000000-0000-4000-8000-000000000004", kind: "custom", sport: "other", headline: "Sample card result", link: "/ufc?event=1" },
    { id: "00000000-0000-4000-8000-000000000005", kind: "custom", sport: "other", headline: "Sample boxing archive", link: "/boxingarchive" },
  ]);
  assert.deepEqual(cards.map((c) => c.art), ["cheat-sheet", null, "fight", "fight", null]);
  assert.deepEqual(cards.map((c) => c.label), ["NBA", "NBA", "Boxing", "UFC", "Sports"]);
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
  // Approved headlines lead the legacy Home, first after the greeting.
  assert.match(home, /\{hello\}\s*\{\/\*[^*]*\*\/\}\s*<HeadlineHero onShown=\{setHeadlines\} \/>/);
  // The podcast-first Home (Mike/Elo, Dec 28) archives the carousel: its branch renders the clip and
  // Tonight's Board, with no HeadlineHero, greeting or sport pills. The records stay untouched.
  const podcast = home.slice(home.indexOf('<div className="home3 hr hp">'), home.indexOf("<footer", home.indexOf('<div className="home3 hr hp">')));
  assert.match(podcast, /^<div className="home3 hr hp">\s*<PodcastHero clip=\{clip\} \/>\s*<div className="hr-board">/);
  assert.doesNotMatch(podcast, /HeadlineHero|SportChips|\{hello\}|<Headliner/);
  // One lead story: the computed headliner steps aside while approved headlines show.
  assert.match(home, /\{headlines \? null : \(\s*<Headliner/);
  const hero = readFileSync("src/components/home3/headline-hero.tsx", "utf8");
  assert.match(hero, /rpc\("home_headlines"\)/);
  assert.match(hero, /prefers-reduced-motion: reduce/);
  const queue = readFileSync("src/components/headline-queue.tsx", "utf8");
  assert.match(queue, /useIsAdmin\(\)/);
});

test("headlines: the card drops a lead the eyebrow already says", () => {
  const [m, u, h] = parseHeadlines([
    row({ id: "00000000-0000-4000-8000-000000000011", kind: "matchup", headline: "Big matchup: Fixture Away at Fixture Home" }),
    row({ id: "00000000-0000-4000-8000-000000000012", kind: "result", headline: "Upset: Underdog beat Favourite 66-60" }),
    row({ id: "00000000-0000-4000-8000-000000000013", kind: "big_game", headline: "Hat trick: Fixture Sniper scores 3" }),
  ]);
  assert.equal(m.headline, "Fixture Away at Fixture Home");
  assert.equal(u.headline, "Underdog beat Favourite 66-60");
  assert.equal(h.headline, "Hat trick: Fixture Sniper scores 3");
  // Too short once trimmed: dropped rather than shown as a stub.
  assert.equal(parseHeadlines([row({ kind: "result", headline: "Upset: A b" })]).length, 0);
});

test("headlines: ESPN art is requested at its drawn size; team tiles read away @ home", () => {
  assert.equal(
    sized("https://a.espncdn.com/i/headshots/nhl/players/full/1001.png", 420, 306),
    "https://a.espncdn.com/combiner/i?img=/i/headshots/nhl/players/full/1001.png&w=420&h=306",
  );
  // Anything that is not a plain ESPN image path is left alone.
  assert.equal(sized("https://example.com/a.png", 10, 10), "https://example.com/a.png");
  const [m] = parseHeadlines([row({ kind: "matchup", athlete_id: null, team_abbr: "hhh", opp_abbr: "VVV" })]);
  assert.deepEqual(m.teams.map((t) => t.abbr), ["VVV", "HHH"]);
  const [r] = parseHeadlines([row({ kind: "result", sport: "ncaab", athlete_id: null, team_abbr: "DOG", opp_abbr: "FAV", team_id: "58", opp_id: "57" })]);
  assert.deepEqual(r.teams, [
    { abbr: "DOG", logo: "https://a.espncdn.com/i/teamlogos/ncaa/500/58.png" },
    { abbr: "FAV", logo: "https://a.espncdn.com/i/teamlogos/ncaa/500/57.png" },
  ]);
  const css = readFileSync("src/app/burgundy-preview.css", "utf8");
  const hello = css.slice(css.indexOf("html[data-vq-burgundy] .h3-hello h1 {"));
  assert.match(hello.slice(0, 300), /var\(--font-display/);
  assert.doesNotMatch(hello.slice(0, 300), /Georgia/);
});

test("home faces: NBA headshots use the sized ESPN render, then the full file, then initials", () => {
  const src = readFileSync("src/components/home3/home3.tsx", "utf8");
  const face = src.slice(src.indexOf("function Face("), src.indexOf("function Strip("));
  assert.match(face, /useState\(\(\) => sized\(full, w \* 2, h \* 2\)\)/);
  assert.match(face, /src === full \? setFailed\(true\) : setSrc\(full\)/);
  assert.doesNotMatch(face, /src=\{`https:\/\/a\.espncdn\.com/);
});

test("home headliner: holds a placeholder while props load instead of flashing a game card", () => {
  const src = readFileSync("src/components/home3/home3.tsx", "utf8");
  const hl = src.slice(src.indexOf("function Headliner("));
  const wait = hl.indexOf('if (edges.state === "loading")');
  assert.ok(wait > 0, "loading guard present");
  assert.ok(wait < hl.indexOf("shownGame?.live"), "guard runs before any game or score card");
  assert.match(hl.slice(wait, wait + 400), /h3-hl-loading/);
});


test("podcast-first Home keeps unreviewed player headshots behind a local-only provider", () => {
  const src = readFileSync("src/components/home3/home3.tsx", "utf8");
  assert.match(src, /const LocalHomePlayerArt = createContext\(false\)/);
  assert.match(src, /<LocalHomePlayerArt.Provider value=\{true\}>\s*<div className="h3-layout hp-layout">/);
  assert.match(src, /\{localOnly \|\| failed \? \(/);
  assert.match(src, /const src = localOnly \? null : faceFor\("nhl", name, team\)/);
});
