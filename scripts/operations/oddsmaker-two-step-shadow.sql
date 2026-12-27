-- Review-only two-step one-event pilot. Install after protected-shadow-runner.sql.
-- No approval, key, role login, source request or live migration is created.
begin;
create table private.oddsmaker_two_step_pilots(
 id uuid primary key,baseline_approval_id uuid unique not null references private.oddsmaker_shadow_approvals,
 expires_at timestamptz not null,created_at timestamptz not null default clock_timestamp(),
 check(expires_at>created_at and expires_at<=created_at+interval '30 minutes')
);
create table private.oddsmaker_two_step_baseline_receipts(
 pilot_id uuid primary key references private.oddsmaker_two_step_pilots,
 raw_sha256 text not null check(raw_sha256~'^[a-f0-9]{64}$'),
 matched boolean not null check(matched),retained_at timestamptz not null default clock_timestamp()
);
create table private.oddsmaker_two_step_rechecks(
 pilot_id uuid primary key references private.oddsmaker_two_step_baseline_receipts,
 approval_id uuid unique not null references private.oddsmaker_shadow_approvals
);
do $$
declare tab text;
begin
 foreach tab in array array['oddsmaker_two_step_pilots','oddsmaker_two_step_baseline_receipts','oddsmaker_two_step_rechecks'] loop
 execute format('create trigger immutable before update or delete on private.%I for each row execute function private.oddsmaker_intake_immutable()',tab);
 execute format('create trigger no_erase before truncate on private.%I for each statement execute function private.oddsmaker_intake_immutable()',tab);
 execute format('revoke all on private.%I from public,anon,authenticated,service_role,vq_oddsmaker_shadow_operator,vq_oddsmaker_shadow_observer,vq_oddsmaker_intake_producer,vq_oddsmaker_intake_reader,vq_oddsmaker_intake_auditor,vq_oddsmaker_verifier,vq_oddsmaker_nfl_verifier',tab);
 end loop;
end $$;
create function private.oddsmaker_two_step_one_leaf(s jsonb) returns boolean language sql immutable set search_path='' as $$
select jsonb_typeof(s)='array' and jsonb_array_length(s)=1 and s->0->>'credits'='1'
 and jsonb_typeof(s->0->'candidates')='array' and jsonb_array_length(s->0->'candidates')=1
$$;
create function private.oddsmaker_two_step_preflight(pid uuid,aid uuid,stage text,source_hash text) returns boolean
language plpgsql security definer set search_path='' as $$
declare p private.oddsmaker_two_step_pilots;b private.oddsmaker_shadow_approvals;a private.oddsmaker_shadow_approvals;rec private.oddsmaker_two_step_baseline_receipts;
begin
 select * into p from private.oddsmaker_two_step_pilots where id=pid;
 if not found or p.expires_at<=clock_timestamp() then return false;end if;
 select * into b from private.oddsmaker_shadow_approvals where id=p.baseline_approval_id;
 select * into a from private.oddsmaker_shadow_approvals where id=aid;
 if not found or not private.oddsmaker_two_step_one_leaf(b.scope) or not private.oddsmaker_two_step_one_leaf(a.scope)
 or a.execution<>b.execution or a.expires_at>p.expires_at or coalesce(source_hash,'')!~'^[a-f0-9]{64}$' then return false;end if;
 if stage='BASELINE' then return aid=p.baseline_approval_id and b.scope#>>'{0,candidates,0,normalizedObservationHash}'=source_hash and not ((b.scope#>'{0,candidates,0}')?'originalReceiptHash');end if;
 if stage<>'RECHECK' or aid=p.baseline_approval_id then return false;end if;
 select * into rec from private.oddsmaker_two_step_baseline_receipts where pilot_id=pid;
 return found and rec.raw_sha256=source_hash and rec.matched and exists(select 1 from private.oddsmaker_two_step_rechecks r where r.pilot_id=pid and r.approval_id=aid)
 and exists(select 1 from private.oddsmaker_shadow_reservations r where r.approval_id=p.baseline_approval_id and r.ordinal=0 and r.credits=1)
 and a.scope#>>'{0,candidates,0,originalReceiptHash}'=source_hash and not ((a.scope#>'{0,candidates,0}')?'normalizedObservationHash')
 and ((a.scope->0)-'candidates')=((b.scope->0)-'candidates')
 and ((a.scope#>'{0,candidates,0}')-'originalReceiptHash')=((b.scope#>'{0,candidates,0}')-'normalizedObservationHash');
end $$;
-- GLOBAL reservation enforcement, including direct SQL callers. Existing synthetic
-- standalone fixture approvals retain compatibility; REAL never bypasses pair.
create function private.oddsmaker_two_step_reservation_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare p private.oddsmaker_two_step_pilots; a private.oddsmaker_shadow_approvals; stage text; source_hash text; total bigint;
begin
 select * into a from private.oddsmaker_shadow_approvals where id=new.approval_id;
 select q.* into p from private.oddsmaker_two_step_pilots q where q.baseline_approval_id=new.approval_id or exists(select 1 from private.oddsmaker_two_step_rechecks r where r.pilot_id=q.id and r.approval_id=new.approval_id) for update;
 if (select count(*) from private.oddsmaker_two_step_pilots q where q.baseline_approval_id=new.approval_id or exists(select 1 from private.oddsmaker_two_step_rechecks x where x.pilot_id=q.id and x.approval_id=new.approval_id))>1 then raise exception 'ODDSMAKER_TWO_STEP_AMBIGUOUS';end if;
 if p.id is null then
  if a.execution='REAL' then raise exception 'ODDSMAKER_TWO_STEP_REQUIRED';end if;return new;
 end if;
 stage:=case when p.baseline_approval_id=new.approval_id then 'BASELINE' else 'RECHECK' end;
 source_hash:=case when stage='BASELINE' then a.scope#>>'{0,candidates,0,normalizedObservationHash}' else a.scope#>>'{0,candidates,0,originalReceiptHash}' end;
 if new.ordinal<>0 or new.credits<>1 or not coalesce(private.oddsmaker_two_step_preflight(p.id,new.approval_id,stage,source_hash),false) then raise exception 'ODDSMAKER_TWO_STEP_RESERVATION_SCOPE';end if;
 select coalesce(sum(r.credits),0) into total from private.oddsmaker_shadow_reservations r where r.approval_id=p.baseline_approval_id or r.approval_id=(select x.approval_id from private.oddsmaker_two_step_rechecks x where x.pilot_id=p.id);
 if total+new.credits>2 then raise exception 'ODDSMAKER_TWO_STEP_CAP';end if;
 return new;
end $$;
create trigger two_step_budget before insert on private.oddsmaker_shadow_reservations for each row execute function private.oddsmaker_two_step_reservation_guard();
revoke all on function private.oddsmaker_two_step_one_leaf(jsonb),private.oddsmaker_two_step_preflight(uuid,uuid,text,text),private.oddsmaker_two_step_reservation_guard() from public,anon,authenticated,service_role,vq_oddsmaker_shadow_operator,vq_oddsmaker_shadow_observer;
grant execute on function private.oddsmaker_two_step_preflight(uuid,uuid,text,text) to vq_oddsmaker_shadow_operator,vq_oddsmaker_shadow_observer;
commit;
