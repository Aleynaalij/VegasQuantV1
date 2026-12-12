// Separate production-shape migration test. Real login is covered only by check.mjs.
import { sportsChainDb, runSql } from "../../tests/sql/lib/sports-chain.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
const db = await sportsChainDb();
try {
  const hash = async () =>
    (
      await db.query(
        "select encode(sha256(convert_to(btrim(prosrc),'UTF8')),'hex') h from pg_proc where oid='public.sports_home(text,integer)'::regprocedure",
      )
    ).rows[0].h;
  const before = await hash();
  await runSql(db, "supabase/migrations/20261211220000_nhl_shots_on_goal.sql");
  const after = await hash();
  assert.notEqual(after, before);
  console.log("sports_home before and after #396", before, after);
  const body = '{"synthetic":true}',
    now = Date.now();
  const src = {
    url: "https://fixture.invalid",
    sha256: createHash("sha256").update(body).digest("hex"),
    retrieved_at: new Date(now).toISOString(),
  };
  const game = {
    sport: "soccer",
    slug: "synthetic-911",
    provider_id: "911",
    start_time: new Date(now + 7200000).toISOString(),
    status: "STATUS_SCHEDULED",
    start_time_tbd: false,
    completed: false,
    away: { id: "a", provider_id: "1", name: "Away Town" },
    home: { id: "b", provider_id: "2", name: "Home United" },
    source: src,
  };
  const ingest = async (batch) =>
    (
      await db.query("select public.ingest_sports($1) r", [
        { sport: "soccer", source: { ...src, body }, ...batch },
      ])
    ).rows[0].r;
  await ingest({ games: [game] });
  const id = (
    await db.query("select id from public.sports_games where sport='soccer'")
  ).rows[0].id;
  const markets = [
    ["home", "Home United", 120],
    ["draw", "Draw", 240],
    ["away", "Away Town", 210],
    [null, "Over", -110],
    [null, "Under", 105],
  ].map(([side, selection, odds]) => ({
    game_id: id,
    sport: "soccer",
    book: "FanDuel",
    period: "full_game",
    market: side ? "h2h" : "totals",
    side,
    selection,
    direction: side ? null : selection,
    line: side ? null : 2.5,
    odds,
    player: null,
    athlete_id: null,
    observed_at: new Date(now - 60000).toISOString(),
    expires_at: new Date(now + 1500000).toISOString(),
    settlement: "regulation_90",
    settlement_note: "90 minutes plus stoppage time",
    source: src,
  }));
  assert.equal((await ingest({ markets })).markets_inserted, 5);
  for (const [name, member, role] of [
    ["member", true, "authenticated"],
    ["free", false, "authenticated"],
    ["guest", false, "anon"],
  ]) {
    await db.exec(
      "reset role;set app.admin='no';set app.age='yes';set app.member='" +
        (member ? "yes" : "no") +
        "';set app.uid='" +
        (role === "anon" ? "" : "00000000-0000-4000-8000-000000000001") +
        "';set role " +
        role,
    );
    const p = (await db.query("select public.sports_home('soccer',10) p"))
      .rows[0].p;
    assert.equal(p.access, member);
    assert.deepEqual(
      p.games.map((g) => g.id),
      [id],
    );
    assert.deepEqual(
      p.markets.map(({ id, ...m }) => m).sort((a, b) => a.odds - b.odds),
      member ? [...markets].sort((a, b) => a.odds - b.odds) : [],
    );
    console.log(
      "PASS #396 EPL",
      name,
      p.games.length,
      "fixture",
      p.markets.length,
      "lines",
    );
  }
} finally {
  await db.close();
}
