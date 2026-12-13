// Soccer legs in saved prop lays: the guarded patch of create_member_prop_lay on the production-shape
// replay, Save at the best current book, every refusal, the unchanged NHL leg, and the rollback.
// Synthetic fixtures only. Run: node tests/sql/soccer-member-prop-lays.mjs
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { runSql, sportsChainDb } from "./lib/sports-chain.mjs";

const FN = "private.create_member_prop_lay(text,jsonb)";
const MIGRATION =
  "supabase/migrations/20261213150000_soccer_member_prop_lays.sql";
const ROLLBACK = "supabase/rollback/20261213150000_soccer_member_prop_lays.sql";

const db = await sportsChainDb();
await runSql(db, "supabase/migrations/20261211220000_nhl_shots_on_goal.sql");
const hash = async () =>
  (
    await db.query(
      "select encode(sha256(convert_to(btrim(prosrc),'UTF8')),'hex') h from pg_proc where oid=to_regprocedure($1)",
      [FN],
    )
  ).rows[0].h;

// The replay rebuilds the body the migration's guard expects (production on Dec 13).
const baseline = await hash();
const migration = readFileSync(MIGRATION, "utf8");
assert.ok(migration.includes(`'${baseline}'`), "baseline hash");
await runSql(db, MIGRATION);
const patched = await hash();
assert.notEqual(patched, baseline);
assert.ok(
  readFileSync(ROLLBACK, "utf8").includes(`'${patched}'`),
  "rollback guards the patched body",
);
// A second run meets the changed body and stops instead of patching twice.
await assert.rejects(
  db.exec(migration),
  /review the soccer prop lays patch \(baseline\)/,
);
await db.exec(
  "rollback; drop function if exists pg_temp.patch(text,text,text[])",
);
assert.equal(await hash(), patched);

// Fixtures: an upcoming Premier League match, one already started, and an NHL game.
const now = Date.now();
const iso = (ms) => new Date(now + ms).toISOString();
const H = 3600000;
const game = async (sport, provider, start, status = "STATUS_SCHEDULED") =>
  (
    await db.query(
      `insert into public.sports_games(sport,provider_id,slug,start_time,payload)
       values($1,$2,$3,$4,$5) returning id`,
      [
        sport,
        provider,
        `synthetic-${provider}`,
        start,
        {
          completed: false,
          start_time_tbd: false,
          status,
          home: { name: "Home Fixture" },
          away: { name: "Away Fixture" },
        },
      ],
    )
  ).rows[0].id;
// The replay's sport check predates soccer fixtures in sports_games' own writer; widen it for the test.
await db.exec(
  "alter table public.sports_games drop constraint if exists sports_games_sport_check",
);
const G = await game("soccer", "9001", iso(5 * H));
const LIVE = await game(
  "soccer",
  "9002",
  iso(-10 * 60000),
  "STATUS_IN_PROGRESS",
);
let n = 0;
const quote = (book, market, at, outcomes, game_id = G) =>
  db.query(
    `insert into public.sports_book_quotes(game_id,book,market,observed_at,payload,fingerprint)
     values($1,$2,$3,$4,$5,$6)`,
    [game_id, book, market, at, { book, market, outcomes }, `fixture-${++n}`],
  );
const yes = (description, price) => ({ name: "Yes", description, price });
const over = (description, point, price) => ({
  name: "Over",
  description,
  point,
  price,
});
await quote("BetMGM", "player_goal_scorer_anytime", iso(-2 * H), [
  yes("Fixture Striker", 150),
  yes("Joao Pedro", 150),
]);
// Caesars' newest snapshot (+165) stands; its older +400 and a 25-hour-old +900 never count.
await quote("Caesars", "player_goal_scorer_anytime", iso(-1 * H), [
  yes("Fixture Striker", 165),
  yes("João  Pedro", 200),
]);
await quote("Caesars", "player_goal_scorer_anytime", iso(-3 * H), [
  yes("Fixture Striker", 400),
]);
await quote("BetRivers", "player_goal_scorer_anytime", iso(-25 * H), [
  yes("Fixture Striker", 900),
  yes("Stale Only", 200),
]);
await quote("BetMGM", "player_shots_on_target", iso(-1 * H), [
  over("Fixture Striker", 1.5, -120),
  { name: "Under", description: "Fixture Striker", point: 1.5, price: -110 },
]);
await quote(
  "BetMGM",
  "player_goal_scorer_anytime",
  iso(-1 * H),
  [yes("Live Player", 300)],
  LIVE,
);
// A future-stamped snapshot is never read.
await quote("DraftKings", "player_goal_scorer_anytime", iso(10 * 60000), [
  yes("Fixture Striker", 999),
]);

const who = "00000000-0000-4000-8000-0000000000c1",
  sid = "00000000-0000-4000-8000-0000000000c2";
await db.query("insert into auth.users(id) values($1)", [who]);
await db.query(
  "insert into auth.sessions values($1,$2,now()+interval '2 hours')",
  [sid, who],
);
await db.query(
  "select set_config('app.uid',$1,false),set_config('request.jwt.claims',$2,false)",
  [who, JSON.stringify({ session_id: sid })],
);
await db.exec("set app.member='yes';set app.age='yes';set role authenticated");

const scorer = {
  sport: "soccer",
  game_id: G,
  market: "player_goal_scorer_anytime",
  player: "Fixture Striker",
  side: "over",
  line: 0.5,
};
const shots = {
  ...scorer,
  market: "player_shots_on_target",
  line: 1.5,
};
const save = (legs, title = "Soccer fixture") =>
  db.query("select public.create_member_prop_lay($1,$2::jsonb) id", [
    title,
    JSON.stringify(legs),
  ]);

const id = (await save([scorer, shots])).rows[0].id;
const row = (
  await db.query(
    "select legs,leg_keys from public.member_prop_lays where id=$1",
    [id],
  )
).rows[0];
assert.deepEqual(
  row.legs.map((l) => [
    l.sport,
    l.market,
    l.line,
    l.side,
    l.price,
    l.book,
    l.game,
  ]),
  [
    [
      "soccer",
      "player_goal_scorer_anytime",
      0.5,
      "over",
      165,
      "Caesars",
      "Home Fixture v Away Fixture",
    ],
    [
      "soccer",
      "player_shots_on_target",
      1.5,
      "over",
      -120,
      "BetMGM",
      "Home Fixture v Away Fixture",
    ],
  ],
);
assert.equal(row.legs[0].athlete_id, null);
assert.deepEqual(row.leg_keys, [
  `soccer|${G}|player_goal_scorer_anytime|fixture striker|0.5|over`,
  `soccer|${G}|player_shots_on_target|fixture striker|1.5|over`,
]);

// Names match the way the desk groups them (best-price.ts playerKey): one book's "Joao Pedro" and
// another's "João  Pedro" are one player, so Save keeps the best of both.
for (const player of ["João Pedro", "Joao Pedro", "JOAO PEDRO."]) {
  const saved = (await save([shots, { ...scorer, player }])).rows[0].id;
  const leg = (
    await db.query("select legs from public.member_prop_lays where id=$1", [
      saved,
    ])
  ).rows[0].legs[1];
  assert.deepEqual([leg.price, leg.book], [200, "Caesars"], player);
}
await assert.rejects(
  db.query("select private.prop_player_key('x')"),
  /permission denied/,
  "the name key is server-only",
);

for (const [why, leg, err] of [
  ["under", { ...shots, side: "under" }, /not valid/],
  ["scorer at another line", { ...scorer, line: 1.5 }, /not valid/],
  ["goal or assist", { ...scorer, market: "goal_or_assist" }, /not valid/],
  ["unknown market", { ...scorer, market: "player_goals" }, /not valid/],
  ["only a stale quote", { ...scorer, player: "Stale Only" }, /has moved/],
  ["a moved line", { ...shots, line: 2.5 }, /has moved/],
  [
    "started match",
    { ...scorer, game_id: LIVE, player: "Live Player" },
    /not started/,
  ],
  ["soccer market on an NHL leg", { ...scorer, sport: "nhl" }, /not valid/],
])
  await assert.rejects(save([shots, leg]), err, why);
await assert.rejects(
  save([shots, { ...shots }]),
  /one line per player and stat/,
  "same player and stat twice",
);

// The other sports keep their FanDuel snapshot: an NHL leg on a soccer game id is not a game.
await assert.rejects(
  save([scorer, { ...scorer, sport: "nhl", market: "player_goals" }]),
  /not started/,
);

// Rollback restores the baseline body byte for byte; saved lays are kept.
await db.exec("reset role");
await runSql(db, ROLLBACK);
assert.equal(await hash(), baseline);
assert.equal(
  (await db.query("select count(*)::int c from public.member_prop_lays"))
    .rows[0].c,
  4,
);
console.log(
  "soccer member prop lays: ok",
  createHash("sha256").update(patched).digest("hex").slice(0, 8),
);
