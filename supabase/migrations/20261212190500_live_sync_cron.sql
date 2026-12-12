-- In-game lines every minute. live-sync asks PropLine only for sports with a game in progress on
-- ESPN, so quiet minutes cost no credits. Production only: the job calls the production function
-- URL with the feed token from the vault.
select cron.schedule('live-lines','* * * * *',$job$
 select net.http_post(url:='https://uowearboulykfcwnuirn.supabase.co/functions/v1/live-sync',headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='vq_source_sync_token')),body:='{}'::jsonb,timeout_milliseconds:=55000);
$job$);
