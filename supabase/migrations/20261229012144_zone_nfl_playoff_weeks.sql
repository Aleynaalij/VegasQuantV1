-- NFL This or That in the playoffs (Codex on #602): ESPN, our schedule source, restarts week numbers
-- for the postseason (1 Wild Card, 2 Divisional, 3 Conference, 4 Pro Bowl, 5 Super Bowl), while
-- nflverse numbers the season straight through (19, 20, 21, 22). Leader history and the settle game
-- key now use the nflverse week. The Pro Bowl has no stats and maps to 0, so it never gets a poll.
-- A game is postseason when the same season has a week-18 game that kicked off before it; without
-- week 18 on record the week is used as-is, which finds no playoff history and falls back to NBA.

create function private.zone_nfl_week(p_game uuid) returns integer
language sql stable security definer set search_path='' as $$
 select case
  when g.week between 1 and 5 and exists (
   select 1 from public.games r where r.season = g.season and r.week = 18 and coalesce(r.sport, 'nfl') = 'nfl'
    and r.kickoff < g.kickoff)
  then case g.week when 5 then 22 when 4 then 0 else 18 + g.week end
  else g.week end
 from public.games g where g.id = p_game
$$;
revoke all on function private.zone_nfl_week(uuid) from public, anon, authenticated;

create or replace function private.zone_nfl_poll_ensure(p_day date) returns void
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

create or replace function private.zone_nfl_poll_settle(p_poll uuid) returns void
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
 k := g.season || '_' || lpad(private.zone_nfl_week(g.id)::text, 2, '0') || '_' || private.zone_nfl_abbr(g.away_abbreviation)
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
