-- Isolated GoTrue/PostgREST local-only acceptance; retain actual auth.uid/jwt/session tables.
create schema if not exists private;
grant usage on schema private to anon,authenticated,service_role;
create table private.age_policy(singleton boolean primary key, enforced boolean, version text);
create table private.age_checks(user_id uuid,state text,policy_version text);
create table private.admin_users(user_id uuid primary key);
create function private.age_eligible(p_user uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.age_checks c,private.age_policy p where p.singleton and c.user_id=p_user and c.state='verified' and c.policy_version=p.version)
 or (not (select enforced from private.age_policy where singleton) and not exists(select 1 from private.age_checks c where c.user_id=p_user and c.state='underage'))
$$;
create function private.age_member_allowed() returns boolean language sql stable security definer set search_path='' as $$
 select private.age_eligible(auth.uid()) and (not (select enforced from private.age_policy where singleton) or exists(select 1 from auth.sessions where user_id=auth.uid() and id=(auth.jwt()->>'session_id')::uuid and (not_after is null or not_after>now())))
$$;
create function private.before_age_is_admin() returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(auth.jwt()->>'aal','aal1')='aal2' and exists(select 1 from private.admin_users where user_id=(select auth.uid()));
$$;
create function private.is_admin() returns boolean language plpgsql security definer set search_path='' as $$
 begin return private.age_member_allowed() and private.before_age_is_admin();end
$$;
revoke all on function private.age_eligible(uuid), private.age_member_allowed(), private.before_age_is_admin(),private.is_admin() from public;
grant execute on function private.age_member_allowed() to anon,authenticated;
grant execute on function private.is_admin() to authenticated;

insert into private.age_policy values (true,true,'current');
