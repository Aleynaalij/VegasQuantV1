-- Boxing fighter lookups and profile refreshes every 15 minutes (Wikidata, Wikipedia and Commons
-- only, one request at a time). Production only: the job calls the production function URL with
-- the feed token from the vault.
select cron.schedule('boxing-fighters','4,19,34,49 * * * *',$job$
 select net.http_post(url:='https://uowearboulykfcwnuirn.supabase.co/functions/v1/boxing-fighters',headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='vq_source_sync_token')),body:='{}'::jsonb,timeout_milliseconds:=55000);
$job$);
