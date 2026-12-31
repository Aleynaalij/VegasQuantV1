-- Draft additive migration. Generate a timestamped file with supabase migration new only
-- in an authorized release workspace. No scheduled broadcast or existing data mutation.
begin;
create table private.zone_live_broadcast_events (
  revision bigint generated always as identity primary key,
  previous_revision bigint not null check (previous_revision >= 0),
  action text not null check (action in ('schedule','stop')),
  actor_id uuid not null,
  recorded_at timestamptz not null default statement_timestamp(),
  video_id text,
  starts_at timestamptz,
  ends_at timestamptz,
  approved boolean not null,
  check ((
    action='schedule' and approved
    and video_id is not null and char_length(video_id)=11 and video_id ~ '^[A-Za-z0-9_-]{11}$'
    and starts_at is not null and ends_at is not null
    and isfinite(starts_at) and isfinite(ends_at)
    and ends_at > starts_at and ends_at - starts_at <= interval '12 hours'
  ) or (
    action='stop' and not approved and video_id is null and starts_at is null and ends_at is null
  ))
);
alter table private.zone_live_broadcast_events enable row level security;
revoke all on table private.zone_live_broadcast_events from public, anon, authenticated, service_role;
revoke all on sequence private.zone_live_broadcast_events_revision_seq from public, anon, authenticated, service_role;

-- One narrow, unexposed definer read returns only the latest currently visible receipt.
-- A stop or expired latest revision never falls back to an older event. No owner/audit fields.
create function private.zone_live_broadcast_read() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('video_id',e.video_id,'revision',e.revision,
    'starts_at_ms',floor(extract(epoch from e.starts_at)*1000),
    'ends_at_ms',floor(extract(epoch from e.ends_at)*1000),
    'checked_at_ms',floor(extract(epoch from statement_timestamp())*1000))
  from (select * from private.zone_live_broadcast_events order by revision desc limit 1) e
  where e.action='schedule' and e.approved
    and e.starts_at <= statement_timestamp()+interval '24 hours'
    and e.ends_at > statement_timestamp()
$$;
revoke all on function private.zone_live_broadcast_read() from public, anon, authenticated, service_role;
grant execute on function private.zone_live_broadcast_read() to anon, authenticated;

create function private.zone_live_broadcast_admin_read() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare latest private.zone_live_broadcast_events%rowtype;
begin
  if auth.uid() is null or private.is_admin() is not true then
    raise exception 'Admin verification required' using errcode='42501';
  end if;
  select * into latest from private.zone_live_broadcast_events order by revision desc limit 1;
  return jsonb_build_object(
    'revision',coalesce(latest.revision,0),
    'current',case when latest.revision is null then null else to_jsonb(latest) end,
    'history',coalesce((select jsonb_agg(to_jsonb(e) order by e.revision desc)
      from (select * from private.zone_live_broadcast_events order by revision desc limit 10) e),'[]'::jsonb));
end
$$;
revoke all on function private.zone_live_broadcast_admin_read() from public, anon, authenticated, service_role;
grant execute on function private.zone_live_broadcast_admin_read() to authenticated;

-- No table writes by the browser. Each mutation checks the established private.is_admin()
-- age/session + approved administrator/AAL2 gate in the same transaction. CAS protects
-- against stale previews and simultaneous admin editors; no replacement while scheduled.
create function private.zone_live_broadcast_schedule(p_expected_revision bigint,p_video_id text,p_starts_at timestamptz,p_ends_at timestamptz,p_approved boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare latest private.zone_live_broadcast_events%rowtype; receipt private.zone_live_broadcast_events%rowtype;
begin
  if auth.uid() is null or private.is_admin() is not true then
    raise exception 'Admin verification required' using errcode='42501';
  end if;
  if p_approved is not true or p_expected_revision is null or p_expected_revision<0
    or p_video_id is null or char_length(p_video_id)<>11 or p_video_id !~ '^[A-Za-z0-9_-]{11}$'
    then
    raise exception 'Invalid or unapproved broadcast window' using errcode='22023';
  end if;
  if p_starts_at is null or p_ends_at is null or not isfinite(p_starts_at) or not isfinite(p_ends_at) then
    raise exception 'Invalid or unapproved broadcast window' using errcode='22023';
  end if;
  if p_ends_at <= p_starts_at or p_ends_at-p_starts_at>interval '12 hours'
    or p_starts_at > statement_timestamp()+interval '24 hours'
    or p_ends_at <= statement_timestamp() then
    raise exception 'Invalid or unapproved broadcast window' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(91411,73102);
  if auth.uid() is null or private.is_admin() is not true then
    raise exception 'Admin verification required' using errcode='42501';
  end if;
  select * into latest from private.zone_live_broadcast_events order by revision desc limit 1;
  if coalesce(latest.revision,0)<>p_expected_revision then
    raise exception 'Broadcast changed; refresh and review' using errcode='40001';
  end if;
  if latest.action='schedule' and latest.ends_at>statement_timestamp() then
    raise exception 'Stop the current broadcast before scheduling another' using errcode='55000';
  end if;
  insert into private.zone_live_broadcast_events(previous_revision,action,actor_id,video_id,starts_at,ends_at,approved)
    values (coalesce(latest.revision,0),'schedule',auth.uid(),p_video_id,p_starts_at,p_ends_at,true)
    returning * into receipt;
  return to_jsonb(receipt);
end
$$;
revoke all on function private.zone_live_broadcast_schedule(bigint,text,timestamptz,timestamptz,boolean) from public, anon, authenticated, service_role;
grant execute on function private.zone_live_broadcast_schedule(bigint,text,timestamptz,timestamptz,boolean) to authenticated;

create function private.zone_live_broadcast_stop(p_expected_revision bigint) returns jsonb
language plpgsql security definer set search_path='' as $$
declare latest private.zone_live_broadcast_events%rowtype; receipt private.zone_live_broadcast_events%rowtype;
begin
  if auth.uid() is null or private.is_admin() is not true then
    raise exception 'Admin verification required' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(91411,73102);
  if auth.uid() is null or private.is_admin() is not true then
    raise exception 'Admin verification required' using errcode='42501';
  end if;
  select * into latest from private.zone_live_broadcast_events order by revision desc limit 1;
  if p_expected_revision is null or coalesce(latest.revision,0)<>p_expected_revision then
    raise exception 'Broadcast changed; refresh and review' using errcode='40001';
  end if;
  if latest.action is distinct from 'schedule' then
    raise exception 'No scheduled broadcast to stop' using errcode='55000';
  end if;
  insert into private.zone_live_broadcast_events(previous_revision,action,actor_id,approved)
    values(latest.revision,'stop',auth.uid(),false) returning * into receipt;
  return to_jsonb(receipt);
end
$$;
revoke all on function private.zone_live_broadcast_stop(bigint) from public, anon, authenticated, service_role;
grant execute on function private.zone_live_broadcast_stop(bigint) to authenticated;

-- Exposed wrappers are invoker-only, never elevated. The private helpers above retain exact grants.
create function public.zone_live_broadcast_read() returns jsonb language sql stable security invoker set search_path='' as $$
  select private.zone_live_broadcast_read()
$$;
create function public.zone_live_broadcast_admin_read() returns jsonb language sql stable security invoker set search_path='' as $$
  select private.zone_live_broadcast_admin_read()
$$;
create function public.zone_live_broadcast_schedule(p_expected_revision bigint,p_video_id text,p_starts_at timestamptz,p_ends_at timestamptz,p_approved boolean) returns jsonb
language sql security invoker set search_path='' as $$
  select private.zone_live_broadcast_schedule(p_expected_revision,p_video_id,p_starts_at,p_ends_at,p_approved)
$$;
create function public.zone_live_broadcast_stop(p_expected_revision bigint) returns jsonb language sql security invoker set search_path='' as $$
  select private.zone_live_broadcast_stop(p_expected_revision)
$$;
revoke all on function public.zone_live_broadcast_read() from public, anon, authenticated, service_role;
revoke all on function public.zone_live_broadcast_admin_read() from public, anon, authenticated, service_role;
revoke all on function public.zone_live_broadcast_schedule(bigint,text,timestamptz,timestamptz,boolean) from public, anon, authenticated, service_role;
revoke all on function public.zone_live_broadcast_stop(bigint) from public, anon, authenticated, service_role;
grant execute on function public.zone_live_broadcast_read() to anon, authenticated;
grant execute on function public.zone_live_broadcast_admin_read() to authenticated;
grant execute on function public.zone_live_broadcast_schedule(bigint,text,timestamptz,timestamptz,boolean) to authenticated;
grant execute on function public.zone_live_broadcast_stop(bigint) to authenticated;
commit;
