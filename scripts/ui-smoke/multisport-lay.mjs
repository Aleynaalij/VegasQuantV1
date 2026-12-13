// Synthetic source snapshots only. No requests are sent to real providers or Gambly.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { runSql, sportsChainDb } from "../../tests/sql/lib/sports-chain.mjs";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
});
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";
const uid = "00000000-0000-0000-0000-000000000001";
const nflId = "00000000-0000-0000-0000-000000000002";
const nhlId = "00000000-0000-0000-0000-000000000003";
const date = (m) => new Date(Date.now() + 60_000 * m).toISOString();
const captured = date(-5),
  tipoff = date(80),
  expiry = date(20);
const sogSmoke = process.env.NHL_SOG_SMOKE === "1";
const refreshVersion = readFileSync(
  "src/components/app-refresh-notice.tsx",
  "utf8",
).match(/const VERSION = "([^"]+)"/)[1];
const hockeyMarket = sogSmoke ? "player_shots_on_goal" : "player_goals";
const source = { url: "https://fixture.example/book" };
const game = {
  id: nflId,
  home_team: "Football Home",
  away_team: "Football Away",
  kickoff: tipoff,
};
const nfl = {
  id: "obs",
  game_id: nflId,
  provider: "The Odds API props",
  source: source.url,
  observed_at: captured,
  recorded_at: captured,
  payload: {
    book: "FanDuel",
    market: "player_pass_yds",
    outcomes: [
      {
        name: "Over",
        description: "Fixture Quarterback",
        point: 210.5,
        price: -110,
      },
      {
        name: "Under",
        description: "Fixture Quarterback",
        point: 210.5,
        price: -105,
      },
    ],
  },
};
const hockey = (withLines) => ({
  version: 1,
  sport: "nhl",
  access: true,
  games: [
    {
      id: nhlId,
      sport: "nhl",
      home: { name: "Hockey Home" },
      away: { name: "Hockey Away" },
      status: "STATUS_SCHEDULED",
      completed: false,
      start_time_tbd: false,
      start_time: tipoff,
    },
  ],
  markets: withLines
    ? ["Over", "Under"].map((direction) => ({
        id: direction,
        game_id: nhlId,
        sport: "nhl",
        book: "FanDuel",
        market: hockeyMarket,
        period: "full_game",
        player: "Fixture Skater",
        athlete_id: null,
        line: sogSmoke ? 2.5 : 0.5,
        odds: -110,
        direction,
        observed_at: captured,
        expires_at: expiry,
        settlement: "skater_stats_excluding_shootout",
        source,
      }))
    : [],
});
/**
 * NHL shots on goal (NHL_SOG_SMOKE=1): the production-shape writers from the SOG SQL test, patched by
 * the real #396 migration. The board reads the real sports_home and Save runs the real writer; NHL
 * quotes arrive only through the #386 snapshot writer, as sports-sync sends them.
 */
const asMember = async (db, f) => {
  await db.exec("set role authenticated");
  try {
    return await f();
  } finally {
    await db.exec("reset role");
  }
};
let snapshots = 0;
async function nhlSnapshot(db, withShots, odds = { Over: -112, Under: -110 }, expires = expiry) {
  const retrieved = new Date(Date.now() + ++snapshots * 1000).toISOString();
  const src = { url: "https://fixture.example/odds", sha256: "0".repeat(64), retrieved_at: retrieved };
  const body = '{"fixture":true}';
  const { createHash } = await import("node:crypto");
  src.sha256 = createHash("sha256").update(body).digest("hex");
  const row = (extra) => ({
    game_id: nhlId,
    sport: "nhl",
    book: "FanDuel",
    period: "full_game",
    player: "Fixture Skater",
    selection: "Fixture Skater",
    athlete_id: null,
    side: null,
    observed_at: date(-5 + snapshots / 60),
    expires_at: expires,
    settlement: "skater_stats_excluding_shootout",
    settlement_note: "Synthetic fixture",
    source: src,
    ...extra,
  });
  const markets = [row({ market: "player_goal_scorer_anytime", direction: "Yes", line: null, odds: 250 })];
  if (withShots)
    for (const direction of ["Over", "Under"])
      markets.push(row({ market: "player_shots_on_goal", direction, line: 2.5, odds: odds[direction] }));
  await db.query("select public.ingest_nhl_scorer_snapshot($1,$2)", [
    nhlId,
    { sport: "nhl", source: { ...src, body }, markets },
  ]);
}
async function sogFixtureDb() {
  const db = await sportsChainDb();
  await runSql(db, "supabase/migrations/20261211220000_nhl_shots_on_goal.sql");
  await db.exec(`
create table public.nba_games(id uuid primary key default gen_random_uuid(), away_team text, home_team text, away_abbreviation text, home_abbreviation text, tipoff timestamptz, tipoff_tbd boolean default false);
create table public.nba_observations(id uuid primary key default gen_random_uuid(), game_id uuid, kind text, observed_at timestamptz, recorded_at timestamptz, payload jsonb);
create table public.games(id uuid primary key default gen_random_uuid(), sport text, away_team text, home_team text, kickoff timestamptz, kickoff_tbd bool);
create table public.source_observations(id uuid primary key default gen_random_uuid(), game_id uuid, kind text, provider text, source text, observed_at timestamptz, recorded_at timestamptz, payload jsonb);
revoke all on public.nba_observations,public.source_observations from public,anon,authenticated;`);
  const sid = "10000000-0000-0000-0000-000000000901";
  await db.query("insert into auth.users(id) values ($1)", [uid]);
  await db.query("insert into auth.sessions values ($1,$2,now()+interval '15 minutes')", [sid, uid]);
  await db.query(
    "select set_config('app.uid',$1,false),set_config('request.jwt.claims',$2,false),set_config('app.member','yes',false),set_config('app.age','yes',false)",
    [uid, JSON.stringify({ session_id: sid })],
  );
  await db.query(
    "insert into public.games(id,sport,away_team,home_team,kickoff,kickoff_tbd) values($1,'nfl',$2,$3,$4,false)",
    [game.id, game.away_team, game.home_team, game.kickoff],
  );
  await db.query(
    "insert into public.source_observations(game_id,kind,provider,source,observed_at,recorded_at,payload) values($1,'odds',$2,$3,$4,$5,$6)",
    [nfl.game_id, nfl.provider, nfl.source, nfl.observed_at, nfl.recorded_at, nfl.payload],
  );
  const body = '{"fixture":true}';
  const { createHash } = await import("node:crypto");
  const src = { url: "https://fixture.example/scoreboard", sha256: createHash("sha256").update(body).digest("hex"), retrieved_at: new Date().toISOString() };
  await db.query("select public.ingest_sports($1)", [
    {
      sport: "nhl",
      source: { ...src, body },
      games: [
        {
          id: nhlId,
          sport: "nhl",
          provider_id: "9001",
          slug: "hockey-away-at-hockey-home",
          start_time: tipoff,
          start_time_tbd: false,
          completed: false,
          status: "STATUS_SCHEDULED",
          away: { id: "a", provider_id: "1", name: "Hockey Away" },
          home: { id: "b", provider_id: "2", name: "Hockey Home" },
          source: src,
        },
      ],
    },
  ]);
  // The fixture's game id is fixed so legs and quotes can name it.
  await db.query("update public.sports_games set id=$1 where provider_id='9001'", [nhlId]);
  await nhlSnapshot(db, true);
  return db;
}
async function fixtureDb() {
  const db = new PGlite();
  await db.exec(`
create role anon; create role authenticated;
create schema private; create schema auth;
create table auth.users(id uuid primary key, deleted_at timestamptz, banned_until timestamptz, is_anonymous boolean default false);
create table auth.sessions(id uuid primary key, user_id uuid not null, not_after timestamptz);
create function auth.jwt() returns jsonb language sql stable as
  $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table private.members(user_id uuid primary key);
create function private.has_membership() returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from private.members where user_id=auth.uid())$$;
create function private.age_member_allowed() returns boolean language sql stable as $$select current_setting('request.fixture_age',true) is distinct from 'denied'$$;
grant usage on schema private to authenticated, anon; grant usage on schema public to authenticated, anon;
create table public.nba_games(id uuid primary key default gen_random_uuid(), away_team text, home_team text, away_abbreviation text, home_abbreviation text, tipoff timestamptz, tipoff_tbd boolean default false);
create table public.nba_observations(id uuid primary key default gen_random_uuid(), game_id uuid, kind text, observed_at timestamptz, recorded_at timestamptz, payload jsonb);
revoke all on public.nba_observations from public, anon, authenticated;
create table public.games(id uuid primary key default gen_random_uuid(), sport text, away_team text, home_team text, kickoff timestamptz, kickoff_tbd bool);
create table public.source_observations(id uuid primary key default gen_random_uuid(), game_id uuid, kind text, provider text, source text, observed_at timestamptz, recorded_at timestamptz, payload jsonb);
create table public.sports_games(id uuid primary key default gen_random_uuid(), sport text, start_time timestamptz, payload jsonb);
create table public.sports_markets(id uuid primary key default gen_random_uuid(), game_id uuid, observed_at timestamptz, expires_at timestamptz, payload jsonb);
revoke all on public.source_observations,public.sports_markets from public,anon,authenticated;
`);
  for (const m of [
    "20261204040000_member_prop_lays",
    "20261204050000_member_prop_lays_quote_time",
    "20261204060000_member_prop_lays_line_window",
    "20261204141000_multisport_member_prop_lays",
  ])
    await db.exec(readFileSync(`supabase/migrations/${m}.sql`, "utf8"));

  await db.query("insert into auth.users(id) values ($1)", [uid]);
  const sid = "10000000-0000-0000-0000-000000000901";
  await db.query(
    "insert into auth.sessions values ($1,$2,now()+interval '15 minutes')",
    [sid, uid],
  );
  await db.query("select set_config('request.jwt.claims',$1,false)", [
    JSON.stringify({ session_id: sid }),
  ]);
  await db.query("insert into private.members values ($1)", [uid]);
  await db.query(
    "insert into public.games(id,sport,away_team,home_team,kickoff,kickoff_tbd) values($1,'nfl',$2,$3,$4,false)",
    [game.id, game.away_team, game.home_team, game.kickoff],
  );
  await db.query(
    "insert into public.source_observations(game_id,kind,provider,source,observed_at,recorded_at,payload) values($1,'odds',$2,$3,$4,$5,$6)",
    [
      nfl.game_id,
      nfl.provider,
      nfl.source,
      nfl.observed_at,
      nfl.recorded_at,
      nfl.payload,
    ],
  );
  const h = hockey(true);
  await db.query(
    "insert into public.sports_games(id,sport,start_time,payload) values($1,'nhl',$2,$3)",
    [nhlId, tipoff, h.games[0]],
  );
  for (const row of h.markets)
    await db.query(
      "insert into public.sports_markets(game_id,observed_at,expires_at,payload) values($1,$2,$3,$4)",
      [nhlId, row.observed_at, row.expires_at, row],
    );
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [uid]);
  await db.exec("set role authenticated");
  return db;
}
try {
  for (const width of [390, 1440]) {
    const db = sogSmoke ? await sogFixtureDb() : await fixtureDb();
    const ctx = await browser.newContext({
      viewport: { width, height: 900 },
      reducedMotion: "reduce",
    });
    await ctx.addInitScript(({ id, version }) => {
      sessionStorage.setItem("vq-prompt-shown", "fixture");
      // The app-refresh notice can cover a page reloaded mid-test; members who updated never see it.
      localStorage.setItem("vq-app-refresh:" + id, version);
      localStorage.setItem(
        "sb-127-auth-token",
        JSON.stringify({
          access_token: "smoke",
          refresh_token: "smoke",
          token_type: "bearer",
          expires_in: 86400,
          expires_at: Math.floor(Date.now() / 1000) + 86400,
          user: {
            id,
            aud: "authenticated",
            role: "authenticated",
            app_metadata: {},
            user_metadata: { vq_welcome_version: 1 },
          },
        }),
      );
    }, { id: uid, version: refreshVersion });
    let saved,
      latestNhl = true;
    await ctx.route("**/*", async (route) => {
      const u = new URL(route.request().url());
      if (u.hostname !== "127.0.0.1") return route.abort();
      if (
        !u.pathname.startsWith("/rest/v1/") &&
        !u.pathname.startsWith("/auth/v1/")
      )
        return route.continue();
      if (route.request().method() === "OPTIONS")
        return route.fulfill({ status: 204 });
      let value = [];
      if (u.pathname.endsWith("/membership_status"))
        value = { allowed: true, admin: false };
      else if (u.pathname.endsWith("/age_verification_status"))
        value = { required: true, verified: true };
      else if (u.pathname.endsWith("/community_profiles"))
        value = [
          {
            user_id: uid,
            username: "FixtureMember",
            avatar: "https://fixture.example/avatar.png",
            visible: true,
          },
        ];
      else if (u.pathname.endsWith("/sports_home"))
        value = sogSmoke
          ? await asMember(db, async () => (await db.query("select public.sports_home('nhl',7) r")).rows[0].r)
          : hockey(latestNhl);
      else if (u.pathname.endsWith("/games")) value = [game];
      else if (u.pathname.endsWith("/source_observations")) value = [nfl];
      else if (u.pathname.endsWith("/create_member_prop_lay")) {
        saved = route.request().postDataJSON();
        try {
          const write = () =>
            db.query("select public.create_member_prop_lay($1,$2::jsonb) id", [
              saved.p_title,
              JSON.stringify(saved.p_legs),
            ]);
          value = (sogSmoke ? await asMember(db, write) : await write()).rows[0].id;
        } catch (error) {
          return route.fulfill({
            status: 400,
            json: { message: error.message },
          });
        }
      } else if (u.pathname.endsWith("/member_prop_lays")) {
        value = (
          await db.query(
            "select id,title,legs,first_tipoff,created_at from public.member_prop_lays order by created_at desc limit 200",
          )
        ).rows;
      }
      return route.fulfill({ json: value });
    });
    const p = await ctx.newPage();
    await p.goto(base + "/parlays?sport=nfl", {
      waitUntil: "domcontentloaded",
      timeout: 90000,
    });
    await p.getByRole("button", { name: /Fixture Quarterback over/ }).click();
    const group = p.getByRole("group", { name: "Choose a sport" });
    await group.getByRole("button", { name: "NHL", exact: true }).click();
    if (sogSmoke)
      await p
        .getByRole("region", { name: "NHL player lines" })
        .locator("select")
        .selectOption("SOG");
    await p.getByRole("button", { name: /Fixture Skater under/ }).click();
    await p.getByRole("button", { name: /2 legs on your slip/ }).click();
    const slip = p.getByRole("dialog", { name: "Your slip" });
    await slip.getByRole("button", { name: /Save lay/i }).click();
    await slip.getByText("Saved to Saved prop lays.").waitFor();
    assert.deepEqual(
      saved.p_legs.map(({ sport, market, side }) => [sport, market, side]),
      [
        ["nfl", "player_pass_yds", "over"],
        ["nhl", hockeyMarket, "under"],
      ],
    );
    assert.ok(saved.p_legs.every((l) => !("price" in l)));
    await slip.getByRole("button", { name: /Open in Gambly/ }).click();
    const exportDialog = p.getByRole("dialog", {
      name: "Copy here. Paste in Gambly.",
    });
    await exportDialog
      .getByRole("checkbox", { name: /confirm I am 21/ })
      .waitFor();
    assert.equal(
      await exportDialog.getByRole("link", { name: /Open Gambly/ }).count(),
      0,
    );
    await ctx.grantPermissions(["clipboard-read", "clipboard-write"], {
      origin: base,
    });
    await exportDialog
      .getByRole("checkbox", { name: /confirm I am 21/ })
      .check();
    await exportDialog
      .getByRole("button", { name: "Copy pick to clipboard" })
      .click();
    const onward = exportDialog.getByRole("link", { name: /Open Gambly/ });
    await onward.waitFor();
    assert.equal(await onward.getAttribute("href"), "https://gambly.com/");
    const clip = await p.evaluate(() => navigator.clipboard.readText());
    assert.equal(clip.split("\n").length, 2);
    assert.match(clip, /NFL: Fixture Quarterback over 210.5 passing yards/);
    assert.match(
      clip,
      sogSmoke
        ? /NHL: Fixture Skater under 2.5 shots on goal/
        : /NHL: Fixture Skater under 0.5 goals/,
    );
    assert.doesNotMatch(clip, /-110|-105|https?:/);
    await exportDialog
      .getByRole("button", { name: "Cancel", exact: true })
      .click();
    await slip.getByRole("button", { name: "Done", exact: true }).click();
    latestNhl = false;
    let refused = [];
    if (sogSmoke) {
      // FanDuel's next successful response withdraws the whole shots market. The earlier pair has
      // not expired, yet neither the board nor Save may bring it back.
      await nhlSnapshot(db, false);
      saved = undefined;
    }
    await p.goto(base + "/parlays?sport=nhl", {
      waitUntil: "domcontentloaded",
    });
    await p
      .getByText("No current NHL player lines are available.", { exact: false })
      .waitFor();
    await p.getByRole("button", { name: /2 legs on your slip/ }).waitFor();
    const stored = p.getByRole("region", { name: "Saved prop lays" });
    await stored.getByText("Fixture Quarterback", { exact: false }).waitFor();
    await stored.getByText("Fixture Skater", { exact: false }).waitFor();
    if (sogSmoke) {
      // The slip still holds the withdrawn leg; saving it again is refused by the real writer.
      await p.getByRole("button", { name: /2 legs on your slip/ }).click();
      const again = p.getByRole("dialog", { name: "Your slip" });
      p.on("response", async (r) => {
        if (r.url().endsWith("/create_member_prop_lay") && r.status() === 400)
          refused.push((await r.json()).message);
      });
      await again.getByRole("button", { name: /Save lay/i }).click();
      await p.waitForTimeout(1500);
      assert.ok(saved, "Save was attempted");
      assert.match(refused.join(" "), /Both current shots-on-goal prices/);
      await again.getByRole("button", { name: "Done", exact: true }).click();
      // Shots return with the next priced pull, then lapse at their own expiry (20 seconds here).
      const lapse = Date.now() + 20000;
      await nhlSnapshot(db, true, { Over: -115, Under: -105 }, new Date(lapse).toISOString());
      await p.reload({ waitUntil: "domcontentloaded" });
      await p.getByRole("region", { name: "NHL player lines" }).locator("select").selectOption("SOG");
      await p.getByRole("button", { name: /Fixture Skater under/ }).waitFor();
      await p.waitForTimeout(Math.max(0, lapse - Date.now()) + 1000);
      await p.reload({ waitUntil: "domcontentloaded" });
      await p.getByText("No current NHL player lines are available.", { exact: false }).waitFor();
      // Reopen: the saved lay is still in My saved lays with its recorded price.
      await p.getByRole("region", { name: "Saved prop lays" }).getByText("Fixture Skater", { exact: false }).waitFor();
    }
    const persisted = (
      await db.query("select legs from public.member_prop_lays")
    ).rows;
    assert.equal(persisted.length, 1);
    assert.deepEqual(
      persisted[0].legs.map(({ sport, price }) => [sport, price]),
      [
        ["nfl", -110],
        ["nhl", -110],
      ],
    );
    assert.ok(
      await p.evaluate(
        () => ((r) => { r.forEach((e) => (e.style.overflowX = "visible")); const w = document.documentElement.scrollWidth; r.forEach((e) => (e.style.overflowX = "")); return w; })([document.documentElement, document.body]) <= window.innerWidth,
      ),
    );
    await ctx.close();
    await db.close();
    console.log(
      sogSmoke
        ? `${width}px: shots on goal saved by the #396 writer, withdrawn market hidden and refused, repriced, expired, reopened from Saved prop lays`
        : `${width}px: mixed slip saved by candidate SQL, reloaded from Saved prop lays, 21+ Gambly manual copy and empty NHL passed`,
    );
  }
} finally {
  await browser.close();
}
