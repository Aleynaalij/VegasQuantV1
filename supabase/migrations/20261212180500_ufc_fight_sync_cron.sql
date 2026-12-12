-- Refresh UFC lines every 20 minutes. fight-sync returns at once (no PropLine call) unless a bout
-- starts in the next seven days, so only fight weeks spend credits. Production only: the job calls
-- the production function URL with the feed token from the vault.
select cron.schedule('ufc-fight-lines','4,24,44 * * * *',$job$
 select net.http_post(url:='https://uowearboulykfcwnuirn.supabase.co/functions/v1/fight-sync',headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='vq_source_sync_token')),body:='{}'::jsonb,timeout_milliseconds:=60000);
$job$);
