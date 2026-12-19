begin;
-- The Odds API plan is now 100,000 credits a month (Mike, Dec 19), about 3,200 a day. Daily caps,
-- mirrored in code (sports-sync/cadence.ts, competition-sync/cadence.ts):
--   competitions 900 -> 1,500; NHL 300 -> 600; NCAAB 50 -> 300; EPL board 40 -> 200.
-- With the NBA feed (paced on its own) that is about 3,000 a day at most. Each job still spends
-- only on what is due, and every job stops below 1,000 credits remaining.
create or replace function public.sports_reserve_credits(p_sport text, p_cost integer)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
begin
 if p_cost not between 1 and (case when p_sport='nhl' then 4 else 3 end) then return false;end if;
 update private.sports_feed_settings set credit_day=(now() at time zone 'America/New_York')::date,
 daily_reserved=(case when credit_day=(now() at time zone 'America/New_York')::date then daily_reserved else 0 end)+p_cost
 where sport=p_sport and (credits_remaining is null or credits_remaining>1000)
 and (case when credit_day=(now() at time zone 'America/New_York')::date then daily_reserved else 0 end)+p_cost<=case when p_sport='nhl' then 600 when p_sport='soccer' then 200 when p_sport='competitions' then 1500 when p_sport='ncaab' then 300 else 50 end;
 return found;
end $function$;
commit;
