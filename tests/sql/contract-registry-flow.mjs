import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import assert from "node:assert/strict";
import registry from "../../src/lib/contract-registry.ts";
import progress from "../../src/lib/contract-progress.ts";
// The libraries compile as CommonJS under tsx, so their exports arrive on the default import.
const { canPublish, parseContract, parseIncentive, parseLink, parsePlayer, parseSource } = registry;
const { REQUIRED_COLUMNS, reconcileNfl, unchanged } = progress;
const full = (o) => ({ ...Object.fromEntries(REQUIRED_COLUMNS.map((c) => [c, "0"])), ...o });
// The rows the admin registry screen and the nightly progress job actually send, replayed against the
// real migration: the entry flow lands unverified, sources derive verification, the admin publishes,
// the service role writes progress but cannot publish. Synthetic data. Run: node --import tsx <file>
const db = new PGlite();
const ADMIN = "00000000-0000-4000-8000-0000000000ad";
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
create schema private; create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table private.admin_users(user_id uuid primary key); insert into private.admin_users values ('${ADMIN}');
create function private.is_admin() returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from private.admin_users where user_id=auth.uid())$$;
create function private.has_membership() returns boolean language sql stable as $$select false$$;
create function private.age_member_allowed() returns boolean language sql stable as $$select false$$;
create function private.immutable() returns trigger language plpgsql as $$begin raise exception 'Published records are immutable.'; end$$;
grant usage on schema private to authenticated, anon, service_role; grant usage on schema auth to authenticated, anon, service_role;
grant execute on all functions in schema private to authenticated, anon, service_role;
grant execute on all functions in schema auth to authenticated, anon, service_role;`);
await db.exec(fs.readFileSync("supabase/migrations/20261203120000_contract_intelligence.sql", "utf8"));

const as = async (uid, role = "authenticated") =>
  db.exec(`reset role; select set_config('request.jwt.claim.sub','${uid || ""}',false); set role ${role};`);
// What supabase-js sends for .insert(row).select("id"): one row of named columns.
const insert = async (table, row) => {
  const cols = Object.keys(row);
  const r = await db.query(
    `insert into public.${table}(${cols.join(",")}) values(${cols.map((c, i) => `$${i + 1}${typeof row[c] === "object" && row[c] !== null ? "::jsonb" : ""}`).join(",")}) returning *`,
    cols.map((c) => (typeof row[c] === "object" && row[c] !== null ? JSON.stringify(row[c]) : row[c])),
  );
  return r.rows[0];
};
const ok = (p) => {
  assert.ok(p.ok, JSON.stringify(p));
  return p.row;
};
const one = async (sql) => (await db.query(sql)).rows[0];

// 1. The admin's New incentive form: source, player, contract, incentive, link.
await as(ADMIN);
const form = {
  league: "nfl", league_player_id: "00-0012345", display_name: "Synthetic Receiver",
  team: "kc", effective_from: "2026-03-01", effective_to: "2028-02-28",
  season: "2026", category: "receiving_yards", measure: "total", threshold: "1,000", payout_usd: "$500,000", tier: "1",
  conditions: "team: Team makes the playoffs", url: "https://example.com/synthetic", publisher: "Synthetic Wire",
  kind: "journalist", license_basis: "cite_and_link", stance: "supports", excerpt: "1,000 receiving yards earns $500,000",
};
const src = await insert("contract_sources", ok(parseSource(form, new Date())));
const player = await insert("contract_players", ok(parsePlayer(form)));
const contract = await insert("contracts", { ...ok(parseContract(form)), player_id: player.id, source_id: src.id });
const inc = await insert("contract_incentives", { ...ok(parseIncentive(form)), contract_id: contract.id });
assert.equal(inc.verification_status, "unverified");
assert.equal(inc.published, false);
await insert("contract_incentive_sources", { incentive_id: inc.id, source_id: src.id, ...ok(parseLink(form)) });
assert.equal((await one(`select verification_status from public.contract_incentives where id='${inc.id}'`)).verification_status, "single_source");
assert.equal((await one(`select reason from public.contract_review_queue where id='${inc.id}'`)).reason, "needs_sources");
await assert.rejects(db.exec(`update public.contract_incentives set published=true where id='${inc.id}'`), /Only a verified/);

// 2. "Link a source" from the queue: a team announcement verifies it; the queue says ready.
const team = await insert("contract_sources", ok(parseSource({ ...form, url: "https://example.net/team", publisher: "Synthetic Team", kind: "team_announcement", license_basis: "public_record" }, new Date())));
await insert("contract_incentive_sources", { incentive_id: inc.id, source_id: team.id, ...ok(parseLink({ stance: "supports" })) });
assert.equal((await one(`select reason from public.contract_review_queue where id='${inc.id}'`)).reason, "ready");

// 3. The nightly job (service role) writes progress, never publishes, and skips repeats.
await as("", "service_role");
await assert.rejects(db.exec(`update public.contract_incentives set published=true where id='${inc.id}'`), /Only an admin/);
const rows = [
  full({ player_id: "00-0012345", season: "2026", season_type: "REG", week: "1", game_id: "g1", team: "KC", receiving_yards: "90" }),
  full({ player_id: "00-0012345", season: "2026", season_type: "REG", week: "2", game_id: "g2", team: "KC", receiving_yards: "60" }),
];
const tracked = [{ id: inc.id, season: 2026, category: "receiving_yards", measure: "total", threshold: 1000, gsisId: "00-0012345", team: "KC" }];
const { snapshots } = reconcileNfl(tracked, rows, 2026, new Date(Math.floor(Date.now() / 60000) * 60000));
const wrote = await insert("contract_incentive_progress", snapshots[0]);
assert.equal(Number(wrote.stat_value), 150);
assert.equal(wrote.games_remaining, 15);
assert.equal(wrote.computed.required_per_game, 56.7);
const latest = await one(`select stat_value,games_played,games_remaining from public.contract_incentive_progress where incentive_id='${inc.id}' order by as_of desc limit 1`);
assert.equal(unchanged(latest, snapshots[0]), true);

// 4. The admin publishes; voiding unpublishes and drops it from the queue.
await as(ADMIN);
await db.exec(`update public.contract_incentives set published=true where id='${inc.id}'`);
assert.equal((await one(`select published from public.contract_incentives where id='${inc.id}'`)).published, true);
await db.exec(`update public.contract_incentives set incentive_status='voided' where id='${inc.id}'`);
assert.equal((await one(`select published from public.contract_incentives where id='${inc.id}'`)).published, false);
assert.equal((await db.query(`select 1 from public.contract_review_queue where id='${inc.id}'`)).rows.length, 0);

// 5. Codex #340: replacing a contract is its own step. The replacement alone amends the old deal and
// unpublishes its incentives; the incentive is then recorded on the new contract. A contract chosen
// for another player fails the ownership check the screen runs before writing.
const p2 = await insert("contract_players", ok(parsePlayer({ ...form, league_player_id: "00-0054321", display_name: "Second Player" })));
const c2 = await insert("contracts", { ...ok(parseContract(form)), player_id: p2.id, source_id: src.id });
const i2 = await insert("contract_incentives", { ...ok(parseIncentive({ ...form, category: "receptions", threshold: "80" })), contract_id: c2.id });
await insert("contract_incentive_sources", { incentive_id: i2.id, source_id: team.id, stance: "supports" });
await db.exec(`update public.contract_incentives set published=true where id='${i2.id}'`);
const repl = await insert("contracts", { ...ok(parseContract({ ...form, effective_from: "2026-11-01", effective_to: "2030-02-28", supersedes: c2.id })), player_id: p2.id, source_id: team.id });
assert.equal((await one(`select status from public.contracts where id='${c2.id}'`)).status, "amended");
assert.equal((await one(`select published from public.contract_incentives where id='${i2.id}'`)).published, false);
// The queue still calls it ready (verified and fresh), so the screen must check the contract too.
assert.equal((await one(`select reason from public.contract_review_queue where id='${i2.id}'`)).reason, "ready");
assert.equal(canPublish("ready", false, "amended"), false);
await assert.rejects(db.exec(`update public.contract_incentives set published=true where id='${i2.id}'`), /contract is not active/);
await insert("contract_incentives", { ...ok(parseIncentive({ ...form, category: "receptions", threshold: "80" })), contract_id: repl.id });
const own = async (cid, pid) => (await db.query(`select id from public.contracts where id=$1 and player_id=$2`, [cid, pid])).rows.length;
assert.equal(await own(repl.id, p2.id), 1);
assert.equal(await own(repl.id, player.id), 0);

// 6. A visitor's session (not an admin) cannot use the entry form at all.
await as("00000000-0000-4000-8000-0000000000b2");
await assert.rejects(insert("contract_sources", ok(parseSource({ ...form, url: "https://example.com/x" }, new Date()))), /row-level security|permission/);
console.log("contract registry flow: ok");
