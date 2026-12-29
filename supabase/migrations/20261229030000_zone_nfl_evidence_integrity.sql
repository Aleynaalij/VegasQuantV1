-- NFL This or That evidence integrity (Elo on #602). Grading and voting now rest on exact evidence:
--  * Schedule: a poll is drawn, and voting is open, only while ESPN's current schedule record for the
--    exact game (bound to its ESPN game URL) says STATUS_SCHEDULED with a valid, non-flex kickoff that
--    equals ours, and our kickoff is not TBD. "Current" means the record named by the desk collector's
--    latest successful run in the last three hours that saw the game (source-sync lists each game's
--    record fingerprint in its run details). Anything else, a stale feed, or no record closes voting.
--  * Final: a poll settles only on ESPN's verified final for the exact game, the same rule the NFL
--    desk uses (score records bound to the ESPN game URL, recorded after kickoff, both team names
--    matching, STATUS_FINAL*, state post, completed). Conflicting finals or none wait, then void five
--    days after kickoff. A cancelled, postponed, suspended or abandoned game voids.
--  * Stats: unknown stays unknown. Blank, NA or malformed values are NULL, never 0; a NULL stat
--    never grades (wait two days, then void). A real 0 grades as 0. No line for a player (did not
--    play, or not loaded) waits two days, then voids by name.
--  * Rows are checked against the exact game: game key, season, week, season type, and each
--    option's team and opponent side.
--  * Provenance: every nflverse fetch leaves a receipt (source and final URL, HTTP status, bytes,
--    SHA-256, fetch start checked against the database clock), each row points at its receipt, and a
--    fetch counts only after its batch is closed with an exact stored-row count. Grading uses only
--    rows from a completed fetch that STARTED after ESPN's final, so a slow fetch begun before the
--    final never grades. Rows loaded before this change (stats coerced to 0) carry no receipt and are
--    never used; the next daily import replaces them.
--  * The card labels NFL options as each team's season leader so far, not as today's starters
--    (nothing here knows who is active); a player with no line for the game voids the poll.
-- No new feed and no paid source: ESPN records are the ones the desk already stores. NBA polls and
-- the NBA branch of zone_poll_closes are unchanged (restated verbatim).

create table private.zone_nfl_stat_receipts(
 id bigint generated always as identity primary key,
 season integer not null check (season between 2000 and 2100),
 source_url text not null check (source_url ~ '^https://github\.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_week_\d{4}\.csv$'),
 final_url text not null check (final_url ~ '^https://' and length(final_url) <= 2000),
 http_status integer not null check (http_status between 100 and 599),
 bytes bigint not null check (bytes >= 0),
 sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
 -- When the fetch started (the file is at least this new), checked against the database clock.
 requested_at timestamptz not null,
 fetched_at timestamptz not null default now(),
 -- Set once by zone_nfl_stats_complete after the stored rows are counted against the batch.
 row_count integer check (row_count > 0),
 completed_at timestamptz,
 check (http_status <> 200 or sha256 is not null),
 check (requested_at <= fetched_at),
 check ((row_count is null) = (completed_at is null))
);
alter table private.zone_nfl_stat_receipts enable row level security;
revoke all on private.zone_nfl_stat_receipts from public, anon, authenticated, service_role;

create function private.zone_nfl_stats_receipt(p_receipt jsonb) returns bigint
language plpgsql security definer set search_path='' as $$
declare v bigint; req timestamptz;
begin
 -- The fetch start must be a real, recent time: not in the future (a minute of clock skew allowed,
 -- then clamped to now) and not more than five minutes ago.
 req := case when p_receipt->>'requested_at' ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$'
  then (p_receipt->>'requested_at')::timestamptz end;
 if req is null or req > now() + interval '1 minute' or req < now() - interval '5 minutes' then
  raise exception 'Invalid fetch time';
 end if;
 insert into private.zone_nfl_stat_receipts(season, source_url, final_url, http_status, bytes, sha256, requested_at)
 values ((p_receipt->>'season')::int, p_receipt->>'source_url', coalesce(p_receipt->>'final_url', p_receipt->>'source_url'),
  (p_receipt->>'http_status')::int, (p_receipt->>'bytes')::bigint, p_receipt->>'sha256', least(req, now()))
 returning id into v;
 return v;
end $$;
revoke all on function private.zone_nfl_stats_receipt(jsonb) from public, anon, authenticated;
grant execute on function private.zone_nfl_stats_receipt(jsonb) to service_role;
create function public.zone_nfl_stats_receipt(p_receipt jsonb) returns bigint
language sql security invoker set search_path='' as $$ select private.zone_nfl_stats_receipt(p_receipt) $$;
revoke all on function public.zone_nfl_stats_receipt(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.zone_nfl_stats_receipt(jsonb) to service_role;

alter table private.zone_nfl_player_weeks
 alter column passing_yards drop not null, alter column passing_yards drop default,
 alter column rushing_yards drop not null, alter column rushing_yards drop default,
 alter column receiving_yards drop not null, alter column receiving_yards drop default,
 alter column receptions drop not null, alter column receptions drop default,
 add column receipt_id bigint references private.zone_nfl_stat_receipts(id);
alter table private.zone_nfl_player_weeks add constraint zone_nfl_player_weeks_exact_game check (receipt_id is null or (
 split_part(game_key, '_', 1)::int = season and split_part(game_key, '_', 2)::int = week
 and team in (split_part(game_key, '_', 3), split_part(game_key, '_', 4))
 and opponent in (split_part(game_key, '_', 3), split_part(game_key, '_', 4)) and team <> opponent
 and (season_type = 'POST') = (week > 18)));

-- A stat value: a JSON whole number (yards can be negative), else NULL (unknown).
create function private.zone_nfl_stat_value(p jsonb) returns integer language sql immutable set search_path='' as
 $$ select case when jsonb_typeof(p) = 'number' and p::text ~ '^-?\d{1,4}(\.0+)?$' then trunc(p::text::numeric)::int end $$;
revoke all on function private.zone_nfl_stat_value(jsonb) from public, anon, authenticated;

drop function public.zone_nfl_stats_import(jsonb);
drop function private.zone_nfl_stats_import(jsonb);
create function private.zone_nfl_stats_import(p_rows jsonb, p_receipt bigint) returns integer
language plpgsql security definer set search_path='' as $$
declare n integer; rs integer;
begin
 if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 2000 then raise exception 'Bad batch'; end if;
 select season into rs from private.zone_nfl_stat_receipts r
  where r.id = p_receipt and r.http_status = 200 and r.sha256 is not null and r.fetched_at > now() - interval '1 hour'
   and r.completed_at is null;
 if rs is null then raise exception 'Unknown receipt'; end if;
 insert into private.zone_nfl_player_weeks(season, season_type, week, player_id, name, position, team, opponent,
  game_key, passing_yards, rushing_yards, receiving_yards, receptions, receipt_id)
 select v.season, v.season_type, v.week, v.player_id, v.name, v.position, v.team, v.opponent, v.game_key,
  private.zone_nfl_stat_value(v.r->'passing_yards'), private.zone_nfl_stat_value(v.r->'rushing_yards'),
  private.zone_nfl_stat_value(v.r->'receiving_yards'), private.zone_nfl_stat_value(v.r->'receptions'), p_receipt
 from (
  select r, (r->>'season')::int season, r->>'season_type' season_type, (r->>'week')::int week, r->>'player_id' player_id,
   r->>'name' name, coalesce(r->>'position', '') position, r->>'team' team, r->>'opponent' opponent, r->>'game_key' game_key
  from jsonb_array_elements(p_rows) r
  where r->>'season' ~ '^\d{4}$' and r->>'week' ~ '^\d{1,2}$' and r->>'season_type' in ('REG', 'POST')
   and length(r->>'player_id') between 1 and 40 and length(r->>'name') between 1 and 80
   and r->>'team' ~ '^[A-Z]{2,3}$' and r->>'opponent' ~ '^[A-Z]{2,3}$'
   and r->>'game_key' ~ '^\d{4}_\d{2}_[A-Z]{2,3}_[A-Z]{2,3}$'
 ) v
 -- Bound to the exact game: the key names this row's season, week and both of its teams.
 where v.season = rs and v.week between 1 and 23 and (v.season_type = 'POST') = (v.week > 18)
  and split_part(v.game_key, '_', 1)::int = v.season and split_part(v.game_key, '_', 2)::int = v.week
  and v.team in (split_part(v.game_key, '_', 3), split_part(v.game_key, '_', 4))
  and v.opponent in (split_part(v.game_key, '_', 3), split_part(v.game_key, '_', 4)) and v.team <> v.opponent
 on conflict (season, season_type, week, player_id) do update set
  name = excluded.name, position = excluded.position, team = excluded.team, opponent = excluded.opponent,
  game_key = excluded.game_key, passing_yards = excluded.passing_yards, rushing_yards = excluded.rushing_yards,
  receiving_yards = excluded.receiving_yards, receptions = excluded.receptions, receipt_id = excluded.receipt_id,
  loaded_at = now();
 get diagnostics n = row_count;
 return n;
end $$;
revoke all on function private.zone_nfl_stats_import(jsonb, bigint) from public, anon, authenticated;
grant execute on function private.zone_nfl_stats_import(jsonb, bigint) to service_role;
create function public.zone_nfl_stats_import(p_rows jsonb, p_receipt bigint) returns integer
language sql security invoker set search_path='' as $$ select private.zone_nfl_stats_import(p_rows, p_receipt) $$;
revoke all on function public.zone_nfl_stats_import(jsonb, bigint) from public, anon, authenticated, service_role;
grant execute on function public.zone_nfl_stats_import(jsonb, bigint) to service_role;

-- Closes a fetch's batch: the rows stored under the receipt must number exactly what the importer
-- sent. Until then (and if it never happens) nothing from that fetch counts.
create function private.zone_nfl_stats_complete(p_receipt bigint, p_rows integer) returns boolean
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 perform 1 from private.zone_nfl_stat_receipts r where r.id = p_receipt and r.http_status = 200
  and r.sha256 is not null and r.completed_at is null and r.fetched_at > now() - interval '1 hour' for update;
 if not found then raise exception 'Unknown receipt'; end if;
 select count(*) into n from private.zone_nfl_player_weeks where receipt_id = p_receipt;
 if p_rows is null or p_rows < 1 or n <> p_rows then raise exception 'Row count mismatch'; end if;
 update private.zone_nfl_stat_receipts set row_count = n, completed_at = now() where id = p_receipt;
 return true;
end $$;
revoke all on function private.zone_nfl_stats_complete(bigint, integer) from public, anon, authenticated;
grant execute on function private.zone_nfl_stats_complete(bigint, integer) to service_role;
create function public.zone_nfl_stats_complete(p_receipt bigint, p_rows integer) returns boolean
language sql security invoker set search_path='' as $$ select private.zone_nfl_stats_complete(p_receipt, p_rows) $$;
revoke all on function public.zone_nfl_stats_complete(bigint, integer) from public, anon, authenticated, service_role;
grant execute on function public.zone_nfl_stats_complete(bigint, integer) to service_role;

-- A row's fetch counts only once its batch is complete; with p_after, only if the fetch started at or
-- after that time (a fetch that began before ESPN's final can hold pre-final stats).
create function private.zone_nfl_receipt_ok(p_receipt bigint, p_after timestamptz default '-infinity')
returns boolean language sql stable security definer set search_path='' as
 $$ select exists (select 1 from private.zone_nfl_stat_receipts r where r.id = p_receipt and r.completed_at is not null
   and r.requested_at >= p_after and r.requested_at <= now()) $$;
revoke all on function private.zone_nfl_receipt_ok(bigint, timestamptz) from public, anon, authenticated;

-- Leaders count only rows from completed fetches with a known value; "played the latest week" needs a known value too.
create or replace function private.zone_nfl_leader(p_team text, p_season integer, p_before_week integer, p_stat text)
returns table(player_id text, name text, avg numeric, games bigint)
language sql stable security definer set search_path='' as $$
 with rows as (
  select w.player_id, w.name, w.week,
   private.zone_nfl_stat(w.passing_yards, w.rushing_yards, w.receiving_yards, w.receptions, p_stat) v
  from private.zone_nfl_player_weeks w
  where w.season = p_season and w.team = p_team and w.week < p_before_week and private.zone_nfl_receipt_ok(w.receipt_id)),
 last as (select max(week) wk from rows),
 agg as (select r.player_id, max(r.name) name, count(r.v) games, avg(r.v)::numeric avg from rows r group by r.player_id)
 select a.player_id, a.name, round(a.avg, 1), a.games from agg a
 where a.games >= 3
  and exists (select 1 from rows r, last where r.player_id = a.player_id and r.week = last.wk and r.v is not null)
 order by a.avg desc, a.games desc, a.player_id
 limit 1
$$;
revoke all on function private.zone_nfl_leader(text, integer, integer, text) from public, anon, authenticated;

-- ESPN's schedule record for the exact game as of the desk's latest collector run (source-sync, every
-- few minutes): the run lists each game it saw with the fingerprint of the record it read, so this is
-- the current record even when it repeats an older one (records are stored once per fingerprint).
-- NULL when no successful run in the last three hours saw the game.
create function private.zone_nfl_espn_schedule_now(p_game uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 with g as (select * from public.games where id = p_game and provider_id ~ '^\d+$'),
 run as (select r.details->'schedule'->>g.provider_id fp from public.feed_runs r, g
  where r.provider = 'ESPN' and r.status = 'ok' and r.created_at > now() - interval '3 hours' and r.created_at <= now()
   and jsonb_typeof(r.details->'schedule') = 'object' and r.details->'schedule' ? g.provider_id
  order by r.created_at desc limit 1)
 select o.payload from public.source_observations o, g, run
 where o.fingerprint = run.fp and o.game_id = g.id and o.kind = 'schedule' and o.provider = 'ESPN'
  and o.source = 'https://www.espn.com/nfl/game/_/gameId/' || g.provider_id
$$;
revoke all on function private.zone_nfl_espn_schedule_now(uuid) from public, anon, authenticated;

-- ESPN's current schedule status for the exact game (NULL when not current).
create function private.zone_nfl_espn_status(p_game uuid) returns text
language sql stable security definer set search_path='' as
 $$ select private.zone_nfl_espn_schedule_now(p_game)->'status'->'type'->>'name' $$;
revoke all on function private.zone_nfl_espn_status(uuid) from public, anon, authenticated;

-- True only when ESPN's current schedule record for the exact game is scheduled at our kickoff, not
-- flex-TBD, with a valid time, and our kickoff is not TBD.
create function private.zone_nfl_espn_scheduled(p_game uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce((select
   l->'status'->'type'->>'name' = 'STATUS_SCHEDULED'
   and l->>'time_valid' = 'true'
   and l->'status'->>'isTBDFlex' = 'false'
   and case when l->>'kickoff' ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?Z$'
    then (l->>'kickoff')::timestamptz = g.kickoff else false end
  from public.games g, private.zone_nfl_espn_schedule_now(p_game) l
  where g.id = p_game and g.kickoff_tbd is false), false)
$$;
revoke all on function private.zone_nfl_espn_scheduled(uuid) from public, anon, authenticated;

-- ESPN's final for the exact game, as the NFL desk reads it: 'final' (one agreed final score, with the
-- time it was first recorded), 'retracted', 'conflict', or 'absent'.
create function private.zone_nfl_espn_final(p_game uuid, out state text, out final_at timestamptz)
language sql stable security definer set search_path='' as $$
 with g as (select * from public.games where id = p_game and provider_id ~ '^\d+$' and kickoff_tbd is false),
 obs as (select o.recorded_at, o.payload p from public.source_observations o, g
  where o.game_id = g.id and o.kind = 'score' and o.provider = 'ESPN'
   and o.source = 'https://www.espn.com/nfl/game/_/gameId/' || g.provider_id
   and o.recorded_at >= g.kickoff
   and o.payload->'away'->>'team' = g.away_team and o.payload->'home'->>'team' = g.home_team
   and (o.observed_at is null or (o.observed_at >= g.kickoff and o.observed_at <= o.recorded_at))),
 r as (select recorded_at, case
   when p->'status'->'type'->>'name' in ('STATUS_FINAL', 'STATUS_FINAL_OVERTIME', 'STATUS_FINAL_2OT')
    and p->'status'->'type'->>'state' = 'post' and p->'status'->'type'->>'completed' = 'true'
    and p->'away'->>'score' ~ '^\d{1,3}$' and p->'home'->>'score' ~ '^\d{1,3}$'
    then (p->'away'->>'score')::int || ':' || (p->'home'->>'score')::int
   when p->'status'->'type'->>'name' in ('STATUS_CANCELED', 'STATUS_CANCELLED', 'STATUS_POSTPONED', 'STATUS_SUSPENDED', 'STATUS_ABANDONED')
    then 'retracted' end k
  from obs)
 select case when count(k) = 0 then 'absent' when count(distinct k) > 1 then 'conflict'
   when max(k) = 'retracted' then 'retracted' else 'final' end,
  min(recorded_at) filter (where k is not null and k <> 'retracted')
 from r
$$;
revoke all on function private.zone_nfl_espn_final(uuid) from public, anon, authenticated;

create or replace function private.zone_nfl_poll_ensure(p_day date) returns void
language plpgsql security definer set search_path='' as $$
declare g record; s text; a record; b record; floor numeric; evening boolean;
begin
 if exists (select 1 from public.zone_polls where day = p_day) then return; end if;
 for g in
  select * from public.games x
  where coalesce(x.sport, 'nfl') = 'nfl' and (x.kickoff at time zone 'America/New_York')::date = p_day
   and x.kickoff_tbd is false and x.kickoff > now() + interval '30 minutes'
   and x.season is not null and x.week is not null and private.zone_nfl_espn_scheduled(x.id)
  order by random()
 loop
  evening := extract(hour from (g.kickoff at time zone 'America/New_York')) >= 17;
  for s in select unnest(array['passing_yards','rushing_yards','receiving_yards','receptions']) order by random() loop
   floor := case s when 'passing_yards' then 150 when 'receptions' then 3 else 40 end;
   select * into a from private.zone_nfl_leader(private.zone_nfl_abbr(g.away_abbreviation), g.season, private.zone_nfl_week(g.id), s);
   select * into b from private.zone_nfl_leader(private.zone_nfl_abbr(g.home_abbreviation), g.season, private.zone_nfl_week(g.id), s);
   if a.player_id is null or b.player_id is null or a.avg < floor or b.avg < floor then continue; end if;
   insert into public.zone_polls(day, sport, nfl_game_id, stat, prompt, options, closes_at)
   values (p_day, 'nfl', g.id, s,
    case s when 'passing_yards' then 'Who throws for more yards '
     when 'rushing_yards' then 'Who runs for more yards '
     when 'receiving_yards' then 'Who has more receiving yards '
     else 'Who catches more passes ' end || case when evening then 'tonight?' else 'today?' end,
    jsonb_build_array(
     jsonb_build_object('id','a','name',a.name,'detail',g.away_abbreviation,'athleteId',a.player_id,'avg',a.avg),
     jsonb_build_object('id','b','name',b.name,'detail',g.home_abbreviation,'athleteId',b.player_id,'avg',b.avg)),
    g.kickoff)
   on conflict (day) do nothing;
   return;
  end loop;
 end loop;
end $$;
revoke all on function private.zone_nfl_poll_ensure(date) from public, anon, authenticated;

create or replace function private.zone_poll_closes(p_poll uuid) returns timestamptz
language sql stable security definer set search_path='' as $$
 select case
  when p.voting_closed_at is not null then least(p.voting_closed_at, p.closes_at)
  when p.sport = 'nfl' then case when f.id is null or f.kickoff_tbd is distinct from false
   or not private.zone_nfl_espn_scheduled(f.id)
   then least(p.closes_at, now()) else least(p.closes_at, f.kickoff) end
  when g.id is null or g.status is distinct from 'STATUS_SCHEDULED' or g.tipoff_tbd is distinct from false
   then least(p.closes_at, now())
  else least(p.closes_at, g.tipoff) end
 from public.zone_polls p
 left join public.nba_games g on g.id = p.game_id
 left join public.games f on f.id = p.nfl_game_id
 where p.id = p_poll
$$;
revoke all on function private.zone_poll_closes(uuid) from public, anon, authenticated;

create or replace function private.zone_nfl_poll_settle(p_poll uuid) returns void
language plpgsql security definer set search_path='' as $$
declare p record; g record; f record; st text; wk integer; k text; away text; home text;
 ra record; rb record; va integer; vb integer; label text; who text;
begin
 select * into p from public.zone_polls where id = p_poll for update;
 if p.id is null or p.status <> 'open' or p.sport <> 'nfl' then return; end if;
 select * into g from public.games where id = p.nfl_game_id;
 st := private.zone_nfl_espn_status(g.id);
 select * into f from private.zone_nfl_espn_final(g.id);
 if g.id is null or f.state = 'retracted'
  or st in ('STATUS_CANCELED', 'STATUS_CANCELLED', 'STATUS_POSTPONED', 'STATUS_SUSPENDED', 'STATUS_ABANDONED') then
  update public.zone_polls set status = 'canceled', voting_closed_at = coalesce(voting_closed_at, now()),
   result_note = 'The game did not happen, so the poll is void.' where id = p.id;
  return;
 end if;
 if now() < private.zone_poll_closes(p.id) then return; end if;
 -- No verified final (none yet, or ESPN's finals disagree): wait, then void five days after kickoff.
 if f.state is distinct from 'final' then
  if now() > g.kickoff + interval '5 days' then
   update public.zone_polls set status = 'canceled', result_note = case when f.state = 'conflict'
    then 'The final score is in dispute, so the poll is void.' else 'No confirmed final, so the poll is void.' end
    where id = p.id;
  end if;
  return;
 end if;
 wk := private.zone_nfl_week(g.id);
 away := private.zone_nfl_abbr(g.away_abbreviation);
 home := private.zone_nfl_abbr(g.home_abbreviation);
 k := g.season || '_' || lpad(wk::text, 2, '0') || '_' || away || '_' || home;
 -- Stats for this exact game from a completed fetch that started after ESPN's final.
 if not exists (select 1 from private.zone_nfl_player_weeks w where w.game_key = k and w.season = g.season
   and w.week = wk and private.zone_nfl_receipt_ok(w.receipt_id, f.final_at)) then
  if now() > g.kickoff + interval '5 days' then
   update public.zone_polls set status = 'canceled', result_note = 'No final stats, so the poll is void.'
    where id = p.id;
  end if;
  return;
 end if;
 select * into ra from private.zone_nfl_player_weeks w where w.game_key = k and w.season = g.season and w.week = wk
  and w.season_type = case when wk > 18 then 'POST' else 'REG' end and w.team = away and w.opponent = home
  and private.zone_nfl_receipt_ok(w.receipt_id, f.final_at) and w.player_id = p.options->0->>'athleteId';
 select * into rb from private.zone_nfl_player_weeks w where w.game_key = k and w.season = g.season and w.week = wk
  and w.season_type = case when wk > 18 then 'POST' else 'REG' end and w.team = home and w.opponent = away
  and private.zone_nfl_receipt_ok(w.receipt_id, f.final_at) and w.player_id = p.options->1->>'athleteId';
 va := private.zone_nfl_stat(ra.passing_yards, ra.rushing_yards, ra.receiving_yards, ra.receptions, p.stat);
 vb := private.zone_nfl_stat(rb.passing_yards, rb.rushing_yards, rb.receiving_yards, rb.receptions, p.stat);
 -- No line (did not play, or a late load), or the stat unknown: wait two days, then void with the name.
 if ra.player_id is null or rb.player_id is null or va is null or vb is null then
  if now() > g.kickoff + interval '2 days' then
   who := case when ra.player_id is null or va is null then p.options->0->>'name' else p.options->1->>'name' end;
   update public.zone_polls set status = 'canceled', result_note = who ||
    case when (ra.player_id is null and who = p.options->0->>'name') or (rb.player_id is null and who = p.options->1->>'name')
     then ' has no stat line, so the poll is void.' else ' has no confirmed figure for this stat, so the poll is void.' end
    where id = p.id;
  end if;
  return;
 end if;
 label := case p.stat when 'passing_yards' then 'pass yds' when 'rushing_yards' then 'rush yds'
  when 'receiving_yards' then 'rec yds' else 'rec' end;
 update public.zone_polls set status = 'closed',
  result = case when va > vb then 'a' when vb > va then 'b' else 'tie' end,
  result_note = (p.options->0->>'name') || ' ' || va || ', ' || (p.options->1->>'name') || ' ' || vb || ' ' || label
   || ' (nflverse weekly stats)'
  where id = p.id;
end $$;
revoke all on function private.zone_nfl_poll_settle(uuid) from public, anon, authenticated;
