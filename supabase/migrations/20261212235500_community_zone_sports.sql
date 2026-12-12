-- Expand only the list of valid sport tags for Zone posts.
-- Existing feed/poll readers and row security remain in force.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '20s';
alter table public.community_posts
  drop constraint community_posts_sport_check,
  add constraint community_posts_sport_check
    check (sport in ('nfl', 'nba', 'nhl', 'ncaab', 'soccer', 'ufc', 'boxing'));
commit;
