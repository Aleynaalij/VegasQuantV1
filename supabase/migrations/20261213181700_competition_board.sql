begin;
create function public.competition_board(l text) returns jsonb language sql stable security definer set search_path='' as $$
 select case when auth.uid() is not null and private.has_membership() and private.age_member_allowed() then
 (select coalesce(jsonb_agg(public.competition_prices(l,g.event)),'[]') from private.competition_games g
 where g.league=l and g.start_time>now() and g.start_time<=now()+interval '7 days' and g.checked_at>now()-interval '24 hours') end
$$;
revoke all on function public.competition_board from public,anon;
grant execute on function public.competition_board to authenticated;
commit;
