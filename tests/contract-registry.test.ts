import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CATEGORIES,
  MEASURES,
  SOURCE_KINDS,
  canPublish,
  publishBlock,
  numberField,
  parseConditions,
  parseContract,
  parseIncentive,
  parseLink,
  parsePlayer,
  parseSource,
} from "../src/lib/contract-registry";

const NOW = new Date("2026-12-03T12:00:00Z");
const MIGRATION = readFileSync("supabase/migrations/20261203120000_contract_intelligence.sql", "utf8");

test("the form's lists match the database's check constraints", () => {
  for (const c of CATEGORIES) assert.match(MIGRATION, new RegExp(`'${c}'`));
  for (const m of MEASURES) assert.match(MIGRATION, new RegExp(`'${m}'`));
  for (const k of SOURCE_KINDS) assert.match(MIGRATION, new RegExp(`'${k}'`));
  const cats = MIGRATION.match(/category text not null check \(category in \(([\s\S]*?)\)\),/)![1].match(/'[a-z_]+'/g)!;
  assert.equal(cats.length, CATEGORIES.length);
});

test("a source is stamped with the retrieval time and checked like the database", () => {
  const ok = parseSource(
    { url: "https://example.com/a", publisher: "Example Team", kind: "team_announcement", license_basis: "cite_and_link", published_at: "2026-11-30" },
    NOW,
  );
  assert.ok(ok.ok);
  assert.equal(ok.row.retrieved_at, NOW.toISOString());
  assert.equal(ok.row.published_at, "2026-11-30T00:00:00Z");
  assert.equal(ok.row.title, null);
  const bad = parseSource({ url: "http://x", publisher: "X", kind: "blog", license_basis: "scraped", published_at: "2027-01-01" }, NOW);
  assert.equal(bad.ok, false);
  assert.equal(bad.ok === false && bad.errors.length, 5);
});

test("player ids follow the league's own id format", () => {
  assert.ok(parsePlayer({ league: "nfl", league_player_id: "00-0033873", display_name: "A Player" }).ok);
  assert.equal(parsePlayer({ league: "nfl", league_player_id: "3139477", display_name: "A Player" }).ok, false);
  assert.ok(parsePlayer({ league: "nba", league_player_id: "1628983", display_name: "A Player", espn_id: "123" }).ok);
  assert.equal(parsePlayer({ league: "nhl", league_player_id: "1", display_name: "A" }).ok, false);
});

test("contracts need ordered dates and an uppercase team code", () => {
  const c = parseContract({ team: "kc", effective_from: "2026-03-01", effective_to: "2029-02-28" });
  assert.ok(c.ok);
  assert.equal(c.row.team, "KC");
  assert.equal(c.row.supersedes, null);
  assert.equal(parseContract({ team: "KC", effective_from: "2026-03-01", effective_to: "2025-01-01" }).ok, false);
  assert.equal(parseContract({ team: "KC", effective_from: "2026-03-01", effective_to: "2027-01-01", supersedes: "x" }).ok, false);
});

test("blank thresholds and payouts stay undisclosed; nothing is filled in", () => {
  const i = parseIncentive({ season: "2026", category: "receiving_yards", measure: "total", threshold: "", payout_usd: "", tier: "1" });
  assert.ok(i.ok);
  assert.equal(i.row.threshold, null);
  assert.equal(i.row.threshold_disclosed, false);
  assert.equal(i.row.payout_usd, null);
  assert.equal(i.row.payout_disclosed, false);
  const j = parseIncentive({ season: "2026", category: "receiving_yards", measure: "total", threshold: "1,000", payout_usd: "$750,000", team_dependent: "on" });
  assert.ok(j.ok);
  assert.equal(j.row.threshold, 1000);
  assert.equal(j.row.payout_usd, 750000);
  assert.equal(j.row.team_dependent, true);
  assert.equal(parseIncentive({ season: "2026", category: "fg_pct", measure: "percentage", threshold: "120" }).ok, false);
  assert.equal(parseIncentive({ season: "26", category: "x", measure: "y", threshold: "-1", tier: "11" }).ok, false);
  assert.equal(numberField("abc"), "invalid");
});

test("conditions parse one per line with a kind", () => {
  assert.deepEqual(parseConditions("team: Team makes the playoffs\n\nPlays 50% of snaps"), [
    { kind: "team", text: "Team makes the playoffs" },
    { kind: "other", text: "Plays 50% of snaps" },
  ]);
});

test("links support or contradict, with a short excerpt", () => {
  assert.ok(parseLink({ stance: "contradicts", excerpt: "x" }).ok);
  assert.equal(parseLink({ stance: "maybe" }).ok, false);
  assert.equal(parseLink({ excerpt: "x".repeat(301) }).ok, false);
});

test("publish is offered only where the guard accepts it", () => {
  assert.equal(canPublish("ready", false, "active"), true);
  for (const r of ["needs_sources", "contradicted", "stale", "threshold_undisclosed"]) assert.equal(canPublish(r, false, "active"), false);
  assert.equal(canPublish("ready", true, "active"), false);
  // Codex #340: a verified incentive left on an amended (replaced) contract is not offered.
  for (const c of ["amended", "terminated", "expired", ""]) assert.equal(canPublish("ready", false, c), false);
  assert.match(publishBlock("amended")!, /Contract is amended/);
  assert.equal(publishBlock("active"), null);
});

test("the registry screen writes as the signed-in admin, never with a service key", () => {
  const src = readFileSync("src/components/contract-intel/contract-registry.tsx", "utf8");
  assert.match(src, /useIsAdmin\(\)/);
  assert.doesNotMatch(src, /service_role|SERVICE_ROLE|verification_status:\s*["']/);
  assert.doesNotMatch(src, /\.delete\(/);
});

test("Codex #340: lookups answer only for the identity asked; replacements are their own step", () => {
  const src = readFileSync("src/components/contract-intel/contract-registry.tsx", "utf8");
  assert.match(src, /if \(identity\.current !== asked\) return;/);
  assert.match(src, /\.eq\("id", cid\)\.eq\("player_id", pid\)/);
  const replace = src.slice(src.indexOf("if (contract?.row.supersedes)"), src.indexOf('void run("Recorded."'));
  assert.match(replace, /from\("contracts"\)/);
  assert.doesNotMatch(replace, /contract_incentives|contract_incentive_sources/);
});

test("Codex #340: the queue is fetched by id, not cut from a page of recent records", () => {
  const src = readFileSync("src/components/contract-intel/contract-registry.tsx", "utf8");
  assert.match(src, /\.in\("id", ids\.slice\(k, k \+ 100\)\)/);
  assert.match(src, /contracts\(team,status,/);
});
