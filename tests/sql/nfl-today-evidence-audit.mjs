import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import assert from "node:assert/strict";

const db = new PGlite();
await db.exec(`
create table games(id text primary key,kickoff timestamptz,sport text,kickoff_tbd boolean,
 season integer,week integer,home_abbreviation text,away_abbreviation text);
create table candidate_releases(id text primary key,candidates jsonb);
create table published_legs(leg_key text,game_id text,release_id text,leg_index integer,
 kind text,market text,result text,expires_at timestamptz,research_withdrawn_at timestamptz);
create table leg_history(leg_key text,player_id text,games jsonb);
create table nfl_ngs_snapshots(id text,stat_type text,rows jsonb,source_sha256 text,retrieved_at timestamptz,recorded_at timestamptz);
create table source_observations(game_id text,kind text,observed_at timestamptz,recorded_at timestamptz,payload jsonb,source text);
insert into games values
 ('current-a',now()+interval '1 day','nfl',false,2026,16,'LV','TEN'),
 ('current-b',now()+interval '2 days','nfl',false,2026,16,'KC','SF'),
 ('old',now()-interval '7 days','nfl',false,2026,15,'LV','KC'),
 ('ambig-one',now()-interval '14 days','nfl',false,2026,14,'LV','KC'),
 ('ambig-two',now()-interval '14 days','nfl',false,2026,14,'LV','SF'),
 ('wrong-sport',now()+interval '1 day','nba',false,2026,16,'LV','TEN'),
 ('tbd',now()+interval '1 day','nfl',true,2026,16,'LV','TEN'),
 ('outside',now()+interval '8 days','nfl',false,2026,17,'LV','TEN');
insert into candidate_releases values ('r','[{"research_evidence":{"scouting":{"availability":null,"comparableSample":5}}},{"research_evidence":{"scouting":{"availability":null}}}]');
insert into published_legs values
 ('a','current-a','r',1,'RESEARCH','Full game · 5+ receptions',null,now()+interval '1 day',null),
 ('b','current-b','r',2,'RESEARCH','Full game · 5+ receptions',null,now()+interval '1 day',null),
 ('withdrawn','current-a','r',1,'RESEARCH','Full game · 5+ receptions',null,now()+interval '1 day',now()),
 ('expired','current-b','r',2,'RESEARCH','Full game · 5+ receptions',null,now()-interval '1 second',null);
insert into leg_history values
 ('a','fixture-1','[{"season":2026,"week":15,"opponent":"KC","value":3},{"season":2026,"week":14,"opponent":"LV","value":0},{"season":2026,"week":13,"opponent":"KC","value":5}]'),
 ('b','fixture-2','[{"season":2026,"week":15,"opponent":"LV","value":4}]');
insert into nfl_ngs_snapshots values ('s','receiving',
 '[{"player_gsis_id":"fixture-1","season":2026,"week":15,"season_type":"REG","team_abbr":"LV"},{"player_gsis_id":"fixture-1","season":2026,"week":14,"season_type":"REG","team_abbr":"KC"},{"player_gsis_id":"fixture-1","season":2026,"week":14,"season_type":"REG","team_abbr":"SF"},{"player_gsis_id":"fixture-2","season":2026,"week":15,"season_type":"REG","team_abbr":"TEN"}]',
 repeat('a',64),now()-interval '1 hour',now()-interval '30 minutes');
insert into source_observations values
 ('current-a','injury',now()-interval '1 hour',now()-interval '30 minutes','{"player":"Fixture A","status":"inactive","team":"LV"}','https://private.test/SYNTHETIC_SECRET'),
 ('current-b','injury',now()-interval '49 hours',now()-interval '48 hours','{"player_id":"fixture-2","coverageComplete":true}','https://private.test/old'),
 ('current-b','injury',now()-interval '1 hour',now()-interval '2 hours','{"player_id":"fixture-2","coverageComplete":true}','https://private.test/invalid'),
 ('current-b','injury',now()+interval '1 hour',now()+interval '2 hours','{"player_id":"fixture-2","coverageComplete":true}','https://private.test/future'),
 ('wrong-sport','injury',now()-interval '1 hour',now(),'{"player_id":"fixture-2","coverageComplete":true}','https://private.test/wrong'),
 ('outside','injury',now()-interval '1 hour',now(),'{"player_id":"fixture-2","coverageComplete":true}','https://private.test/outside');
`);
const query = fs.readFileSync(new URL("../../scripts/proposals/nfl-today-evidence-audit.sql", import.meta.url), "utf8");
const result = async () => (await db.query(query)).rows[0];
const a = await result();
for (const [k, v] of Object.entries({
  upcoming_games: 2, active_legs: 2, history_player_id: 2, legacy_availability: 0,
  subject_field_present: 0, comparable_field_present: 0, injury_rows: 1,
  games_with_injury_rows: 1, id_field_present_injury_rows: 0, coverage_field_present: 0,
  active_legs_without_exact_game_injury_rows: 1, historical_rows: 4,
  unique_schedule_candidates: 2, missing_schedule: 1, ambiguous_schedule: 1,
  history_game_id_field_present: 0, history_source_field_present: 0,
  ngs_unique_player_week_candidates: 2, ngs_unique_exact_team_opponent_schedule_candidates: 1,
  ngs_ambiguous_player_week_candidates: 1,
})) assert.equal(Number(a[k]), v, k);
assert.doesNotMatch(JSON.stringify(a), /SYNTHETIC_SECRET|https:|Fixture A/);

// Even presence of a coverage flag and a stable ID field is only a diagnostic count;
// a wrong athlete in the exact game must not be interpreted as active/cleared.
await db.exec(`insert into source_observations values
 ('current-b','injury',now()-interval '1 hour',now(),'{"player_id":"different-athlete","coverageComplete":true,"status":"active"}','https://private.test/secret')`);
const b = await result();
assert.equal(Number(b.active_legs_without_exact_game_injury_rows), 0);
assert.equal(Number(b.id_field_present_injury_rows), 1);
assert.equal(Number(b.coverage_field_present), 1);
assert.equal(Number(b.subject_field_present), 0);
assert(!("verified_availability" in b));
assert(!("favorable" in b));
// Two same-time snapshots are ambiguous; do not silently pick one.
await db.exec(`insert into nfl_ngs_snapshots select 'duplicate',stat_type,rows,repeat('b',64),retrieved_at,recorded_at from nfl_ngs_snapshots where id='s'`);
const tied = await result();
assert.equal(Number(tied.ngs_unique_player_week_candidates), 0);
assert.equal(Number(tied.ngs_unique_exact_team_opponent_schedule_candidates), 0);
await db.close();
console.log("PASS: bounded coverage counts, wrong game/sport/time, missing and ambiguous historical joins; no identity or availability inference.");
