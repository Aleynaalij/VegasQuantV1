-- REVIEW ONLY: proposed schema for pregame withdrawals. Never run in production
-- without separate migration review/approval. No publication or notification writes.
begin;
create table public.nfl_research_withdrawals (
  leg_key text primary key,
  release_id uuid not null references public.candidate_releases(id),
  game_id uuid not null references public.games(id),
  reason text not null check (length(btrim(reason)) between 10 and 500),
  withdrawn_at timestamptz not null default clock_timestamp()
);
alter table public.nfl_research_withdrawals enable row level security;
revoke all on public.nfl_research_withdrawals from public, anon, authenticated, service_role;
grant select on public.nfl_research_withdrawals to authenticated, service_role;
create policy read_visible_research_withdrawal on public.nfl_research_withdrawals
 for select to authenticated using (
  (select private.age_member_allowed()) and exists (
   select 1 from public.candidate_releases r where r.id = nfl_research_withdrawals.release_id
  )
 );
create trigger immutable_nfl_research_withdrawals before update or delete
 on public.nfl_research_withdrawals for each row execute function private.immutable();

-- Only a server-origin postgres session can withdraw; the exact original leg must
-- be gate-journaled research on the requested upcoming NFL game, not an official pick.
create function private.validate_nfl_research_withdrawal() returns trigger
 language plpgsql set search_path='' as $$
begin
 if current_user <> 'postgres' or session_user <> 'postgres' then
  raise exception 'Server-origin postgres session required';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('nfl-research-withdrawal:' || new.leg_key, 0));
 if not exists (
  select 1 from public.published_legs p
  join public.games g on g.id=p.game_id
  join public.candidate_releases r on r.id=p.release_id
  where p.leg_key=new.leg_key and p.release_id=new.release_id
    and p.game_id=new.game_id and p.kind='RESEARCH'
    and private.is_research_release(r.candidates)
    and exists (select 1 from private.nfl_selection_gate_decisions d
      where d.entity='research_board' and d.entity_id=r.id and d.accepted)
    and lower(g.sport)='nfl' and not g.kickoff_tbd
    and g.kickoff>clock_timestamp() and p.expires_at>clock_timestamp()
    and p.result is null
 ) then raise exception 'Only active, gate-accepted NFL research may be withdrawn'; end if;
 new.withdrawn_at := clock_timestamp();
 return new;
end $$;
revoke all on function private.validate_nfl_research_withdrawal() from public, anon, authenticated, service_role;
create trigger validate_nfl_research_withdrawal before insert on public.nfl_research_withdrawals
 for each row execute function private.validate_nfl_research_withdrawal();

-- Keep the original columns, source records, records/history readers and leg identities.
-- Append status only; the invoker still needs the same base-table RLS.
do $$
declare v text;
begin
 select pg_get_viewdef('public.published_legs'::regclass,true) into v;
 execute 'create or replace view public.published_legs with (security_invoker=true) as '
  || 'select p.*, w.withdrawn_at as research_withdrawn_at, w.reason as research_withdrawal_reason from ('
  || regexp_replace(v,';[[:space:]]*$','')
  || ') p left join public.nfl_research_withdrawals w on w.leg_key=p.leg_key and p.kind=''RESEARCH''';
end $$;

-- Check withdrawn legs on the authoritative insert path as well as the UI.
-- Existing tails/cards are retained, with all previous age and publication checks.
create function private.reject_withdrawn_research_action() returns trigger
 language plpgsql set search_path='' as $$
declare keys text[]; k text;
begin
 if tg_table_name='leg_tails' then keys:=array[new.leg_key];
 else keys:=new.leg_keys; end if;
 for k in select distinct x from unnest(keys) x order by x loop
  perform pg_advisory_xact_lock(hashtextextended('nfl-research-withdrawal:' || k, 0));
  if exists(select 1 from public.nfl_research_withdrawals w where w.leg_key=k) then
   raise exception 'A selected research leg has been withdrawn';
  end if;
 end loop;
 return new;
end $$;
revoke all on function private.reject_withdrawn_research_action() from public, anon, authenticated, service_role;
create trigger reject_withdrawn_research_tail before insert on public.leg_tails
 for each row execute function private.reject_withdrawn_research_action();
create trigger reject_withdrawn_research_parlay before insert on public.member_parlays
 for each row execute function private.reject_withdrawn_research_action();
commit;
