-- Saved players and their alerts. A member follows NBA players from the player page; while he is a
-- member, the existing notification system (in-app, push, preferences, quiet hours, dedup) tells him
-- when a followed player is ruled out for a game in the next 36 hours, or when FanDuel moves his
-- points or rebounds line by a point or more from the first line stored for that game.
-- Alerts are built only from recorded injury reports and stored quotes; nothing is inferred.
create table public.nba_followed_players(
 user_id uuid not null default auth.uid() references auth.users on delete cascade,
 athlete_id text not null check (athlete_id ~ '^\d{1,12}$'),
 player text not null check (length(btrim(player)) between 2 and 60),
 created_at timestamptz not null default now(),
 primary key(user_id, athlete_id));
alter table public.nba_followed_players enable row level security;
revoke all on public.nba_followed_players from public, anon, authenticated;
grant select, insert, delete on public.nba_followed_players to authenticated;
create policy followed_own_read on public.nba_followed_players for select to authenticated using (user_id = (select auth.uid()));
create policy followed_own_insert on public.nba_followed_players for insert to authenticated with check (user_id = (select auth.uid()));
create policy followed_own_delete on public.nba_followed_players for delete to authenticated using (user_id = (select auth.uid()));
create policy age_verified_account on public.nba_followed_players as restrictive for all to authenticated
 using ((select private.age_member_allowed())) with check ((select private.age_member_allowed()));

-- At most 50 players each, and only players with a recorded game.
create function private.nba_follow_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (select count(*) from public.nba_followed_players where user_id = new.user_id) >= 50 then raise exception 'Follow limit reached'; end if;
 if not exists (select 1 from public.nba_player_results where athlete_id = new.athlete_id) then raise exception 'Unknown player'; end if;
 new.player := btrim(new.player); new.created_at := now();
 return new;
end $$;
create trigger nba_follow_guard before insert on public.nba_followed_players for each row execute function private.nba_follow_guard();

-- A 'player' notification type, opening that player's page for the game.
alter table public.notifications drop constraint notifications_type_check;
alter table public.notifications add constraint notifications_type_check check(type in ('like','comment','reply','mention','follow','share','comment_reaction','message','group_message','message_request','message_reminder','welcome','profile_reminder','security','password_change','account','feature','suggestion','contributor','post','pick','player'));
alter table public.notification_preferences drop constraint notification_preferences_types_check;
alter table public.notification_preferences add constraint notification_preferences_types_check check(disabled_types <@ array['like','comment','reply','mention','follow','share','comment_reaction','message','group_message','message_request','message_reminder','welcome','profile_reminder','security','password_change','account','feature','suggestion','contributor','post','pick','player']);
alter table public.notifications drop constraint notifications_deep_link_check;
alter table public.notifications add constraint notifications_deep_link_check check((deep_link ~ '^/(community|notifications|membership|account|messages|feed)([/?#]|$)'
 or deep_link ~ '^/(nba|nhl|ncaab)/games/[a-z0-9-]{1,120}$'
 or deep_link ~ '^/nba/props/player\?game=[0-9a-f-]{36}&athlete=\d{1,12}$') and deep_link !~ '^//');
-- Time-sensitive like a decided pick: high priority.
do $$declare definition text;begin
 select pg_get_functiondef('private.emit_notification(uuid,uuid,text,text,uuid,uuid,uuid,text,text)'::regprocedure) into definition;
 if position('''pick'') then ''high''' in definition)>0 then
  execute replace(definition,'''pick'') then ''high''','''pick'',''player'') then ''high''');
 else raise exception 'Notification emitter changed; review integration';end if;
end$$;

-- Current members (and admins), age-eligible: the same audience as pick alerts.
create function private.nba_alert_member(p_user uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users u where u.id = p_user and u.email_confirmed_at is not null) and private.age_eligible(p_user) and (
  exists(select 1 from private.admin_users a where a.user_id = p_user)
  or exists(select 1 from private.memberships m where m.user_id = p_user and m.revoked_at is null and m.starts_at <= now() and m.expires_at > now())
  or exists(select 1 from private.billing_subscriptions b where b.user_id = p_user and not b.blocked and b.paid_until > now()))
$$;

-- Each followed player's upcoming game (next 36 hours, not started), by his latest recorded team.
create function private.nba_followed_games() returns table(user_id uuid, athlete_id text, player text, game_id uuid, team text, opponent text, tipoff timestamptz)
language sql stable security definer set search_path='' as $$
 select f.user_id, f.athlete_id, f.player, g.id, t.team, case when g.away_team = t.team then g.home_team else g.away_team end, g.tipoff
 from public.nba_followed_players f
 cross join lateral (select r.team from public.nba_player_results r join public.nba_games x on x.id = r.game_id
   where r.athlete_id = f.athlete_id order by x.tipoff desc limit 1) t
 join public.nba_games g on (g.away_team = t.team or g.home_team = t.team) and g.tipoff > now() and g.tipoff <= now() + interval '36 hours'
$$;

-- One sweep: ruled-out and line-move alerts. Dedup is the emitter's (recipient, key); returns alerts sent.
create function private.nba_player_alerts() returns integer language plpgsql security definer set search_path='' as $$
-- Each alert carries its own content id (from its event key): high-priority notifications group by
-- type and content within a minute, and two alerts must never merge into one.
declare r record; n integer := 0; link text; msg text; key text;
begin
 for r in
  -- Ruled out: his name on the latest injury report for his team in this game, status Out.
  select fg.*, i.payload->>'injury' injury from private.nba_followed_games() fg
  join lateral (select o.payload from public.nba_observations o where o.game_id = fg.game_id and o.kind = 'injury'
    and o.payload->>'team' = fg.team and public.nba_name_key(o.payload->>'player') = public.nba_name_key(fg.player)
    order by o.recorded_at desc limit 1) i on true
  where i.payload->>'status' = 'Out' and private.nba_alert_member(fg.user_id)
 loop
  link := '/nba/props/player?game=' || r.game_id || '&athlete=' || r.athlete_id;
  msg := left(r.player || ' is ruled out vs ' || r.opponent || coalesce(' (' || nullif(btrim(r.injury), '') || ')', '') || '. Injury report, not a pick.', 200);
  key := 'nba-out:' || r.game_id || ':' || r.athlete_id;
  if private.emit_notification(r.user_id, null, 'player', key, md5(key)::uuid, null, null, msg, link) is not null then n := n + 1; end if;
 end loop;
 for r in
  -- Line move: FanDuel's first and latest stored Over line for him in this game, a point or more apart.
  with q as (
   select fg.user_id, fg.athlete_id, fg.player, fg.game_id, fg.opponent, o.payload->>'market' market, o.recorded_at,
    (select (x->>'point')::numeric from jsonb_array_elements(o.payload->'outcomes') x
      where x->>'name' = 'Over' and public.nba_name_key(x->>'description') = public.nba_name_key(fg.player)
       and jsonb_typeof(x->'point') = 'number' order by (x->>'point')::numeric limit 1) line
   from private.nba_followed_games() fg
   join public.nba_observations o on o.game_id = fg.game_id and o.kind = 'prop'
    and o.payload->>'book' = 'FanDuel' and o.payload->>'market' in ('player_points','player_rebounds')),
  e as (select distinct on (user_id, athlete_id, game_id, market) user_id, athlete_id, player, game_id, opponent, market,
    first_value(line) over w first_line, last_value(line) over w last_line
   from q where line is not null
   window w as (partition by user_id, athlete_id, game_id, market order by recorded_at rows between unbounded preceding and unbounded following))
  select * from e where abs(last_line - first_line) >= 1 and private.nba_alert_member(user_id)
 loop
  link := '/nba/props/player?game=' || r.game_id || '&athlete=' || r.athlete_id;
  msg := left(r.player || ' ' || case r.market when 'player_points' then 'points' else 'rebounds' end || ' line vs ' || r.opponent
   || ' moved ' || r.first_line || ' → ' || r.last_line || ' at FanDuel. A price move, not a pick.', 200);
  key := 'nba-line:' || r.game_id || ':' || r.athlete_id || ':' || r.market || ':' || r.last_line;
  if private.emit_notification(r.user_id, null, 'player', key, md5(key)::uuid, null, null, msg, link) is not null then n := n + 1; end if;
 end loop;
 return n;
end $$;
revoke all on function private.nba_follow_guard(), private.nba_alert_member(uuid), private.nba_followed_games(), private.nba_player_alerts() from public, anon, authenticated;

-- Every 15 minutes, after the NBA source refresh has stored injuries and quotes.
do $$ begin
 if exists (select 1 from pg_extension where extname = 'pg_cron') then
  perform cron.schedule('nba-player-alerts', '7,22,37,52 * * * *', 'select private.nba_player_alerts()');
 end if;
end $$;
