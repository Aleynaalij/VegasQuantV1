import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema private; create schema auth;
    grant usage on schema private to authenticated;
    create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
    create function private.has_membership() returns boolean language sql as $$select true$$;
    create function private.age_member_allowed() returns boolean language sql as
      $$select current_setting('test.age_allowed',true) = 'yes'$$;
    create table public.member_prop_lays(id uuid default gen_random_uuid(),user_id uuid,title text,
      leg_keys text[],legs jsonb,first_tipoff timestamptz,unique(user_id,leg_keys));
  `);
  for (const filename of ["20261204170000_soccer_source_tables.sql", "20261204171000_soccer_quote_ingest_and_lays.sql", "20261204172000_soccer_lay_board.sql", "20261205120000_soccer_quote_books.sql"])
    await db.exec(await readFile(new URL(`../migrations/${filename}`, import.meta.url), "utf8"));

  const teams = (await db.query(`insert into soccer_teams(provider,provider_team_id,name)
    values ('the-odds-api','h','Home'),('the-odds-api','a','Away') returning id`)).rows;
  const match = (await db.query(`insert into soccer_matches(competition_key,season,provider,provider_match_id,
     home_team_id,away_team_id,kickoff,status,source_url,retrieved_at)
     values ('soccer_epl','2026','the-odds-api','pilot',$1,$2,now()+interval '1 hour','scheduled','https://example.com',now())
     returning id`, teams.map(team => team.id))).rows[0].id;
  const source = "https://api.the-odds-api.com/v4/sports/soccer_epl/events/pilot/odds";
  const batch = (market, age, quotes) => db.query(`select ingest_soccer_quotes($1,$2,now()-$3::interval,$4,$5)`,
    [match, market, age, source, JSON.stringify(quotes)]);
  await db.exec("set role authenticated");
  await assert.rejects(batch("match_goals", "5 minutes", []), /permission denied/);
  await db.exec("set role service_role");
  const line = { line: 2.5, over_price: -110, under_price: -110 };
  await batch("match_goals", "5 minutes", [line]);
  await batch("match_corners", "5 minutes", [{ ...line, line: 9.5 }]);
  await assert.rejects(batch("match_cards", "5 minutes", [line]), /check constraint/);
  const legs = (await db.query("select id as quote_id,'over' as side, 9999 as price from soccer_quotes")).rows;
  const save = () => db.query("select create_member_soccer_lay('Pilot',$1)", [JSON.stringify(legs)]);
  await db.exec("set role authenticated");
  await assert.rejects(save(), /age-eligible/);
  assert.equal((await db.query("select * from current_soccer_lay_quotes()")).rows.length, 0);
  await db.exec("set test.age_allowed='yes'");
  assert.equal((await db.query("select * from current_soccer_lay_quotes()")).rows.length, 2);
  const saved = await save();
  assert.equal(typeof saved.rows[0].create_member_soccer_lay, "string");
  await db.exec("reset role");
  const stored = (await db.query("select legs from member_prop_lays")).rows[0].legs;
  assert.deepEqual(stored.map(leg => leg.price), [-110, -110]);
  // That lay was saved with book-less keys. The book-identity migration re-keys it from its own snapshot.
  const pilotId = saved.rows[0].create_member_soccer_lay;
  assert.ok((await db.query("select leg_keys from member_prop_lays where id=$1", [pilotId])).rows[0].leg_keys
    .every(key => !key.includes("FanDuel")));
  await db.exec(await readFile(new URL("../migrations/20261205140000_soccer_lay_book_identity.sql", import.meta.url), "utf8"));
  const rekeyed = (await db.query("select leg_keys from member_prop_lays where id=$1", [pilotId])).rows[0].leg_keys;
  assert.ok(rekeyed.length === 2 && rekeyed.every(key => key.split("|")[4] === "FanDuel"), JSON.stringify(rekeyed));
  await batch("match_goals", "1 minute", []);
  await db.exec("set role authenticated");
  await assert.rejects(save(), /no longer current/);
  assert.equal((await db.query("select * from current_soccer_lay_quotes()")).rows.length, 1);

  // Books: a DraftKings batch keeps its own book and watermark; unknown books are refused.
  await db.exec("set role service_role");
  const book = (market, name, quotes) => db.query(`select ingest_soccer_quotes($1,$2,now()-interval '2 minutes',$3,$4,$5)`,
    [match, market, source, JSON.stringify(quotes), name]);
  await assert.rejects(book("match_cards", "Bet365", [{ ...line, line: 4.5, card_unit: "count" }]), /Invalid soccer quote batch/);
  await book("match_cards", "DraftKings", [{ ...line, line: 4.5, card_unit: "count" }]);
  await book("match_goals", "DraftKings", [{ ...line, line: 2.5, over_price: 105, under_price: -125 }]);
  await book("match_corners", "DraftKings", [{ ...line, line: 9.5, over_price: -120, under_price: 100 }]);
  await batch("match_goals", "30 seconds", [{ ...line, line: 2.5, over_price: -115, under_price: -105 }]);
  await db.exec("reset role");
  assert.deepEqual((await db.query("select book,market from private.soccer_quote_batches order by book,market")).rows
    .map(row => `${row.book}:${row.market}`),
    ["DraftKings:match_cards", "DraftKings:match_corners", "DraftKings:match_goals", "FanDuel:match_corners", "FanDuel:match_goals"]);

  // Card lines are stored but never shown or saveable: their settlement unit is unverified.
  const cardQuote = (await db.query("select id from soccer_quotes where market='match_cards'")).rows[0].id;
  await db.exec("set role authenticated");
  const board = (await db.query("select quote_id,book,market,over_price from current_soccer_lay_quotes()")).rows;
  assert.deepEqual(board.map(row => `${row.book}:${row.market}`).sort(),
    ["DraftKings:match_corners", "DraftKings:match_goals", "FanDuel:match_corners", "FanDuel:match_goals"]);
  const pick = name => board.filter(row => row.book === name).map(row => ({ quote_id: row.quote_id, side: "over" }));
  await assert.rejects(db.query("select create_member_soccer_lay('Cards',$1)",
    [JSON.stringify([pick("DraftKings")[0], { quote_id: cardQuote, side: "under" }])]), /settlement unit is verified/);

  // The same selections from two books are two lays: neither overwrites the other's book or price.
  const saveBook = async name => (await db.query("select create_member_soccer_lay($1,$2)",
    [`${name} pilot`, JSON.stringify(pick(name))])).rows[0].create_member_soccer_lay;
  const fdId = await saveBook("FanDuel");
  assert.equal(fdId, pilotId, "re-saving a lay saved before the migration refreshes it, not a duplicate");
  const dkId = await saveBook("DraftKings");
  assert.notEqual(fdId, dkId);
  assert.equal(await saveBook("FanDuel"), fdId, "re-saving from the same book updates that lay");
  await db.exec("reset role");
  const legsOf = async id => (await db.query("select legs from member_prop_lays where id=$1", [id])).rows[0].legs
    .map(leg => [leg.book, leg.market, leg.price]).sort();
  assert.deepEqual(await legsOf(fdId), [["FanDuel", "match_corners", -110], ["FanDuel", "match_goals", -115]]);
  assert.deepEqual(await legsOf(dkId), [["DraftKings", "match_corners", -120], ["DraftKings", "match_goals", 105]]);
  console.log("Soccer storage, access, quote pricing and withdrawn-line checks passed");
} finally {
  await db.close();
}
