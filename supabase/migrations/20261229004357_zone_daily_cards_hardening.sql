-- Zone daily cards hardening (Elo review on #598, Dec 29):
--  * A question taken down after it was drawn disappears from The Zone at once and can no longer
--    be answered; answers already given are kept.
--  * The source credit (CC BY-SA) is sent with the question, before anyone answers.
--  * Votes check the game itself: still scheduled and before its current tipoff (a reschedule to an
--    earlier time closes voting earlier; a postponement closes it).
--  * Polls settle without a visitor: every open poll whose game has tipped is settled hourly and on
--    each Zone visit. Postponed or canceled games void at once; a game with no final box score three
--    days after tip, or a player with no box score line a day after the final, voids the poll.

create or replace function private.zone_trivia_state(p_day date, p_uid uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
  'id', d.day::text, 'sport', q.sport, 'prompt', q.prompt, 'choices', q.choices,
  'closesAt', d.closes_at,
  'credit', case when q.source_url is null then null
   else jsonb_build_object('label', q.source_label || ' · ' || q.license, 'href', q.source_url) end,
  'answered', case when a.user_id is null then null else jsonb_build_object(
   'choice', a.choice, 'correct', q.correct_index, 'explanation', coalesce(q.explanation, ''),
   'source', case when q.source_url is null then null
    else jsonb_build_object('label', q.source_label || ' · ' || q.license, 'href', q.source_url) end) end)
 from public.zone_trivia_days d
 join public.zone_trivia_questions q on q.id = d.question_id and q.status = 'approved'
 left join public.zone_trivia_answers a on a.day = d.day and a.user_id = p_uid
 where d.day = p_day
$$;
revoke all on function private.zone_trivia_state(date, uuid) from public, anon, authenticated;

create or replace function private.zone_trivia_answer(p_day date, p_choice integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid := auth.uid(); n integer; closes timestamptz;
begin
 if not private.community_reaction_actor_allowed() then raise exception 'Trivia unavailable'; end if;
 select jsonb_array_length(q.choices), d.closes_at into n, closes
  from public.zone_trivia_days d join public.zone_trivia_questions q on q.id = d.question_id
  where d.day = p_day and q.status = 'approved';
 if n is null or now() >= closes then raise exception 'Trivia closed'; end if;
 if p_choice is null or p_choice < 0 or p_choice >= n then raise exception 'Unknown answer'; end if;
 insert into public.zone_trivia_answers(day, user_id, choice) values (p_day, uid, p_choice)
  on conflict (day, user_id) do nothing;
 return private.zone_trivia_state(p_day, uid);
end $$;
revoke all on function private.zone_trivia_answer(date, integer) from public, anon, authenticated;
grant execute on function private.zone_trivia_answer(date, integer) to authenticated;

-- When voting ends: the earlier of the stored close and the game's current tipoff; a game that is no
-- longer scheduled (postponed, canceled, live, final) or gone has ended voting.
create function private.zone_poll_closes(p_poll uuid) returns timestamptz
language sql stable security definer set search_path='' as $$
 select case when g.id is null or g.status <> 'STATUS_SCHEDULED' then least(p.closes_at, now())
  else least(p.closes_at, g.tipoff) end
 from public.zone_polls p left join public.nba_games g on g.id = p.game_id
 where p.id = p_poll
$$;
revoke all on function private.zone_poll_closes(uuid) from public, anon, authenticated;

create or replace function private.zone_poll_settle(p_poll uuid) returns void
language plpgsql security definer set search_path='' as $$
declare p record; g record; ra record; rb record; va integer; vb integer; label text;
begin
 select * into p from public.zone_polls where id = p_poll for update;
 if p.id is null or p.status <> 'open' then return; end if;
 select * into g from public.nba_games where id = p.game_id;
 if g.id is null or g.status ~ 'POSTPON|CANCEL|SUSPEND' then
  update public.zone_polls set status = 'canceled', result_note = 'The game did not happen, so the poll is void.'
   where id = p.id;
  return;
 end if;
 if now() < private.zone_poll_closes(p.id) then return; end if;
 if g.status <> 'STATUS_FINAL' then
  if now() > greatest(p.closes_at, g.tipoff) + interval '3 days' then
   update public.zone_polls set status = 'canceled', result_note = 'No final box score, so the poll is void.'
    where id = p.id;
  end if;
  return;
 end if;
 select * into ra from public.nba_player_results where game_id = g.id and athlete_id = p.options->0->>'athleteId';
 select * into rb from public.nba_player_results where game_id = g.id and athlete_id = p.options->1->>'athleteId';
 if ra.athlete_id is null or rb.athlete_id is null then
  -- Box score not in yet; a day after tip with no line for a player, treat it as not played.
  if now() > g.tipoff + interval '1 day' then
   update public.zone_polls set status = 'canceled',
    result_note = (case when ra.athlete_id is null then p.options->0->>'name' else p.options->1->>'name' end)
     || ' has no box score line, so the poll is void.'
    where id = p.id;
  end if;
  return;
 end if;
 if not ra.played or not rb.played then
  update public.zone_polls set status = 'canceled',
   result_note = (case when not ra.played then ra.player else rb.player end) || ' did not play, so the poll is void.'
   where id = p.id;
  return;
 end if;
 va := case p.stat when 'points' then ra.points when 'rebounds' then ra.rebounds when 'assists' then ra.assists else ra.threes end;
 vb := case p.stat when 'points' then rb.points when 'rebounds' then rb.rebounds when 'assists' then rb.assists else rb.threes end;
 if va is null or vb is null then return; end if;
 label := case p.stat when 'points' then 'PTS' when 'rebounds' then 'REB' when 'assists' then 'AST' else '3PM' end;
 update public.zone_polls set status = 'closed',
  result = case when va > vb then 'a' when vb > va then 'b' else 'tie' end,
  result_note = (p.options->0->>'name') || ' ' || va || ', ' || (p.options->1->>'name') || ' ' || vb || ' ' || label
  where id = p.id;
end $$;
revoke all on function private.zone_poll_settle(uuid) from public, anon, authenticated;

-- Every open poll whose voting has ended, oldest first; one failure does not stop the rest.
create function private.zone_poll_settle_due() returns integer
language plpgsql security definer set search_path='' as $$
declare r record; n integer := 0;
begin
 -- Only polls whose voting has ended, so a visit never locks the poll members are voting on.
 for r in select id from public.zone_polls where status = 'open' and private.zone_poll_closes(id) <= now()
  order by day limit 50 loop
  begin perform private.zone_poll_settle(r.id); n := n + 1; exception when others then null; end;
 end loop;
 return n;
end $$;
revoke all on function private.zone_poll_settle_due() from public, anon, authenticated;

create or replace function private.zone_poll_state(p_poll uuid, p_uid uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
  'id', p.id, 'sport', p.sport, 'prompt', p.prompt,
  'options', jsonb_build_array(
   jsonb_build_object('id','a','name',p.options->0->>'name','detail',p.options->0->>'detail'),
   jsonb_build_object('id','b','name',p.options->1->>'name','detail',p.options->1->>'detail')),
  'closesAt', c.closes, 'status', p.status, 'mine', v.option,
  'counts', case when v.option is not null or p.status <> 'open' or now() >= c.closes then
   jsonb_build_object(
    'a', (select count(*) from public.zone_poll_votes x where x.poll_id = p.id and x.option = 'a'),
    'b', (select count(*) from public.zone_poll_votes x where x.poll_id = p.id and x.option = 'b')) end,
  'result', p.result_note)
 from public.zone_polls p
 cross join lateral (select private.zone_poll_closes(p.id) closes) c
 left join public.zone_poll_votes v on v.poll_id = p.id and v.user_id = p_uid
 where p.id = p_poll
$$;
revoke all on function private.zone_poll_state(uuid, uuid) from public, anon, authenticated;

create or replace function private.zone_poll_vote(p_poll uuid, p_option text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid := auth.uid(); p record;
begin
 if not private.community_reaction_actor_allowed() then raise exception 'Poll unavailable'; end if;
 -- Lock the poll row so a vote cannot land while it is being settled.
 select * into p from public.zone_polls where id = p_poll for share;
 if p.id is null or p.status <> 'open' or now() >= private.zone_poll_closes(p.id) then
  raise exception 'Poll closed';
 end if;
 if p_option is null or p_option not in ('a','b') then raise exception 'Unknown poll option'; end if;
 insert into public.zone_poll_votes(poll_id, user_id, option) values (p_poll, uid, p_option)
  on conflict (poll_id, user_id) do nothing;
 return private.zone_poll_state(p_poll, uid);
end $$;
revoke all on function private.zone_poll_vote(uuid, text) from public, anon, authenticated;
grant execute on function private.zone_poll_vote(uuid, text) to authenticated;

create or replace function private.zone_daily_cards() returns jsonb
language plpgsql security definer set search_path='' as $$
declare d date := private.zone_today(); uid uuid := auth.uid(); poll uuid;
begin
 if uid is null or not coalesce(private.age_member_allowed(), false) then
  return jsonb_build_object('trivia', null, 'poll', null);
 end if;
 begin perform private.zone_trivia_ensure(d); exception when others then null; end;
 begin perform private.zone_poll_ensure(d); exception when others then null; end;
 begin perform private.zone_poll_settle_due(); exception when others then null; end;
 select id into poll from public.zone_polls where day = d;
 return jsonb_build_object(
  'trivia', private.zone_trivia_state(d, uid),
  'poll', case when poll is null then null else private.zone_poll_state(poll, uid) end);
end $$;
revoke all on function private.zone_daily_cards() from public, anon, authenticated;
grant execute on function private.zone_daily_cards() to authenticated;

-- Hourly, so old polls settle even if nobody opens The Zone.
select cron.schedule('zone-poll-settle', '41 * * * *', $cron$ select private.zone_poll_settle_due(); $cron$);
