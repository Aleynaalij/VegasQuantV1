-- Zone daily cards, uncertain schedule (Elo on #598, Dec 29): a game whose status is unknown (NULL)
-- or whose tipoff is TBD never has open voting, and a game that is not known to be final never
-- settles. NULL compared with <> is not true, so these checks use IS DISTINCT FROM. Poll creation
-- already requires STATUS_SCHEDULED and a fixed tipoff.

create or replace function private.zone_poll_closes(p_poll uuid) returns timestamptz
language sql stable security definer set search_path='' as $$
 select case
  when p.voting_closed_at is not null then least(p.voting_closed_at, p.closes_at)
  when g.id is null or g.status is distinct from 'STATUS_SCHEDULED' or g.tipoff_tbd is distinct from false
   then least(p.closes_at, now())
  else least(p.closes_at, g.tipoff) end
 from public.zone_polls p left join public.nba_games g on g.id = p.game_id
 where p.id = p_poll
$$;
revoke all on function private.zone_poll_closes(uuid) from public, anon, authenticated;

create or replace function private.zone_poll_settle(p_poll uuid) returns void
language plpgsql security definer set search_path='' as $$
declare p record; g record; ra record; rb record; va integer; vb integer; label text; who text;
begin
 select * into p from public.zone_polls where id = p_poll for update;
 if p.id is null or p.status <> 'open' then return; end if;
 select * into g from public.nba_games where id = p.game_id;
 if g.id is null or coalesce(g.status, '') ~ 'POSTPON|CANCEL|SUSPEND' then
  update public.zone_polls set status = 'canceled', voting_closed_at = coalesce(voting_closed_at, now()),
   result_note = 'The game did not happen, so the poll is void.' where id = p.id;
  return;
 end if;
 if now() < private.zone_poll_closes(p.id) then return; end if;
 if g.status is distinct from 'STATUS_FINAL' then
  if now() > greatest(p.closes_at, g.tipoff) + interval '3 days' then
   update public.zone_polls set status = 'canceled', result_note = 'No final box score, so the poll is void.'
    where id = p.id;
  end if;
  return;
 end if;
 select * into ra from public.nba_player_results where game_id = g.id and athlete_id = p.options->0->>'athleteId';
 select * into rb from public.nba_player_results where game_id = g.id and athlete_id = p.options->1->>'athleteId';
 -- Confirmed did-not-play voids now.
 if ra.played is false or rb.played is false then
  update public.zone_polls set status = 'canceled',
   result_note = (case when ra.played is false then ra.player else rb.player end) || ' did not play, so the poll is void.'
   where id = p.id;
  return;
 end if;
 va := case p.stat when 'points' then ra.points when 'rebounds' then ra.rebounds when 'assists' then ra.assists else ra.threes end;
 vb := case p.stat when 'points' then rb.points when 'rebounds' then rb.rebounds when 'assists' then rb.assists else rb.threes end;
 -- Unknown (no line, participation not confirmed, or the stat missing): wait a day, then void.
 if ra.athlete_id is null or rb.athlete_id is null or ra.played is null or rb.played is null or va is null or vb is null then
  if now() > g.tipoff + interval '1 day' then
   who := case when ra.athlete_id is null or ra.played is null or va is null then p.options->0->>'name' else p.options->1->>'name' end;
   update public.zone_polls set status = 'canceled',
    result_note = who || ' has no confirmed box score line, so the poll is void.' where id = p.id;
  end if;
  return;
 end if;
 label := case p.stat when 'points' then 'PTS' when 'rebounds' then 'REB' when 'assists' then 'AST' else '3PM' end;
 update public.zone_polls set status = 'closed',
  result = case when va > vb then 'a' when vb > va then 'b' else 'tie' end,
  result_note = (p.options->0->>'name') || ' ' || va || ', ' || (p.options->1->>'name') || ' ' || vb || ' ' || label
  where id = p.id;
end $$;
revoke all on function private.zone_poll_settle(uuid) from public, anon, authenticated;
