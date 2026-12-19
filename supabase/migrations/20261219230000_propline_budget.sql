begin;
-- PropLine's daily request allowance (Mike, Dec 19). The account refuses every request (HTTP 429,
-- Retry-After to the next midnight UTC) once a day's allowance is spent. Every PropLine caller
-- counts its requests here by UTC day, so the live board can pace itself to last until the reset.
--
-- The allowance is PROPLINE_DAILY_LIMIT when set; otherwise it is learned: the count at the first
-- refusal of a day that was counted from its start (counting already ran the day before). Quota
-- headers PropLine sends (numbers only) are kept for the admin view, never trusted for pacing,
-- since their period is not documented.
create table private.propline_usage(
 day date primary key,
 requests int not null default 0 check (requests >= 0),
 refused_at int check (refused_at >= 0),
 quota jsonb check (quota is null or jsonb_typeof(quota)='object'),
 updated_at timestamptz not null default now()
);
alter table private.propline_usage enable row level security;
revoke all on private.propline_usage from public,anon,authenticated,service_role;

-- Records requests that reached (or tried to reach) PropLine; returns the day's budget state.
create function public.propline_spend(p_requests int, p_refused boolean default false, p_quota jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d date := (now() at time zone 'utc')::date;
begin
 if p_requests is null or p_requests < 0 or p_requests > 50
   or (p_quota is not null and (jsonb_typeof(p_quota)<>'object' or length(p_quota::text)>500)) then
   raise invalid_parameter_value;
 end if;
 insert into private.propline_usage as u(day,requests,refused_at,quota)
 values (d,p_requests,case when p_refused then 0 end,p_quota)
 on conflict(day) do update set
  requests=u.requests+excluded.requests,
  -- The count before this call is what the day allowed.
  refused_at=coalesce(u.refused_at,case when p_refused then u.requests end),
  quota=coalesce(excluded.quota,u.quota),
  updated_at=now();
 return public.propline_budget();
end $$;

-- Today's count, and the allowance learned from the latest fully counted day that ran out.
create function public.propline_budget() returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
  'day',(now() at time zone 'utc')::date,
  'requests',coalesce((select requests from private.propline_usage where day=(now() at time zone 'utc')::date),0),
  -- A day counted from its start: counting was already running the day before. The latest one is
  -- kept however old: once pacing works there are no new refusals to learn from. A plan change is
  -- set with PROPLINE_DAILY_LIMIT.
  'learned_limit',(select u.refused_at from private.propline_usage u
   where u.refused_at > 0
   and exists (select 1 from private.propline_usage p where p.day=u.day-1)
   order by u.day desc limit 1))
$$;
revoke all on function public.propline_spend(int,boolean,jsonb),public.propline_budget() from public,anon,authenticated;
grant execute on function public.propline_spend(int,boolean,jsonb),public.propline_budget() to service_role;
commit;
