-- Enforce 24 hours starting at first approval; already-live headlines keep their cutoff.
-- No data rewrite, new permissions, feeds, or change to approved-source/game-room routing.
create or replace function public.headline_review(p_id uuid, p_action text, p_headline text default null, p_dek text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_headline_admin(); rec private.home_headlines;
begin
  if p_action not in ('approve', 'reject') then
    raise exception 'Unknown action' using errcode = '22023';
  end if;
  update private.home_headlines set
    status = case when p_action = 'approve' then 'approved' else 'rejected' end,
    headline = case when p_action = 'approve' and nullif(btrim(p_headline), '') is not null then btrim(p_headline) else headline end,
    dek = case when p_action = 'approve' and p_dek is not null then nullif(btrim(p_dek), '') else dek end,
    -- In this UPDATE all RHS values refer to the locked original row.
    -- Edits and pre-existing approvals keep their original cutoff.
    publish_until = case when p_action = 'approve' and status = 'draft'
      then now() + interval '24 hours' else publish_until end,
    reviewed_by = uid, reviewed_at = now()
  where id = p_id and (p_action = 'reject' or (status in ('draft', 'approved') and publish_until > now()))
  returning * into rec;
  if rec.id is null then
    raise exception 'Headline not found, taken down, or past its window' using errcode = 'P0002';
  end if;
  return to_jsonb(rec) - 'created_by' - 'reviewed_by';
end $$;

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
    'source_url', h.source_url, 'publish_until', h.publish_until,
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
