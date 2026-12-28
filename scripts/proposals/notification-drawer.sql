-- OFFLINE REVIEW PROPOSAL ONLY. Not in migrations. No production activation.
-- Preserve the existing recipient, age, membership, follow and pick SELECT RLS.
begin;
create table private.notification_dismiss_v1 (
 recipient_id uuid not null references auth.users(id) on delete cascade,
 notification_id uuid not null references public.notifications(id) on delete cascade,
 version_at timestamptz not null,
 primary key(recipient_id, notification_id, version_at)
);
alter table private.notification_dismiss_v1 enable row level security;
revoke all on private.notification_dismiss_v1 from public,anon,authenticated;
grant select,insert on private.notification_dismiss_v1 to authenticated;
create policy drawer_dismiss_own_read on private.notification_dismiss_v1 for select to authenticated using(recipient_id=(select auth.uid()));
create policy drawer_dismiss_exact_own_insert on private.notification_dismiss_v1 for insert to authenticated
 with check(recipient_id=(select auth.uid()) and exists(select 1 from public.notifications n where n.recipient_id=notification_dismiss_v1.recipient_id
 and n.id=notification_dismiss_v1.notification_id and n.updated_at=notification_dismiss_v1.version_at and n.recipient_id=(select auth.uid()) and n.read_at is not null and n.viewed_at is not null));
-- The visible set is captured under existing notifications RLS at open, including unloaded pages.
-- A timestamp alone is insufficient if a transaction commits late or a grouped ID is reused.
create table private.notification_drawer_snapshot_v1 (
 token uuid primary key default gen_random_uuid(),
 recipient_id uuid not null references auth.users(id) on delete cascade,
 captured_at timestamptz not null default statement_timestamp(),
 slot integer not null check(slot between 1 and 120),
 versions jsonb not null check(jsonb_typeof(versions)='array' and jsonb_array_length(versions)<=10000),
 unique(recipient_id,slot)
);
create index notification_drawer_snapshot_v1_owner_time on private.notification_drawer_snapshot_v1(recipient_id,captured_at);
alter table private.notification_drawer_snapshot_v1 enable row level security;
revoke all on private.notification_drawer_snapshot_v1 from public,anon,authenticated;
grant select,delete on private.notification_drawer_snapshot_v1 to authenticated;
-- Caller may supply only its recipient column. Token, slot, timestamp and versions
-- are database-generated; the invoker trigger preserves existing notification SELECT RLS.
grant insert(recipient_id) on private.notification_drawer_snapshot_v1 to authenticated;
create policy drawer_snapshot_own_read on private.notification_drawer_snapshot_v1 for select to authenticated using(recipient_id=(select auth.uid()));
create policy drawer_snapshot_own_insert on private.notification_drawer_snapshot_v1 for insert to authenticated
 with check(recipient_id=(select auth.uid()) and captured_at=statement_timestamp());
create policy drawer_snapshot_own_expired on private.notification_drawer_snapshot_v1 for delete to authenticated
 using(recipient_id=(select auth.uid()) and captured_at<statement_timestamp()-interval '10 minutes');
-- A direct recipient-only insert is equivalent to a normal snapshot request; it cannot
-- supply any metadata, bypass eligibility or exceed the database cap. The unique
-- slot constraint remains authoritative even under repeatable-read concurrency.
create function private.notification_drawer_capture_v1() returns trigger
language plpgsql volatile security invoker set search_path='' as $$
declare actor uuid:=auth.uid(); chosen integer; captured jsonb;
begin
 if actor is null or new.recipient_id is distinct from actor then raise exception 'Invalid recipient'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vq.notification.drawer:'||actor::text,0));
 delete from private.notification_drawer_snapshot_v1 where recipient_id=actor and captured_at<statement_timestamp()-interval '10 minutes';
 select g into chosen from pg_catalog.generate_series(1,120) g
 where not exists(select 1 from private.notification_drawer_snapshot_v1 s where s.recipient_id=actor and s.slot=g)
 order by g limit 1;
 if chosen is null then raise exception 'Notification refresh limit reached'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'version',q.updated_at)),'[]'::jsonb) into captured
 from (select n.id,n.updated_at from public.notifications n where n.recipient_id=actor and not exists(
   select 1 from private.notification_dismiss_v1 d where d.recipient_id=actor and d.notification_id=n.id and d.version_at=n.updated_at)
   order by n.updated_at desc,n.id desc limit 10001) q;
 if jsonb_array_length(captured)>10000 then raise exception 'Notification history exceeds snapshot capacity'; end if;
 new.token:=gen_random_uuid(); new.slot:=chosen; new.captured_at:=statement_timestamp(); new.versions:=captured;
 return new;
end $$;
revoke all on function private.notification_drawer_capture_v1() from public,anon,authenticated;
create trigger drawer_capture_before_insert before insert on private.notification_drawer_snapshot_v1
for each row execute function private.notification_drawer_capture_v1();
create function public.notification_drawer_counts_v1() returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('unread',count(*) filter(where n.read_at is null),
 'unviewed',count(*) filter(where n.viewed_at is null),
 'messages',count(*) filter(where n.read_at is null and n.type in ('message','group_message','message_request','message_reminder')))
 from public.notifications n where n.recipient_id=auth.uid() and not exists(
 select 1 from private.notification_dismiss_v1 d where d.recipient_id=n.recipient_id and d.notification_id=n.id and d.version_at=n.updated_at);
$$;
create function public.notification_drawer_page_v1(p_token uuid default null,p_before timestamptz default null,p_id uuid default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid:=auth.uid(); snap private.notification_drawer_snapshot_v1; result jsonb;
begin
 if actor is null then raise exception 'Sign in required'; end if;
 if (p_before is null)<>(p_id is null) or (p_token is null and p_before is not null) then raise exception 'Invalid cursor';end if;
 if p_token is null then
  insert into private.notification_drawer_snapshot_v1(recipient_id)
  values(actor)
  returning * into snap;
 else
  select * into snap from private.notification_drawer_snapshot_v1 where token=p_token and recipient_id=actor
    and captured_at>=statement_timestamp()-interval '10 minutes';
  if not found then raise exception 'Notification snapshot expired';end if;
 end if;
 select coalesce(jsonb_agg(to_jsonb(q) order by q.updated_at desc,q.id desc),'[]'::jsonb) into result
 from (select n.* from public.notifications n
  join jsonb_to_recordset(snap.versions) as v(id uuid,version timestamptz) on n.id=v.id and n.updated_at=v.version
  where n.recipient_id=actor and (p_before is null or (n.updated_at,n.id)<(p_before,p_id))
  and not exists(select 1 from private.notification_dismiss_v1 d where d.recipient_id=actor and d.notification_id=n.id and d.version_at=n.updated_at)
  order by n.updated_at desc,n.id desc limit 40) q;
 return jsonb_build_object('items',result,'snapshot',snap.token,'snapshot_at',snap.captured_at,'counts',public.notification_drawer_counts_v1());
end $$;
-- Exact-current single row or exact captured old versions, never physical delete.
-- UPDATE locks rows and rechecks the exact version after concurrent group upsert.
create function public.notification_drawer_dismiss_v1(p_id uuid default null,p_version timestamptz default null,p_snapshot uuid default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid:=auth.uid(); versions jsonb; acknowledged jsonb; changed integer;
begin
 if actor is null then raise exception 'Sign in required';end if;
 if p_snapshot is not null and p_id is null and p_version is null then
  select s.versions into versions from private.notification_drawer_snapshot_v1 s where s.token=p_snapshot and s.recipient_id=actor
   and s.captured_at>=statement_timestamp()-interval '10 minutes';
  if not found then raise exception 'Notification snapshot expired';end if;
 elsif p_snapshot is null and p_id is not null and p_version is not null then
  versions:=jsonb_build_array(jsonb_build_object('id',p_id,'version',p_version));
 else raise exception 'Invalid dismissal';end if;
 with affected as (
  update public.notifications n set read_at=coalesce(n.read_at,statement_timestamp()),viewed_at=coalesce(n.viewed_at,statement_timestamp())
  from jsonb_to_recordset(versions) as v(id uuid,version timestamptz)
  where n.recipient_id=actor and n.id=v.id and n.updated_at=v.version
   and not exists(select 1 from private.notification_dismiss_v1 d where d.recipient_id=actor and d.notification_id=n.id and d.version_at=n.updated_at)
  returning n.id,n.updated_at
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'version',updated_at)),'[]'::jsonb) into acknowledged from affected;
 insert into private.notification_dismiss_v1(recipient_id,notification_id,version_at)
 select actor,id,version from jsonb_to_recordset(acknowledged) as v(id uuid,version timestamptz) on conflict do nothing;
 get diagnostics changed=row_count;
 return jsonb_build_object('dismissed',changed,'counts',public.notification_drawer_counts_v1());
end $$;
revoke all on function public.notification_drawer_counts_v1(),public.notification_drawer_page_v1(uuid,timestamptz,uuid),public.notification_drawer_dismiss_v1(uuid,timestamptz,uuid) from public,anon,authenticated;
grant execute on function public.notification_drawer_counts_v1(),public.notification_drawer_page_v1(uuid,timestamptz,uuid),public.notification_drawer_dismiss_v1(uuid,timestamptz,uuid) to authenticated;
commit;
