import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

test("weather Zone operator previews by default, validates source, preserves guards and posts once", async () => {
  const db = new PGlite();
  const original = readFileSync(
    "scripts/operations/nfl-weather-zone.sql",
    "utf8",
  );
  // Only the clock is injected for deterministic, entirely synthetic SQL execution.
  const clock = "2026-12-24T22:00:00Z";
  const sql = original.replace(
    "at_time timestamptz := now();",
    `at_time timestamptz := '${clock}';`,
  );
  assert.notEqual(sql, original);
  const author = "11111111-1111-4111-8111-111111111111";
  const game = "22222222-2222-4222-8222-222222222222";
  try {
    await db.exec(`create role authenticated; create schema private;
      create table private.zone_automation(name text,user_id uuid);
      insert into private.zone_automation values('nba_threes','${author}'),('vq_dealer','${author}');
      create table community_profiles(user_id uuid, username text,visible bool,avatar text);
      insert into community_profiles values('${author}','TheDealer',true,'fixture');
      create function private.is_dealer_publisher(uuid) returns boolean language sql as $$ select $1='${author}'::uuid $$;
      create function private.age_eligible(uuid) returns boolean language sql as $$ select true $$;
      create table games(id uuid,slug text,away_team text,home_team text,kickoff timestamptz,roof text,venue text,sport text,kickoff_tbd bool);
      create table source_observations(id uuid default gen_random_uuid(),game_id uuid,kind text,provider text,source text,payload jsonb,recorded_at timestamptz,observed_at timestamptz);
      create table community_posts(id uuid primary key,user_id uuid,sport text,kind text,title text,body text,legs jsonb,stake numeric,card text,created_at timestamptz default '${clock}');
      create function private.fixture_card() returns trigger language plpgsql as $$begin
       if current_setting('vq.automated_post',true)='on' and current_setting('request.jwt.claim.sub',true)=new.user_id::text then new.card:='vq-publication:v1';end if;return new;
      end$$;
      create trigger fixture_card before insert on community_posts for each row execute function private.fixture_card();
      insert into games values('${game}','fixture-away-home','Fixture Away','Fixture Home','2026-12-24T23:00:00Z','Outdoor','Lincoln Financial Field','NFL',false);
      insert into source_observations(game_id,kind,provider,source,payload,recorded_at,observed_at)
      select id,'weather','NWS NFL kickoff forecast','https://api.weather.gov/gridpoints/PHI/50,76/forecast/hourly',
      jsonb_build_object('type','NFL_KICKOFF_FORECAST_V1','game_id',id,'venue',venue,'kickoff',kickoff,'forecast_issued_at','2026-12-24T21:45:00Z',
      'forecast',jsonb_build_object('startTime',kickoff-interval '10 minutes','endTime',kickoff+interval '50 minutes','temperature',40,'temperatureUnit','F','windSpeed','15 to 25 mph','shortForecast','Rain','probabilityOfPrecipitation',jsonb_build_object('value',80))),'${clock}','2026-12-24T21:45:00Z' from games;`);
    const count = async () =>
      Number(
        (
          await db.query<{ n: number }>(
            "select count(*) as n from community_posts",
          )
        ).rows[0].n,
      );
    const publish = () =>
      db.exec(
        "begin; set local vq.nfl_weather_publish='on';" + sql + "commit;",
      );
    await db.exec(sql);
    assert.equal(await count(), 0);
    await db.exec("set role authenticated");
    await assert.rejects(
      db.exec(sql),
      /Server-origin postgres session required/,
    );
    await db.exec("reset role");
    await db.exec(
      "update source_observations set payload=jsonb_set(payload,'{venue}','\"wrong\"')",
    );
    await publish();
    assert.equal(await count(), 0);
    await db.exec(
      "update source_observations set payload=jsonb_set(payload,'{venue}','\"Lincoln Financial Field\"')",
    );
    await db.exec(
      "update source_observations set observed_at='2026-12-24T14:00:00Z',payload=jsonb_set(payload,'{forecast_issued_at}','\"2026-12-24T14:00:00Z\"')",
    );
    await publish();
    assert.equal(await count(), 0);
    await db.exec(
      "update source_observations set observed_at='2026-12-24T21:45:00Z',payload=jsonb_set(payload,'{forecast_issued_at}','\"2026-12-24T21:45:00Z\"')",
    );
    await db.exec("update community_profiles set visible=false");
    await assert.rejects(
      db.exec(sql),
      /Verified and eligible Dealer unavailable/,
    );
    await db.exec("update community_profiles set visible=true");
    // Existing guard must attach the native marker, or the transaction aborts.
    await db.exec("alter table community_posts disable trigger fixture_card");
    await assert.rejects(
      publish(),
      /Native card or publication attribution verification failed/,
    );
    await db.exec(
      "rollback; alter table community_posts enable trigger fixture_card",
    );
    assert.equal(await count(), 0);
    await publish();
    assert.equal(await count(), 1);
    const p = (
      await db.query<{
        card: string;
        legs: unknown[];
        stake: null;
        body: string;
        user_id: string;
      }>("select * from community_posts")
    ).rows[0];
    assert.equal(p.card, "vq-publication:v1");
    assert.deepEqual(p.legs, []);
    assert.equal(p.stake, null);
    assert.equal(p.user_id, author);
    assert.match(p.body, /80%/);
    assert.match(p.body, /stadium-grid forecast/);
    assert.match(p.body, /vegasquant.app\/matchups\/fixture-away-home/);
    // Immediate call waits; subsequent call skips the already published stable ID.
    await publish();
    await db.exec(
      `update community_posts set created_at='${clock}'::timestamptz-interval '1 minute'`,
    );
    await publish();
    assert.equal(await count(), 1);
  } finally {
    await db.close();
  }
});
