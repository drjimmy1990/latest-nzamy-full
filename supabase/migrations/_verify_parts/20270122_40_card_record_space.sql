-- verify:card_record_space (owner v10, 19 Dec 2026, R30 Q17). Read-only. Before 20270122_40: f. After it: t.
-- Docker: supabase/tests/rls/r33d_card_record_space.test.sql
select 'card_record_space: a case, a consultation, a contract and its parties name a client card of their own space (run 20270122_40)' as check,
       coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                        and pg_catalog.strpos(p.prosrc, 'v_space is distinct from v_firm') > 0
                        and pg_catalog.strpos(p.prosrc, 'can_access_case_row(v_owner, v_space)') > 0
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.card_record_space()')), false)
       -- before, for each row, on insert and update, of the card (and of a party's contract)
       and (select count(*) = 4 from pg_catalog.pg_trigger g
             where g.tgname = 'trg_06_card_record_space' and not g.tgisinternal and g.tgenabled in ('O', 'A')
               and g.tgfoid = to_regprocedure('public.card_record_space()') and g.tgtype = 23
               and g.tgrelid in (to_regclass('public.service_requests'), to_regclass('public.consultations'),
                                 to_regclass('public.contracts'), to_regclass('public.contract_parties'))
               and (select pg_catalog.array_agg(a.attname::text order by a.attname) from pg_catalog.pg_attribute a
                     where a.attrelid = g.tgrelid and a.attnum = any (g.tgattr::int2[]))
                   = case when g.tgrelid = to_regclass('public.contract_parties') then array['contract_id', 'lawyer_client_id'] else array['lawyer_client_id'] end) as ok;
