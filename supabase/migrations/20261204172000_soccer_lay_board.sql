begin;
create function public.current_soccer_lay_quotes()
returns table(quote_id uuid, game text, market text, player text, line numeric,
  over_price integer, under_price integer, observed_at timestamptz, kickoff timestamptz)
language sql stable security definer set search_path='' as $$
  select q.id, a.name||' @ '||h.name, q.market, p.name, q.line,
    q.over_price, q.under_price, q.observed_at, g.kickoff
  from public.soccer_quotes q
  join private.soccer_quote_batches b using(match_id,provider,book,market,observed_at)
  join public.soccer_matches g on g.id=q.match_id
  join public.soccer_teams h on h.id=g.home_team_id
  join public.soccer_teams a on a.id=g.away_team_id
  left join public.soccer_players p on p.id=q.player_id
  where (select auth.uid()) is not null and (select private.has_membership())
    and (select private.age_member_allowed())
    and g.status='scheduled' and g.kickoff>now()
    and q.provider='the-odds-api' and q.book='FanDuel'
    and q.observed_at between now()-interval '3 hours' and now()
  order by g.kickoff,q.match_id,q.market,q.player_id,q.line,q.id limit 250
$$;
revoke all on function public.current_soccer_lay_quotes() from public,anon,authenticated;
grant execute on function public.current_soccer_lay_quotes() to authenticated;
commit;
