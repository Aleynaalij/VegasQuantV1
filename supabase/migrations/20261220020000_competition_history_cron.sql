begin;
-- The per-minute history job only called competition-sync when a day had never been checked (or at
-- minute 5 of every third hour), so the box-stats backfill (20261220010000) moved 30 days every
-- three hours. It now also runs while a saved day still lacks "stats" and is not waiting on a
-- retry. Once every stored game carries stats, the job is back to its old cadence by itself.
select cron.schedule('competition-history-days','* * * * *',$job$
 select net.http_post(url:='https://uowearboulykfcwnuirn.supabase.co/functions/v1/competition-sync',headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='vq_source_sync_token')),body:='{}'::jsonb,timeout_milliseconds:=100000)
 where exists(select 1 from private.competition_days where checked_at is null and attempts<3 and retry_at<=now())
  or exists(select 1 from private.competition_days where checked_at is not null and attempts<3 and retry_at<=now() and jsonb_typeof(games)='array' and exists(select from jsonb_array_elements(games) g where not g ? 'stats'))
  or extract(minute from now())=5 and extract(hour from now())::int%3=0;
$job$);
commit;
