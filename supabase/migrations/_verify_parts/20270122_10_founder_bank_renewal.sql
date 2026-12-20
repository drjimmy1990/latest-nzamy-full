-- verify r33_founder_bank_renewal (20270122_10): read-only. Every line must be t.
select '20270122_10 founder_bank_renewal exists, definer, empty search_path' as check,
       coalesce((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p
                  where p.oid = to_regprocedure('public.founder_bank_renewal(uuid, uuid, integer, text, date, text, boolean)')), false) as ok
union all
select '20270122_10 founder_bank_renewal: service role only',
       to_regprocedure('public.founder_bank_renewal(uuid, uuid, integer, text, date, text, boolean)') is not null
       and not has_function_privilege('anon', 'public.founder_bank_renewal(uuid, uuid, integer, text, date, text, boolean)', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.founder_bank_renewal(uuid, uuid, integer, text, date, text, boolean)', 'EXECUTE')
       and has_function_privilege('service_role', 'public.founder_bank_renewal(uuid, uuid, integer, text, date, text, boolean)', 'EXECUTE')
union all
select '20270122_10 payment_orders accepts source bank_transfer and keeps the old sources',
       exists (select 1 from pg_constraint c where c.conrelid = 'public.payment_orders'::regclass and c.conname = 'payment_orders_source_check'
                 and pg_get_constraintdef(c.oid) like '%bank_transfer%' and pg_get_constraintdef(c.oid) like '%payment_link%'
                 and pg_get_constraintdef(c.oid) like '%checkout%' and pg_get_constraintdef(c.oid) like '%renewal%')
union all
select '20270122_10 a bank reference records one renewal only',
       exists (select 1 from pg_indexes i where i.schemaname = 'public' and i.indexname = 'payment_orders_bank_reference_key'
                 and i.indexdef like 'CREATE UNIQUE INDEX%bank_reference%')
union all
select '20270122_10 the renewal keeps the founder status through founder_sync_continuity',
       to_regprocedure('public.founder_bank_renewal(uuid, uuid, integer, text, date, text, boolean)') is not null
       and pg_get_functiondef(to_regprocedure('public.founder_bank_renewal(uuid, uuid, integer, text, date, text, boolean)')) like '%founder_sync_continuity%';
