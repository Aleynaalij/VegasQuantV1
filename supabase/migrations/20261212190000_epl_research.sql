-- Bounded final match statistics only. No XI, paper positions, prices or model output.
begin;
create function private.epl_results_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or private.has_membership() is not true
      or private.age_member_allowed() is not true then
    raise insufficient_privilege;
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_array(
    extract(epoch from kickoff)*1000, home, away, hg, ag, hs, as_, hst, ast, red
  ) order by kickoff,espn_id),'[]'::jsonb)
  from private.soccer_model_matches
  where kickoff >= now()-interval '1200 days' and kickoff < now()-interval '90 minutes');
end $$;
create function public.epl_results_v1() returns jsonb
language sql stable security invoker set search_path='' as $$select private.epl_results_v1()$$;
revoke all on function private.epl_results_v1(),public.epl_results_v1() from public,anon,authenticated,service_role;
grant execute on function private.epl_results_v1(),public.epl_results_v1() to authenticated;
commit;
