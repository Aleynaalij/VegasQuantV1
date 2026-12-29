-- OFFLINE REVIEW PROPOSAL ONLY. Not in migrations. No production activation.
-- Preserve existing notification SELECT restrictions and live-session policy.
begin;
create table private.notification_dismiss_v1 (
 recipient_id uuid not null references auth.users(id) on delete cascade,
 notification_id uuid not null references public.notifications(id) on delete cascade,
 version_at timestamptz not null,
 event_count integer not null check(event_count>0),
 primary key(recipient_id,notification_id,version_at,event_count)
);
alter table private.notification_dismiss_v1 enable row level security;
revoke all on private.notification_dismiss_v1 from public,anon,authenticated;
grant select,insert on private.notification_dismiss_v1 to authenticated;
create policy drawer_dismiss_own_read on private.notification_dismiss_v1 for select to authenticated
 using(recipient_id=(select auth.uid()) and (select private.member_prop_lay_session_live()));
create policy drawer_dismiss_exact_own_insert on private.notification_dismiss_v1 for insert to authenticated
 with check(recipient_id=(select auth.uid()) and (select private.member_prop_lay_session_live()) and exists(
 select 1 from public.notifications n where n.recipient_id=notification_dismiss_v1.recipient_id
 and n.id=notification_dismiss_v1.notification_id and n.updated_at=notification_dismiss_v1.version_at
 and n.event_count=notification_dismiss_v1.event_count and n.read_at is not null and n.viewed_at is not null));
-- Exact compact typed arrays, ordered identically; no client-supplied metadata.
create table private.notification_drawer_snapshot_v1 (
 token uuid primary key default gen_random_uuid(),
 recipient_id uuid not null references auth.users(id) on delete cascade,
 captured_at timestamptz not null default statement_timestamp(),
 slot integer not null check(slot between 1 and 8),
 ids uuid[] not null,
 versions timestamptz[] not null,
 event_counts integer[] not null,
 check(cardinality(ids)<=10000 and cardinality(ids)=cardinality(versions) and cardinality(ids)=cardinality(event_counts)
  and array_position(ids,null) is null and array_position(versions,null) is null and array_position(event_counts,null) is null),
 unique(recipient_id,slot)
);
create index notification_drawer_snapshot_v1_owner_time on private.notification_drawer_snapshot_v1(recipient_id,captured_at);
-- Supports a separately reviewed bounded global expiration maintenance job; no job is installed here.
create index notification_drawer_snapshot_v1_expiry on private.notification_drawer_snapshot_v1(captured_at);
alter table private.notification_drawer_snapshot_v1 enable row level security;
revoke all on private.notification_drawer_snapshot_v1 from public,anon,authenticated;
grant select,delete on private.notification_drawer_snapshot_v1 to authenticated;
grant insert(recipient_id) on private.notification_drawer_snapshot_v1 to authenticated;
create policy drawer_snapshot_own_read on private.notification_drawer_snapshot_v1 for select to authenticated
 using(recipient_id=(select auth.uid()) and (select private.member_prop_lay_session_live()));
create policy drawer_snapshot_own_insert on private.notification_drawer_snapshot_v1 for insert to authenticated
 with check(recipient_id=(select auth.uid()) and (select private.member_prop_lay_session_live()) and captured_at=statement_timestamp());
create policy drawer_snapshot_own_expired on private.notification_drawer_snapshot_v1 for delete to authenticated
 using(recipient_id=(select auth.uid()) and (select private.member_prop_lay_session_live()) and captured_at<statement_timestamp()-interval '10 minutes');
-- Exact visible set, derived only from the authenticated actor under existing SELECT RLS.
create function private.notification_drawer_set_v1()
returns table(ids uuid[],versions timestamptz[],event_counts integer[])
language plpgsql stable security invoker set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or not coalesce(private.member_prop_lay_session_live(),false) then raise exception 'Session unavailable' using errcode='42501'; end if;
 select coalesce(array_agg(q.id order by q.updated_at desc,q.id desc),'{}'::uuid[]),
 coalesce(array_agg(q.updated_at order by q.updated_at desc,q.id desc),'{}'::timestamptz[]),
 coalesce(array_agg(q.event_count order by q.updated_at desc,q.id desc),'{}'::integer[])
 into ids,versions,event_counts
 from (select n.id,n.updated_at,n.event_count from public.notifications n where n.recipient_id=actor and not exists(
   select 1 from private.notification_dismiss_v1 d where d.recipient_id=actor and d.notification_id=n.id
   and d.version_at=n.updated_at and d.event_count=n.event_count)
   order by n.updated_at desc,n.id desc limit 10001) q;
 if cardinality(ids)>10000 then raise exception 'Notification history exceeds snapshot capacity';end if;
 if exists(select 1 from unnest(event_counts) e where e is null or e<1) then raise exception 'Invalid notification version';end if;
 return next;
end $$;
revoke all on function private.notification_drawer_set_v1() from public,anon,authenticated;
grant execute on function private.notification_drawer_set_v1() to authenticated;
-- Direct recipient-only insert cannot forge set, slot, token or time; hard per-owner cap.
create function private.notification_drawer_capture_v1() returns trigger
language plpgsql volatile security invoker set search_path='' as $$
declare actor uuid:=auth.uid(); chosen integer; captured record;
begin
 if actor is null or new.recipient_id is distinct from actor or not coalesce(private.member_prop_lay_session_live(),false) then raise exception 'Invalid recipient/session' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vq.notification.drawer:'||actor::text,0));
 delete from private.notification_drawer_snapshot_v1 where recipient_id=actor and captured_at<statement_timestamp()-interval '10 minutes';
 select g into chosen from pg_catalog.generate_series(1,8) g
 where not exists(select 1 from private.notification_drawer_snapshot_v1 s where s.recipient_id=actor and s.slot=g)
 order by g limit 1;
 if chosen is null then raise exception 'Notification refresh limit reached';end if;
 select * into captured from private.notification_drawer_set_v1();
 new.token:=gen_random_uuid();new.slot:=chosen;new.captured_at:=statement_timestamp();
 new.ids:=captured.ids;new.versions:=captured.versions;new.event_counts:=captured.event_counts;
 return new;
end $$;
revoke all on function private.notification_drawer_capture_v1() from public,anon,authenticated;
create trigger drawer_capture_before_insert before insert on private.notification_drawer_snapshot_v1
for each row execute function private.notification_drawer_capture_v1();
create function public.notification_drawer_counts_v1() returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
 if auth.uid() is null or not coalesce(private.member_prop_lay_session_live(),false) then raise exception 'Session unavailable' using errcode='42501';end if;
 return (select jsonb_build_object('unread',count(*) filter(where n.read_at is null),
 'unviewed',count(*) filter(where n.viewed_at is null),
 'messages',count(*) filter(where n.read_at is null and n.type in ('message','group_message','message_request','message_reminder')))
 from public.notifications n where n.recipient_id=auth.uid() and not exists(
 select 1 from private.notification_dismiss_v1 d where d.recipient_id=n.recipient_id and d.notification_id=n.id
 and d.version_at=n.updated_at and d.event_count=n.event_count));
end $$;
create function public.notification_drawer_page_v1(p_token uuid default null,p_before timestamptz default null,p_id uuid default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid:=auth.uid();snap private.notification_drawer_snapshot_v1;captured record;result jsonb;
begin
 if actor is null or not coalesce(private.member_prop_lay_session_live(),false) then raise exception 'Session unavailable' using errcode='42501';end if;
 if (p_before is null)<>(p_id is null) or (p_token is null and p_before is not null) then raise exception 'Invalid cursor';end if;
 if p_token is null then
  -- Serialize same-recipient captures. Reuse only a byte-for-byte exact ordered set,
  -- never extend captured_at (the old token must actually expire).
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vq.notification.drawer:'||actor::text,0));
  delete from private.notification_drawer_snapshot_v1 where recipient_id=actor and captured_at<statement_timestamp()-interval '10 minutes';
  select * into captured from private.notification_drawer_set_v1();
  select * into snap from private.notification_drawer_snapshot_v1 s where s.recipient_id=actor
   and s.captured_at>=statement_timestamp()-interval '10 minutes'
   and s.ids=captured.ids and s.versions=captured.versions and s.event_counts=captured.event_counts
   order by s.captured_at desc,s.slot limit 1;
  if not found then insert into private.notification_drawer_snapshot_v1(recipient_id) values(actor) returning * into snap;end if;
 else
  select * into snap from private.notification_drawer_snapshot_v1 where token=p_token and recipient_id=actor
   and captured_at>=statement_timestamp()-interval '10 minutes';
  if not found then raise exception 'Notification snapshot expired';end if;
 end if;
 select coalesce(jsonb_agg(to_jsonb(q) order by q.updated_at desc,q.id desc),'[]'::jsonb) into result
 from (select n.* from public.notifications n
  join unnest(snap.ids,snap.versions,snap.event_counts) as v(id,version,events)
   on n.id=v.id and n.updated_at=v.version and n.event_count=v.events
  where n.recipient_id=actor and (p_before is null or (n.updated_at,n.id)<(p_before,p_id))
  and not exists(select 1 from private.notification_dismiss_v1 d where d.recipient_id=actor and d.notification_id=n.id
   and d.version_at=n.updated_at and d.event_count=n.event_count)
  order by n.updated_at desc,n.id desc limit 40) q;
 return jsonb_build_object('items',result,'snapshot',snap.token,'snapshot_at',snap.captured_at,'counts',public.notification_drawer_counts_v1());
end $$;
-- Exact triple, not timestamp alone: same-clock grouped updates increment event_count.
-- Read/view updates do not alter the identity. Notifications and delivery history are never deleted.
create function public.notification_drawer_dismiss_v1(p_id uuid default null,p_version timestamptz default null,p_event_count integer default null,p_snapshot uuid default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid:=auth.uid();version_ids uuid[];version_times timestamptz[];version_events integer[];
 ack_ids uuid[];ack_times timestamptz[];ack_events integer[];changed integer;
begin
 if actor is null or not coalesce(private.member_prop_lay_session_live(),false) then raise exception 'Session unavailable' using errcode='42501';end if;
 if p_snapshot is not null and p_id is null and p_version is null and p_event_count is null then
  select s.ids,s.versions,s.event_counts into version_ids,version_times,version_events from private.notification_drawer_snapshot_v1 s
   where s.token=p_snapshot and s.recipient_id=actor and s.captured_at>=statement_timestamp()-interval '10 minutes';
  if not found then raise exception 'Notification snapshot expired';end if;
 elsif p_snapshot is null and p_id is not null and p_version is not null and p_event_count>0 then
  version_ids:=array[p_id];version_times:=array[p_version];version_events:=array[p_event_count];
 else raise exception 'Invalid dismissal';end if;
 with affected as (
  update public.notifications n set read_at=coalesce(n.read_at,statement_timestamp()),viewed_at=coalesce(n.viewed_at,statement_timestamp())
  from unnest(version_ids,version_times,version_events) as v(id,version,events)
  where n.recipient_id=actor and n.id=v.id and n.updated_at=v.version and n.event_count=v.events
   and not exists(select 1 from private.notification_dismiss_v1 d where d.recipient_id=actor and d.notification_id=n.id
    and d.version_at=n.updated_at and d.event_count=n.event_count)
  returning n.id,n.updated_at,n.event_count
 )
 select coalesce(array_agg(id order by id),'{}'::uuid[]),coalesce(array_agg(updated_at order by id),'{}'::timestamptz[]),
 coalesce(array_agg(event_count order by id),'{}'::integer[]) into ack_ids,ack_times,ack_events from affected;
 insert into private.notification_dismiss_v1(recipient_id,notification_id,version_at,event_count)
 select actor,id,version,events from unnest(ack_ids,ack_times,ack_events) as v(id,version,events) on conflict do nothing;
 get diagnostics changed=row_count;
 return jsonb_build_object('dismissed',changed,'counts',public.notification_drawer_counts_v1());
end $$;
revoke all on function public.notification_drawer_counts_v1(),public.notification_drawer_page_v1(uuid,timestamptz,uuid),public.notification_drawer_dismiss_v1(uuid,timestamptz,integer,uuid) from public,anon,authenticated;
grant execute on function public.notification_drawer_counts_v1(),public.notification_drawer_page_v1(uuid,timestamptz,uuid),public.notification_drawer_dismiss_v1(uuid,timestamptz,integer,uuid) to authenticated;
commit;
