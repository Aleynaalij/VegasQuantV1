-- Review artifact only for kzmbmrcgibbjttvdlrjb. Never include in app migrations.
-- Run once after verifying the three dashboard-created IDs against the owner record.
begin;
create schema nba_lab;
revoke all on schema nba_lab from public, anon, authenticated, service_role;
create table nba_lab.roster (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique not null,
  designation text unique not null check (designation in ('owner','reviewer','member'))
);
alter table nba_lab.roster enable row level security;
revoke all on nba_lab.roster from public, anon, authenticated, service_role;
insert into nba_lab.roster
select id,email,split_part(email,'@',1) from auth.users
where email in ('owner@nba-guard.invalid','member@nba-guard.invalid','reviewer@nba-guard.invalid')
and not is_anonymous and phone is null and email_confirmed_at is not null and deleted_at is null;
do $$
begin
 if (select count(*) from auth.users) <> 3 or (select count(*) from nba_lab.roster) <> 3
 then raise exception 'Unreviewed lab inventory'; end if;
end $$;

-- Keep auth tables private. Only the current caller can be tested.
create function nba_lab.check_session() returns boolean
language sql stable security definer set search_path = '' as $$
 select auth.uid() is not null
 and coalesce(auth.jwt()->>'aal','')='aal2'
 and (select count(*) from auth.users)=3
 and (select count(*) from nba_lab.roster)=3
 and not exists (
   select from auth.users u left join nba_lab.roster r on r.id=u.id
   where r.id is null or u.email is distinct from r.email or u.deleted_at is not null
    or u.is_anonymous is not false or u.phone is not null
 )
 and exists (
   select from nba_lab.roster r
   join auth.users u on u.id=r.id
   join auth.sessions s on s.user_id=r.id
   join auth.mfa_factors f on f.id=s.factor_id and f.user_id=r.id
   where r.id=auth.uid() and r.designation='owner' and r.email='owner@nba-guard.invalid'
     and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())
     and s.id::text=auth.jwt()->>'session_id' and s.aal::text='aal2'
     and (s.not_after is null or s.not_after>now())
     and f.factor_type::text='totp' and f.status::text='verified'
 );
$$;
create function public.nba_guard_access() returns boolean
language sql stable security invoker set search_path='' as $$
 select nba_lab.check_session();
$$;
revoke all on function nba_lab.check_session(),public.nba_guard_access() from public,anon,service_role,authenticated;
grant usage on schema nba_lab to authenticated;
grant execute on function nba_lab.check_session(),public.nba_guard_access() to authenticated;
commit;
