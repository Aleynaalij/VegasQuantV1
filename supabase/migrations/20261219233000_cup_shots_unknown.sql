begin;
-- Shots on target that cannot be right are unknown, never zero (Dec 19). ESPN posts zeros for every
-- player in some lower-tier FA Cup games, even ones with several goals. Every goal a player scores
-- is a shot on target, so a club whose players' shots on target add up to fewer than their goals
-- has no real shot data: its players' shots become null. The parser applies the same rule to new
-- reports (soccer-paper/appearances.ts); this corrects the ones already stored.
with clubs as (
 select a.league,a.event,p->>'club' club
 from private.competition_appearances a cross join lateral jsonb_array_elements(a.players) p
 where a.players is not null
 group by 1,2,3
 having sum(coalesce((p->>'shots')::int,0)) < sum(coalesce((p->>'goals')::int,0))
),
bad as (select league,event,array_agg(club) clubs from clubs group by 1,2)
update private.competition_appearances a set players=(
 select jsonb_agg(case when e.p->>'club'=any(bad.clubs) then jsonb_set(e.p,'{shots}','null'::jsonb) else e.p end
  order by e.ord)
 from jsonb_array_elements(a.players) with ordinality e(p,ord)
)
from bad where a.league=bad.league and a.event=bad.event;
commit;
