-- Other soccer competitions price on their own budget and rhythm (Mike, Dec 19: every league should
-- work like the Premier League). Before this they shared soccer's 40-credit day with the EPL and a
-- 4-hourly rotation priced one league per run, so each league saw prices about every 2.5 days.
alter table private.sports_feed_settings drop constraint if exists sports_feed_settings_sport_check;
alter table private.sports_feed_settings add constraint sports_feed_settings_sport_check
  check (sport = any (array['nhl','ncaab','soccer','competitions']));
alter table private.sports_feed_settings add column if not exists lines_fetched jsonb not null default '{}'::jsonb;
insert into private.sports_feed_settings(sport, lines_enabled, props_enabled, max_prop_events)
values ('competitions', true, true, 20)
on conflict (sport) do nothing;

create or replace function public.sports_feed_checkpoint(p_sport text, p jsonb)
 returns void language plpgsql security definer set search_path to ''
as $function$begin
 update private.sports_feed_settings set last_lines_at=coalesce((p->>'last_lines_at')::timestamptz,last_lines_at),last_schedule_at=coalesce((p->>'last_schedule_at')::timestamptz,last_schedule_at),last_context_at=coalesce((p->>'last_context_at')::timestamptz,last_context_at),prop_fetched=coalesce(p->'prop_fetched',prop_fetched),lines_fetched=coalesce(case when jsonb_typeof(p->'lines_fetched')='object' then p->'lines_fetched' end,lines_fetched),credits_remaining=coalesce((p->>'credits_remaining')::integer,credits_remaining) where sport=p_sport;
end $function$;

-- Competitions: 900 credits a day (mirrors COMPETITION_CAP), split evenly between lines and props in code.
create or replace function public.sports_reserve_credits(p_sport text, p_cost integer)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
begin
 if p_cost not between 1 and (case when p_sport='nhl' then 4 else 3 end) then return false;end if;
 update private.sports_feed_settings set credit_day=(now() at time zone 'America/New_York')::date,
 daily_reserved=(case when credit_day=(now() at time zone 'America/New_York')::date then daily_reserved else 0 end)+p_cost
 where sport=p_sport and (credits_remaining is null or credits_remaining>1000)
 and (case when credit_day=(now() at time zone 'America/New_York')::date then daily_reserved else 0 end)+p_cost<=case when p_sport='nhl' then 300 when p_sport='soccer' then 40 when p_sport='competitions' then 900 else 50 end;
 return found;
end $function$;

-- Every 15 minutes, every competition prices whatever is due.
select cron.alter_job(
  (select jobid from cron.job where jobname = 'competition-price-rotation'),
  schedule := '2,17,32,47 * * * *',
  command := replace((select command from cron.job where jobname = 'competition-price-rotation'), '{"price":"rotate"}', '{"price":"all"}')
);
