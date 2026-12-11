insert into public.sports_book_quotes(game_id,book,market,observed_at,payload,fingerprint)
select game_id,book,market,now(),jsonb_set(payload,'{outcomes}','[]'::jsonb),'withdrawn'
from public.sports_book_quotes where fingerprint='Sample Striker';
