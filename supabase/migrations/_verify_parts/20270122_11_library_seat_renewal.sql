-- verify r33_seat_renewal (20270122_11): read-only. Every line must be t.
select '20270122_11 the four seat renewal functions are service role only with an empty search_path' as check,
       (select count(*) = 4 and bool_and(p.prosecdef and p.proconfig @> array['search_path=""']
                 and has_function_privilege('service_role', p.oid, 'EXECUTE')
                 and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                 and not has_function_privilege('anon', p.oid, 'EXECUTE'))
          from pg_catalog.pg_proc p
         where p.oid in (to_regprocedure('public.library_seat_renewal_of(uuid)'), to_regprocedure('public.library_seat_renewals(text,uuid)'),
                         to_regprocedure('public.library_seat_reserve(uuid)'),
                         to_regprocedure('public.library_seat_fulfil(uuid,integer,text,timestamp with time zone,timestamp with time zone,integer)'))) as ok
union all
select '20270122_11 one open renewal per library seat',
       exists (select 1 from pg_catalog.pg_indexes i where i.schemaname = 'public' and i.indexname = 'library_seats_renews_key'
                 and i.indexdef like 'CREATE UNIQUE INDEX%renews_seat_id%closed_at IS NULL%')
union all
select '20270122_11 checkout and fulfilment know a renewal (run it again after 20270119_60)',
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.library_seat_reserve(uuid)')), 'not_renewable') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.library_seat_fulfil(uuid,integer,text,timestamp with time zone,timestamp with time zone,integer)')), 'v_renews') > 0), false);
