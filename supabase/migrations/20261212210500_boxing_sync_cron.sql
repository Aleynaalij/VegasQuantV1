-- Boxing lines every minute. boxing-sync asks PropLine only on the pregame refresh minutes (:07,
-- :27, :47) or while a bout is due or in the ring, so quiet minutes cost no credits. Production
-- only: the job calls the production function URL with the feed token from the vault.
select cron.schedule('boxing-lines','* * * * *',$job$
 select net.http_post(url:='https://uowearboulykfcwnuirn.supabase.co/functions/v1/boxing-sync',headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='vq_source_sync_token')),body:='{}'::jsonb,timeout_milliseconds:=55000);
$job$);
