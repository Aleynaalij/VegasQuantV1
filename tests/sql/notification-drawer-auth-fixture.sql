-- Disposable Supabase Auth/PostgREST integration baseline. NEVER install in hosted databases.
-- The auth guard below is the exact current reviewed production function; the table/policies
-- are an explicitly minimal synthetic recipient/eligibility fixture, not a production schema clone.
begin;
create schema if not exists private;
revoke all on schema private from public,anon;
grant usage on schema private to authenticated;
CREATE OR REPLACE FUNCTION private.member_prop_lay_session_live()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from auth.sessions s
    join auth.users u on u.id=s.user_id
    where s.user_id=(select auth.uid())
      and s.id::text=(select auth.jwt())->>'session_id'
      and (s.not_after is null or s.not_after>now())
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=now())
      and not coalesce(u.is_anonymous,false)
  );
$function$;
revoke all on function private.member_prop_lay_session_live() from public,anon,authenticated;
grant execute on function private.member_prop_lay_session_live() to authenticated;
create table public.notifications(
 id uuid primary key,recipient_id uuid not null references auth.users(id),
 actor_id uuid,type text not null,updated_at timestamptz not null,
 event_count integer not null default 1,read_at timestamptz,viewed_at timestamptz,
 eligible boolean not null default true);
create table private.notification_deliveries(id int primary key,notification_id uuid references public.notifications(id) on delete cascade);
alter table public.notifications enable row level security;
revoke all on public.notifications from public,anon,authenticated;
grant select,update(read_at,viewed_at),delete on public.notifications to authenticated;
create policy own_read on public.notifications for select to authenticated using(recipient_id=(select auth.uid()));
create policy synthetic_eligibility on public.notifications as restrictive for select to authenticated using(eligible);
create policy own_update on public.notifications for update to authenticated using(recipient_id=(select auth.uid())) with check(recipient_id=(select auth.uid()));
create policy own_delete on public.notifications for delete to authenticated using(recipient_id=(select auth.uid()));
commit;
