-- Only extend the two soccer reads. Preserve exact-price, membership, age and kickoff validation.
do $$
declare f regprocedure:='private.create_member_prop_lay(text,jsonb)'::regprocedure; d text;
begin
 if (select md5(prosrc) from pg_proc where oid=f) is distinct from '4b3b235e7cf005ee59007d192731f5a3' then raise exception 'Review changed Save'; end if;
 d:=pg_get_functiondef(f);
 d:=replace(d,$old$from public.sports_games h
    where h.id=gid and h.sport='soccer'$old$,$new$from (
    select id,start_time,payload,sport from public.sports_games where id=gid
    union all select id,start_time,payload,'soccer' from private.competition_games
    where id=gid and checked_at>now()-interval '24 hours'
   ) h
    where h.id=gid and h.sport='soccer'$new$);
 d:=replace(d,'from public.sports_book_quotes q',$new$from (
     select b.id,b.game_id,b.book,b.market,b.observed_at,b.payload from public.sports_book_quotes b where b.game_id=gid
     union all select c.id,c.id,v->>'book',v->>'market',(v->>'observed_at')::timestamptz,v
     from private.competition_games c cross join lateral jsonb_array_elements(c.props) v where c.id=gid
    ) q$new$);
 if position('private.competition_games c' in d)=0 or position('checked_at>now()' in d)=0 then raise exception 'Unexpected Save';end if;
 execute d;
end $$;
