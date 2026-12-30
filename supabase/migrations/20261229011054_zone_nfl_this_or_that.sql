-- NFL This or That (Mike, Dec 29). On a day with an NFL game, The Zone's This or That is an NFL
-- poll: a random game at least 30 minutes from kickoff and a random stat (passing yards, rushing
-- yards, receiving yards, receptions); each side is that team's season leader in the stat (3+ games)
-- who played in the team's latest game on record. Other days stay NBA, unchanged.
--  * Stats: nflverse weekly player stats (stats_player_week_<season>.csv, CC-BY 4.0, the file the
--    NFL desk already reads), loaded daily by the zone-nfl-stats edge function into a private table.
--  * Voting closes at kickoff and stays closed (voting_closed_at, as for NBA).
--  * Settling: the poll settles once nflverse has the game. A player with no line in a game that
--    has stats waits two days after kickoff (late loads), then voids with the reason; no stats for
--    the game at all voids five days after kickoff.
--  * The NBA functions are renamed, not rewritten: zone_poll_ensure and zone_poll_settle become
--    thin dispatchers in front of zone_nba_poll_ensure / zone_nba_poll_settle.

create table private.zone_nfl_player_weeks(
 season integer not null,
 season_type text not null check (season_type in ('REG','POST')),
 week integer not null check (week between 1 and 23),
 player_id text not null check (length(player_id) between 1 and 40),
 name text not null check (length(name) between 1 and 80),
 position text not null default '',
 team text not null check (team ~ '^[A-Z]{2,3}$'),
 opponent text,
 game_key text not null check (game_key ~ '^\d{4}_\d{2}_[A-Z]{2,3}_[A-Z]{2,3}$'),
 passing_yards integer not null default 0,
 rushing_yards integer not null default 0,
 receiving_yards integer not null default 0,
 receptions integer not null default 0,
 loaded_at timestamptz not null default now(),
 primary key (season, season_type, week, player_id)
);
create index zone_nfl_player_weeks_team on private.zone_nfl_player_weeks(season, team, week);
create index zone_nfl_player_weeks_game on private.zone_nfl_player_weeks(game_key);
alter table private.zone_nfl_player_weeks enable row level security;
revoke all on private.zone_nfl_player_weeks from public, anon, authenticated, service_role;

-- Our schedule uses ESPN codes; nflverse differs for two teams.
create function private.zone_nfl_abbr(p text) returns text language sql immutable set search_path='' as
 $$ select case p when 'WSH' then 'WAS' when 'LAR' then 'LA' else p end $$;
revoke all on function private.zone_nfl_abbr(text) from public, anon, authenticated;

create function private.zone_nfl_stats_import(p_rows jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 2000 then raise exception 'Bad batch'; end if;
 insert into private.zone_nfl_player_weeks(season, season_type, week, player_id, name, position, team, opponent,
  game_key, passing_yards, rushing_yards, receiving_yards, receptions)
 select (r->>'season')::int, r->>'season_type', (r->>'week')::int, r->>'player_id', r->>'name', coalesce(r->>'position', ''),
  r->>'team', r->>'opponent', r->>'game_key', coalesce((r->>'passing_yards')::int, 0),
  coalesce((r->>'rushing_yards')::int, 0), coalesce((r->>'receiving_yards')::int, 0), coalesce((r->>'receptions')::int, 0)
 from jsonb_array_elements(p_rows) r
 on conflict (season, season_type, week, player_id) do update set
  name = excluded.name, position = excluded.position, team = excluded.team, opponent = excluded.opponent,
  game_key = excluded.game_key, passing_yards = excluded.passing_yards, rushing_yards = excluded.rushing_yards,
  receiving_yards = excluded.receiving_yards, receptions = excluded.receptions, loaded_at = now();
 get diagnostics n = row_count;
 return n;
end $$;
revoke all on function private.zone_nfl_stats_import(jsonb) from public, anon, authenticated;
grant execute on function private.zone_nfl_stats_import(jsonb) to service_role;
create function public.zone_nfl_stats_import(p_rows jsonb) returns integer
language sql security invoker set search_path='' as $$ select private.zone_nfl_stats_import(p_rows) $$;
revoke all on function public.zone_nfl_stats_import(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.zone_nfl_stats_import(jsonb) to service_role;

alter table public.zone_polls add column nfl_game_id uuid references public.games(id) on delete set null;
create index zone_polls_nfl_game on public.zone_polls(nfl_game_id);
alter table public.zone_polls drop constraint zone_polls_stat_check;
alter table public.zone_polls add constraint zone_polls_stat_check check (stat in
 ('points','rebounds','assists','threes','passing_yards','rushing_yards','receiving_yards','receptions'));
alter table public.zone_polls add constraint zone_polls_sport_game check
 ((sport = 'nba' and nfl_game_id is null) or (sport = 'nfl' and game_id is null));

create function private.zone_nfl_stat(p_pass integer, p_rush integer, p_rec integer, p_catches integer, p_stat text)
returns integer language sql immutable set search_path='' as $$
 select case p_stat when 'passing_yards' then p_pass when 'rushing_yards' then p_rush
  when 'receiving_yards' then p_rec else p_catches end
$$;
revoke all on function private.zone_nfl_stat(integer, integer, integer, integer, text) from public, anon, authenticated;

-- A team's season leader in a stat before a week: 3+ games, and on the team's latest game on record.
create function private.zone_nfl_leader(p_team text, p_season integer, p_before_week integer, p_stat text)
returns table(player_id text, name text, avg numeric, games bigint)
language sql stable security definer set search_path='' as $$
 with rows as (
  select * from private.zone_nfl_player_weeks w
  where w.season = p_season and w.team = p_team and w.week < p_before_week),
 last as (select max(week) wk from rows),
 agg as (
  select r.player_id, max(r.name) name, count(*) games,
   avg(private.zone_nfl_stat(r.passing_yards, r.rushing_yards, r.receiving_yards, r.receptions, p_stat))::numeric avg
  from rows r group by r.player_id)
 select a.player_id, a.name, round(a.avg, 1), a.games from agg a
 where a.games >= 3
  and exists (select 1 from rows r, last where r.player_id = a.player_id and r.week = last.wk)
 order by a.avg desc, a.games desc, a.player_id
 limit 1
$$;
revoke all on function private.zone_nfl_leader(text, integer, integer, text) from public, anon, authenticated;

create function private.zone_nfl_poll_ensure(p_day date) returns void
language plpgsql security definer set search_path='' as $$
declare g record; s text; a record; b record; floor numeric; evening boolean;
begin
 if exists (select 1 from public.zone_polls where day = p_day) then return; end if;
 for g in
  select * from public.games x
  where coalesce(x.sport, 'nfl') = 'nfl' and (x.kickoff at time zone 'America/New_York')::date = p_day
   and not coalesce(x.kickoff_tbd, false) and x.kickoff > now() + interval '30 minutes'
   and x.season is not null and x.week is not null
  order by random()
 loop
  evening := extract(hour from (g.kickoff at time zone 'America/New_York')) >= 17;
  for s in select unnest(array['passing_yards','rushing_yards','receiving_yards','receptions']) order by random() loop
   floor := case s when 'passing_yards' then 150 when 'receptions' then 3 else 40 end;
   select * into a from private.zone_nfl_leader(private.zone_nfl_abbr(g.away_abbreviation), g.season, g.week, s);
   select * into b from private.zone_nfl_leader(private.zone_nfl_abbr(g.home_abbreviation), g.season, g.week, s);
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

-- The NBA functions keep their bodies under new names; the old names dispatch.
alter function private.zone_poll_ensure(date) rename to zone_nba_poll_ensure;
alter function private.zone_poll_settle(uuid) rename to zone_nba_poll_settle;

create function private.zone_poll_ensure(p_day date) returns void
language plpgsql security definer set search_path='' as $$
begin
 if exists (select 1 from public.zone_polls where day = p_day) then return; end if;
 begin perform private.zone_nfl_poll_ensure(p_day); exception when others then null; end;
 if exists (select 1 from public.zone_polls where day = p_day) then return; end if;
 perform private.zone_nba_poll_ensure(p_day);
end $$;
revoke all on function private.zone_poll_ensure(date) from public, anon, authenticated;

create or replace function private.zone_poll_closes(p_poll uuid) returns timestamptz
language sql stable security definer set search_path='' as $$
 select case
  when p.voting_closed_at is not null then least(p.voting_closed_at, p.closes_at)
  when p.sport = 'nfl' then case when f.id is null then least(p.closes_at, now()) else least(p.closes_at, f.kickoff) end
  when g.id is null or g.status <> 'STATUS_SCHEDULED' then least(p.closes_at, now())
  else least(p.closes_at, g.tipoff) end
 from public.zone_polls p
 left join public.nba_games g on g.id = p.game_id
 left join public.games f on f.id = p.nfl_game_id
 where p.id = p_poll
$$;
revoke all on function private.zone_poll_closes(uuid) from public, anon, authenticated;

create function private.zone_nfl_poll_settle(p_poll uuid) returns void
language plpgsql security definer set search_path='' as $$
declare p record; g record; k text; ra record; rb record; va integer; vb integer; label text;
begin
 select * into p from public.zone_polls where id = p_poll for update;
 if p.id is null or p.status <> 'open' or p.sport <> 'nfl' then return; end if;
 select * into g from public.games where id = p.nfl_game_id;
 if g.id is null then
  update public.zone_polls set status = 'canceled', voting_closed_at = coalesce(voting_closed_at, now()),
   result_note = 'The game did not happen, so the poll is void.' where id = p.id;
  return;
 end if;
 if now() < private.zone_poll_closes(p.id) then return; end if;
 k := g.season || '_' || lpad(g.week::text, 2, '0') || '_' || private.zone_nfl_abbr(g.away_abbreviation)
  || '_' || private.zone_nfl_abbr(g.home_abbreviation);
 if not exists (select 1 from private.zone_nfl_player_weeks w where w.game_key = k) then
  if now() > g.kickoff + interval '5 days' then
   update public.zone_polls set status = 'canceled', result_note = 'No final stats, so the poll is void.'
    where id = p.id;
  end if;
  return;
 end if;
 select * into ra from private.zone_nfl_player_weeks w where w.game_key = k and w.player_id = p.options->0->>'athleteId';
 select * into rb from private.zone_nfl_player_weeks w where w.game_key = k and w.player_id = p.options->1->>'athleteId';
 if ra.player_id is null or rb.player_id is null then
  if now() > g.kickoff + interval '2 days' then
   update public.zone_polls set status = 'canceled',
    result_note = (case when ra.player_id is null then p.options->0->>'name' else p.options->1->>'name' end)
     || ' has no stat line, so the poll is void.'
    where id = p.id;
  end if;
  return;
 end if;
 va := private.zone_nfl_stat(ra.passing_yards, ra.rushing_yards, ra.receiving_yards, ra.receptions, p.stat);
 vb := private.zone_nfl_stat(rb.passing_yards, rb.rushing_yards, rb.receiving_yards, rb.receptions, p.stat);
 label := case p.stat when 'passing_yards' then 'pass yds' when 'rushing_yards' then 'rush yds'
  when 'receiving_yards' then 'rec yds' else 'rec' end;
 update public.zone_polls set status = 'closed',
  result = case when va > vb then 'a' when vb > va then 'b' else 'tie' end,
  result_note = (p.options->0->>'name') || ' ' || va || ', ' || (p.options->1->>'name') || ' ' || vb || ' ' || label
  where id = p.id;
end $$;
revoke all on function private.zone_nfl_poll_settle(uuid) from public, anon, authenticated;

create function private.zone_poll_settle(p_poll uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if (select sport from public.zone_polls where id = p_poll) = 'nfl' then
  perform private.zone_nfl_poll_settle(p_poll);
 else
  perform private.zone_nba_poll_settle(p_poll);
 end if;
end $$;
revoke all on function private.zone_poll_settle(uuid) from public, anon, authenticated;

-- Daily at 11:23 UTC (nflverse refreshes overnight).
select cron.schedule('zone-nfl-stats', '23 11 * * *', $cron$
 select net.http_post(url:='https://uowearboulykfcwnuirn.supabase.co/functions/v1/zone-nfl-stats',headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='vq_source_sync_token')),body:='{}'::jsonb,timeout_milliseconds:=55000);
$cron$);
