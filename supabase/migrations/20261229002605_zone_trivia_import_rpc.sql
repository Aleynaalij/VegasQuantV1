-- The trivia import edge function calls this with the service role; imports always land pending.
create function public.zone_trivia_import(p_rows jsonb) returns integer
language sql security invoker set search_path='' as $$ select private.zone_trivia_import(p_rows) $$;
revoke all on function public.zone_trivia_import(jsonb) from public, anon, authenticated;
grant execute on function public.zone_trivia_import(jsonb) to service_role;

-- Weekly, Monday 10:17 UTC (quiet hours). It fills the review queue only.
select cron.schedule('zone-trivia-import', '17 10 * * 1', $cron$
 select net.http_post(url:='https://uowearboulykfcwnuirn.supabase.co/functions/v1/zone-trivia-import',headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='vq_source_sync_token')),body:='{}'::jsonb,timeout_milliseconds:=55000);
$cron$);
