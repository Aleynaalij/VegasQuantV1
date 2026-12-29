-- The Zone's daily cards (Mike, Dec 28): Sports Trivia and This or That.
--  * Trivia questions are imported into a review queue (status 'pending') and appear only after an
--    admin approves them (Mike: imported trivia goes through the approve screen). One approved
--    question is drawn at random per Eastern day, not repeating within a year.
--  * This or That is generated from our own NBA data: a random game tonight and a random stat
--    (points, rebounds, assists, threes); each side is that team's season leader in the stat who
--    played in the team's last game. Voting closes at tipoff; the box score settles it, and a poll
--    is voided if either player does not play or the game does not happen.
--  * Members answer and vote once, through security definer functions (actor = auth.uid()), with
--    the same member rules as Zone poll votes. Counts are sent only after voting or closing; the
--    trivia answer only after answering. No table is readable or writable directly by clients.
--  * Deleting an account deletes that member's answers and votes.

create table public.zone_trivia_questions(
 id uuid primary key default gen_random_uuid(),
 sport text not null check (sport in ('nba','nfl','mlb','multi')),
 prompt text not null check (length(btrim(prompt)) between 8 and 240),
 choices jsonb not null check (jsonb_typeof(choices) = 'array' and jsonb_array_length(choices) between 2 and 4),
 correct_index integer not null check (correct_index >= 0),
 explanation text check (explanation is null or length(explanation) <= 400),
 source_label text not null check (length(btrim(source_label)) between 1 and 120),
 source_url text check (source_url is null or source_url ~ '^https://'),
 license text not null check (length(btrim(license)) between 1 and 60),
 origin text not null check (origin in ('opentdb','vq_data','editorial')),
 external_key text unique,
 status text not null default 'pending' check (status in ('pending','approved','rejected')),
 reviewed_by uuid references auth.users(id) on delete set null,
 reviewed_at timestamptz,
 created_at timestamptz not null default now(),
 check (correct_index < jsonb_array_length(choices)),
 -- CC BY-SA attribution travels with every imported question.
 check (origin <> 'opentdb' or (source_url is not null and license = 'CC BY-SA 4.0'))
);
create index zone_trivia_questions_status on public.zone_trivia_questions(status, created_at);

create table public.zone_trivia_days(
 day date primary key,
 question_id uuid not null references public.zone_trivia_questions(id) on delete restrict,
 closes_at timestamptz not null
);
create index zone_trivia_days_question on public.zone_trivia_days(question_id);

create table public.zone_trivia_answers(
 day date not null references public.zone_trivia_days(day) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 choice integer not null check (choice between 0 and 3),
 answered_at timestamptz not null default now(),
 primary key (day, user_id)
);
create index zone_trivia_answers_user on public.zone_trivia_answers(user_id);

create table public.zone_polls(
 id uuid primary key default gen_random_uuid(),
 day date not null unique,
 sport text not null check (sport in ('nba','nfl')),
 game_id uuid references public.nba_games(id) on delete set null,
 stat text not null check (stat in ('points','rebounds','assists','threes')),
 prompt text not null check (length(btrim(prompt)) between 8 and 140),
 options jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) = 2),
 closes_at timestamptz not null,
 status text not null default 'open' check (status in ('open','closed','canceled')),
 result text check (result in ('a','b','tie')),
 result_note text,
 created_at timestamptz not null default now()
);
create index zone_polls_game on public.zone_polls(game_id);

create table public.zone_poll_votes(
 poll_id uuid not null references public.zone_polls(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 option text not null check (option in ('a','b')),
 created_at timestamptz not null default now(),
 primary key (poll_id, user_id)
);
create index zone_poll_votes_user on public.zone_poll_votes(user_id);

alter table public.zone_trivia_questions enable row level security;
alter table public.zone_trivia_days enable row level security;
alter table public.zone_trivia_answers enable row level security;
alter table public.zone_polls enable row level security;
alter table public.zone_poll_votes enable row level security;
revoke all on public.zone_trivia_questions, public.zone_trivia_days, public.zone_trivia_answers,
 public.zone_polls, public.zone_poll_votes from public, anon, authenticated;

create function private.zone_today() returns date language sql stable set search_path='' as
 $$ select (now() at time zone 'America/New_York')::date $$;
revoke all on function private.zone_today() from public, anon, authenticated;

/* ---------- Trivia ---------- */

-- Draw today's question once: a random approved question not used in the past year.
create function private.zone_trivia_ensure(p_day date) returns void
language plpgsql security definer set search_path='' as $$
declare q uuid;
begin
 if exists (select 1 from public.zone_trivia_days where day = p_day) then return; end if;
 select t.id into q from public.zone_trivia_questions t
  where t.status = 'approved'
   and not exists (select 1 from public.zone_trivia_days d
    where d.question_id = t.id and d.day > p_day - 365)
  order by random() limit 1;
 if q is null then return; end if;
 insert into public.zone_trivia_days(day, question_id, closes_at)
  values (p_day, q, ((p_day + 1)::timestamp at time zone 'America/New_York'))
  on conflict (day) do nothing;
end $$;
revoke all on function private.zone_trivia_ensure(date) from public, anon, authenticated;

create function private.zone_trivia_state(p_day date, p_uid uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
  'id', d.day::text, 'sport', q.sport, 'prompt', q.prompt, 'choices', q.choices,
  'closesAt', d.closes_at,
  'answered', case when a.user_id is null then null else jsonb_build_object(
   'choice', a.choice, 'correct', q.correct_index, 'explanation', coalesce(q.explanation, ''),
   'source', case when q.source_url is null then null
    else jsonb_build_object('label', q.source_label || ' · ' || q.license, 'href', q.source_url) end) end)
 from public.zone_trivia_days d
 join public.zone_trivia_questions q on q.id = d.question_id
 left join public.zone_trivia_answers a on a.day = d.day and a.user_id = p_uid
 where d.day = p_day
$$;
revoke all on function private.zone_trivia_state(date, uuid) from public, anon, authenticated;

/* ---------- This or That ---------- */

-- A team's season leader in a stat, among players with 5+ games who played in its last game.
create function private.zone_nba_leader(p_team text, p_season integer, p_before timestamptz, p_stat text)
returns table(athlete_id text, player text, avg numeric, games bigint)
language sql stable security definer set search_path='' as $$
 with tg as (
  select g.id, g.tipoff from public.nba_games g
  where g.season = p_season and g.season_type = 2 and g.status = 'STATUS_FINAL'
   and g.tipoff < p_before and (g.away_team = p_team or g.home_team = p_team)),
 last as (select id from tg order by tipoff desc limit 1),
 agg as (
  select r.athlete_id, max(r.player) player, count(*) games,
   avg(case p_stat when 'points' then r.points when 'rebounds' then r.rebounds
    when 'assists' then r.assists else r.threes end)::numeric avg
  from public.nba_player_results r join tg on tg.id = r.game_id
  where r.team = p_team and r.played and coalesce(r.minutes, 0) > 0 and r.athlete_id is not null
  group by r.athlete_id)
 select a.athlete_id, a.player, round(a.avg, 1), a.games from agg a
 where a.games >= 5
  and exists (select 1 from public.nba_player_results r join last on last.id = r.game_id
   where r.athlete_id = a.athlete_id and r.team = p_team and r.played)
 order by a.avg desc, a.games desc, a.athlete_id
 limit 1
$$;
revoke all on function private.zone_nba_leader(text, integer, timestamptz, text) from public, anon, authenticated;

-- Create today's poll once, from a random game that tips at least 30 minutes from now.
create function private.zone_poll_ensure(p_day date) returns void
language plpgsql security definer set search_path='' as $$
declare g record; s text; a record; b record;
 floor numeric;
begin
 if exists (select 1 from public.zone_polls where day = p_day) then return; end if;
 for g in
  select * from public.nba_games x
  where (x.tipoff at time zone 'America/New_York')::date = p_day
   and x.status = 'STATUS_SCHEDULED' and not x.tipoff_tbd and x.season_type = 2
   and x.tipoff > now() + interval '30 minutes'
  order by random()
 loop
  for s in select unnest(array['points','rebounds','assists','threes']) order by random() loop
   floor := case s when 'points' then 8 when 'rebounds' then 4 when 'assists' then 3 else 1 end;
   select * into a from private.zone_nba_leader(g.away_team, g.season, g.tipoff, s);
   select * into b from private.zone_nba_leader(g.home_team, g.season, g.tipoff, s);
   if a.athlete_id is null or b.athlete_id is null or a.avg < floor or b.avg < floor then continue; end if;
   insert into public.zone_polls(day, sport, game_id, stat, prompt, options, closes_at)
   values (p_day, 'nba', g.id, s,
    case s when 'points' then 'Who scores more points tonight?'
     when 'rebounds' then 'Who grabs more rebounds tonight?'
     when 'assists' then 'Who dishes more assists tonight?'
     else 'Who hits more threes tonight?' end,
    jsonb_build_array(
     jsonb_build_object('id','a','name',a.player,'detail',g.away_abbreviation,'athleteId',a.athlete_id,'avg',a.avg),
     jsonb_build_object('id','b','name',b.player,'detail',g.home_abbreviation,'athleteId',b.athlete_id,'avg',b.avg)),
    g.tipoff)
   on conflict (day) do nothing;
   return;
  end loop;
 end loop;
end $$;
revoke all on function private.zone_poll_ensure(date) from public, anon, authenticated;

-- Settle from the box score once the game is final; void if a player sat or the game did not happen.
create function private.zone_poll_settle(p_poll uuid) returns void
language plpgsql security definer set search_path='' as $$
declare p record; g record; ra record; rb record; va integer; vb integer; label text;
begin
 select * into p from public.zone_polls where id = p_poll for update;
 if p.id is null or p.status <> 'open' or now() < p.closes_at then return; end if;
 select * into g from public.nba_games where id = p.game_id;
 if g.id is null or g.status ~ 'POSTPON|CANCEL|SUSPEND' then
  update public.zone_polls set status = 'canceled', result_note = 'The game did not happen, so the poll is void.'
   where id = p.id;
  return;
 end if;
 if g.status <> 'STATUS_FINAL' then return; end if;
 select * into ra from public.nba_player_results where game_id = g.id and athlete_id = p.options->0->>'athleteId';
 select * into rb from public.nba_player_results where game_id = g.id and athlete_id = p.options->1->>'athleteId';
 if ra.athlete_id is null or rb.athlete_id is null then return; end if; -- box score not in yet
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

create function private.zone_poll_state(p_poll uuid, p_uid uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
  'id', p.id, 'sport', p.sport, 'prompt', p.prompt,
  'options', jsonb_build_array(
   jsonb_build_object('id','a','name',p.options->0->>'name','detail',p.options->0->>'detail'),
   jsonb_build_object('id','b','name',p.options->1->>'name','detail',p.options->1->>'detail')),
  'closesAt', p.closes_at, 'status', p.status, 'mine', v.option,
  'counts', case when v.option is not null or p.status <> 'open' or now() >= p.closes_at then
   jsonb_build_object(
    'a', (select count(*) from public.zone_poll_votes x where x.poll_id = p.id and x.option = 'a'),
    'b', (select count(*) from public.zone_poll_votes x where x.poll_id = p.id and x.option = 'b')) end,
  'result', p.result_note)
 from public.zone_polls p
 left join public.zone_poll_votes v on v.poll_id = p.id and v.user_id = p_uid
 where p.id = p_poll
$$;
revoke all on function private.zone_poll_state(uuid, uuid) from public, anon, authenticated;

/* ---------- Member functions ---------- */

-- Today's trivia and poll for a signed-in, age-verified member. Draws or settles lazily.
create function private.zone_daily_cards() returns jsonb
language plpgsql security definer set search_path='' as $$
declare d date := private.zone_today(); uid uuid := auth.uid(); poll uuid;
begin
 if uid is null or not coalesce(private.age_member_allowed(), false) then
  return jsonb_build_object('trivia', null, 'poll', null);
 end if;
 begin perform private.zone_trivia_ensure(d); exception when others then null; end;
 begin perform private.zone_poll_ensure(d); exception when others then null; end;
 select id into poll from public.zone_polls where day = d;
 if poll is not null then
  begin perform private.zone_poll_settle(poll); exception when others then null; end;
 end if;
 return jsonb_build_object(
  'trivia', private.zone_trivia_state(d, uid),
  'poll', case when poll is null then null else private.zone_poll_state(poll, uid) end);
end $$;
revoke all on function private.zone_daily_cards() from public, anon, authenticated;
grant execute on function private.zone_daily_cards() to authenticated;
create function public.zone_daily_cards() returns jsonb
language sql security invoker set search_path='' as $$ select private.zone_daily_cards() $$;
revoke all on function public.zone_daily_cards() from public, anon, authenticated;
grant execute on function public.zone_daily_cards() to authenticated;

-- One answer per member per day; the answer is revealed only once answered.
create function private.zone_trivia_answer(p_day date, p_choice integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid := auth.uid(); n integer; closes timestamptz;
begin
 if not private.community_reaction_actor_allowed() then raise exception 'Trivia unavailable'; end if;
 select jsonb_array_length(q.choices), d.closes_at into n, closes
  from public.zone_trivia_days d join public.zone_trivia_questions q on q.id = d.question_id
  where d.day = p_day;
 if n is null or now() >= closes then raise exception 'Trivia closed'; end if;
 if p_choice is null or p_choice < 0 or p_choice >= n then raise exception 'Unknown answer'; end if;
 insert into public.zone_trivia_answers(day, user_id, choice) values (p_day, uid, p_choice)
  on conflict (day, user_id) do nothing;
 return private.zone_trivia_state(p_day, uid);
end $$;
revoke all on function private.zone_trivia_answer(date, integer) from public, anon, authenticated;
grant execute on function private.zone_trivia_answer(date, integer) to authenticated;
create function public.zone_trivia_answer(p_day date, p_choice integer) returns jsonb
language sql security invoker set search_path='' as $$ select private.zone_trivia_answer(p_day, p_choice) $$;
revoke all on function public.zone_trivia_answer(date, integer) from public, anon, authenticated;
grant execute on function public.zone_trivia_answer(date, integer) to authenticated;

-- One vote per member, before tipoff.
create function private.zone_poll_vote(p_poll uuid, p_option text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid := auth.uid(); p record;
begin
 if not private.community_reaction_actor_allowed() then raise exception 'Poll unavailable'; end if;
 select * into p from public.zone_polls where id = p_poll;
 if p.id is null or p.status <> 'open' or now() >= p.closes_at then raise exception 'Poll closed'; end if;
 if p_option is null or p_option not in ('a','b') then raise exception 'Unknown poll option'; end if;
 insert into public.zone_poll_votes(poll_id, user_id, option) values (p_poll, uid, p_option)
  on conflict (poll_id, user_id) do nothing;
 return private.zone_poll_state(p_poll, uid);
end $$;
revoke all on function private.zone_poll_vote(uuid, text) from public, anon, authenticated;
grant execute on function private.zone_poll_vote(uuid, text) to authenticated;
create function public.zone_poll_vote(p_poll uuid, p_option text) returns jsonb
language sql security invoker set search_path='' as $$ select private.zone_poll_vote(p_poll, p_option) $$;
revoke all on function public.zone_poll_vote(uuid, text) from public, anon, authenticated;
grant execute on function public.zone_poll_vote(uuid, text) to authenticated;

/* ---------- Review queue ---------- */

-- Imports land as pending, whatever the payload says; duplicates by external_key are skipped.
create function private.zone_trivia_import(p_rows jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 with ins as (
  insert into public.zone_trivia_questions(sport, prompt, choices, correct_index, explanation,
   source_label, source_url, license, origin, external_key, status)
  select r->>'sport', r->>'prompt', r->'choices', (r->>'correct_index')::integer, r->>'explanation',
   r->>'source_label', r->>'source_url', r->>'license', r->>'origin', r->>'external_key', 'pending'
  from jsonb_array_elements(p_rows) r
  on conflict (external_key) do nothing
  returning 1)
 select count(*) into n from ins;
 return n;
end $$;
revoke all on function private.zone_trivia_import(jsonb) from public, anon, authenticated;
grant execute on function private.zone_trivia_import(jsonb) to service_role;

create function private.zone_trivia_queue(p_status text, p_limit integer) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(public.is_admin(), false) then raise exception 'Admins only'; end if;
 return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at) from (
  select id, sport, prompt, choices, correct_index, explanation, source_label, source_url, license,
   origin, status, created_at
  from public.zone_trivia_questions
  where status = coalesce(p_status, 'pending')
  order by created_at limit least(greatest(coalesce(p_limit, 50), 1), 200)) x), '[]'::jsonb);
end $$;
revoke all on function private.zone_trivia_queue(text, integer) from public, anon, authenticated;
grant execute on function private.zone_trivia_queue(text, integer) to authenticated;
create function public.zone_trivia_queue(p_status text default 'pending', p_limit integer default 50) returns jsonb
language sql security invoker set search_path='' as $$ select private.zone_trivia_queue(p_status, p_limit) $$;
revoke all on function public.zone_trivia_queue(text, integer) from public, anon, authenticated;
grant execute on function public.zone_trivia_queue(text, integer) to authenticated;

create function private.zone_trivia_review(p_id uuid, p_approve boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(public.is_admin(), false) then raise exception 'Admins only'; end if;
 if p_approve is null then raise exception 'Approve or reject'; end if;
 update public.zone_trivia_questions
  set status = case when p_approve then 'approved' else 'rejected' end,
   reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_id;
 if not found then raise exception 'Unknown question'; end if;
end $$;
revoke all on function private.zone_trivia_review(uuid, boolean) from public, anon, authenticated;
grant execute on function private.zone_trivia_review(uuid, boolean) to authenticated;
create function public.zone_trivia_review(p_id uuid, p_approve boolean) returns void
language sql security invoker set search_path='' as $$ select private.zone_trivia_review(p_id, p_approve) $$;
revoke all on function public.zone_trivia_review(uuid, boolean) from public, anon, authenticated;
grant execute on function public.zone_trivia_review(uuid, boolean) to authenticated;
