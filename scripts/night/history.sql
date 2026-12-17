-- One read-only statement. Operator export, never an installed function.
-- Keep the reviewed day list bounded. No raw commands, errors, bodies or identities.
with days(slate) as (values(date '2026-11-11'),(date '2026-11-12'),(date '2026-11-22')),
slots as (
 select slate, slate::timestamp at time zone 'America/New_York' lo,
        (slate+1)::timestamp at time zone 'America/New_York' hi,
        (slate+time '15:35') at time zone 'UTC' deadline
 from days
)
select jsonb_build_object(
 'slate',s.slate,'job',j.jobname,'jobId',j.jobid::text,
 'checkedAt',statement_timestamp(),
 'schedule',jsonb_build_object('expression',j.schedule,'active',j.active,
     'timezone',current_setting('cron.timezone',true)),
 'runs',r.rows,'attemptCount',r.n,
 'scheduleFeedAt',(select case when f.status='ok' and
   to_char(s.slate,'YYYYMMDD') between replace(f.details->'dates'->>0,'-','')
    and replace(f.details->'dates'->>1,'-','') then f.created_at end
   from public.feed_runs f where f.provider='ESPN NBA'
    and f.created_at between s.deadline-interval '30 minutes' and s.deadline
   order by f.created_at desc,f.id desc limit 1),
 'eligibleGames',(select count(*) from public.nba_games g
    where g.season_type=2 and g.tipoff>=s.lo and g.tipoff<s.hi),
 'journal',case when t.day is not null then jsonb_build_object('slate',t.day,
   'status',t.status,'observedAt',t.updated_at,
   'postId',encode(sha256(convert_to(t.post_id::text,'UTF8')),'hex'),
   'skipReason',case when t.status='SKIPPED' then case when t.detail=
    'No player on today''s teams has 3 games with recorded attempts'
    then 'insufficient_player_history' else 'unexplained' end end,
   'skipPublisherVerified',case when t.status='SKIPPED' then
    coalesce(private.is_dealer_publisher(a.user_id),false) end) end,
 'posts',p.rows,'postCount',p.n,
 'scan',case when p.n<=32 and r.n<=32 and a.user_id is not null
     and private.is_dealer_publisher(a.user_id) then 'retained' else 'incomplete' end
) as snapshot
from slots s
left join cron.job j on j.jobname='nba-threes-post'
left join private.nba_threes_posts t on t.day=s.slate
left join private.zone_automation a on a.name='nba_threes'
cross join lateral (
 select coalesce(jsonb_agg(to_jsonb(x) order by x."startedAt",x."attemptId"),'[]') rows,count(*) n
 from (select d.runid::text "attemptId",d.start_time "startedAt",d.end_time "completedAt",d.status
  from cron.job_run_details d where d.jobid=j.jobid and d.start_time>=s.lo and d.start_time<s.hi
  order by d.start_time,d.runid limit 33) x
) r
cross join lateral (
 select coalesce(jsonb_agg(to_jsonb(x) order by x."publishedAt",x.id),'[]') rows,count(*) n
 from (select encode(sha256(convert_to(c.id::text,'UTF8')),'hex') id,c.created_at "publishedAt",
   coalesce(c.user_id=a.user_id and private.is_dealer_publisher(c.user_id),false) dealer,
   coalesce(c.card='nba-threes:'||s.slate and c.sport='nba' and c.kind='talk'
     and c.legs='[]'::jsonb and c.stake is null and c.photo_path is null
     and c.title='3-point volume · '||trim(to_char(s.slate,'Dy Mon FMDD'))
     and c.body like '%Most 3s attempted per game%'
     and c.body like '%Most 3s made per game%'
     and c.body like '%Research only, not picks. Box scores: ESPN.',false) "contentMatches"
   from public.community_posts c where c.id=t.post_id or c.card='nba-threes:'||s.slate
   order by c.created_at,c.id limit 33) x
) p
order by s.slate;
