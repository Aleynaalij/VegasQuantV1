-- Home headlines link to the game they are about, not the sport desk (audit, Dec 12: carousel
-- headlines opened /nba, /nhl or /ncaab). The room link is built when Home reads the headlines, from
-- the stored game_id, so headlines already approved change too. A headline with no game, or whose
-- game has no slug, keeps its stored link.
create or replace function public.home_headlines() returns jsonb language sql stable security definer
set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'kind', h.kind, 'sport', h.sport,
    'headline', h.headline, 'dek', h.dek, 'player', h.player, 'athlete_id', h.athlete_id,
    'team_abbr', h.team_abbr, 'opp_abbr', h.opp_abbr,
    'link', coalesce(
      case when h.sport = 'nba' and n.slug ~ '^[a-z0-9-]{1,80}$' then '/nba/games/' || n.slug end,
      case when h.sport in ('nhl', 'ncaab') and g.slug ~ '^[a-z0-9-]{1,80}$'
        then '/' || h.sport || '/games/' || g.slug end,
      -- Soccer rows in sports_games are the Premier League's.
      case when h.sport = 'soccer' and g.provider_id ~ '^\d{6,12}$'
        then '/soccer/matches/eng.1/' || g.provider_id end,
      h.link),
    'source_url', h.source_url,
    'team_id', h.facts->>'team_id', 'opp_id', h.facts->>'opp_id', 'event_at', h.event_at)
    order by h.rank desc, h.reviewed_at desc), '[]'::jsonb)
  from (select * from private.home_headlines
    where status = 'approved' and publish_until > now()
    order by rank desc, reviewed_at desc limit 6) h
    left join public.nba_games n on h.sport = 'nba' and n.id = h.game_id
    left join public.sports_games g on h.sport in ('nhl', 'ncaab', 'soccer') and g.id = h.game_id
$$;
revoke all on function public.home_headlines() from public;
grant execute on function public.home_headlines() to anon, authenticated;
