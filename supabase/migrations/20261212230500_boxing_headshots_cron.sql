-- Boxing headshot lookups every 15 minutes (up to 15 fighters a run; Wikidata and Commons only).
-- Production only: the job calls the production function URL with the feed token from the vault.
select cron.schedule('boxing-headshots','4,19,34,49 * * * *',$job$
 select net.http_post(url:='https://uowearboulykfcwnuirn.supabase.co/functions/v1/boxing-headshots',headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='vq_source_sync_token')),body:='{}'::jsonb,timeout_milliseconds:=55000);
$job$);
