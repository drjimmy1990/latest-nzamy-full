-- verify:member_rows_space (owner v10, 19 Dec 2026, R30 Q17). Read-only. Before 20270122_41: f. After it: t.
-- A later re-run of 20270121_30 puts the older bodies back: f again — run 20270122_41 again.
-- Docker: supabase/tests/rls/r33d_member_rows_space.test.sql
select 'member_rows_space: a private row takes the office''s firm only with the office''s case, and a removed firm leaves its cards (run 20270122_41)' as check,
       coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                        and pg_catalog.strpos(p.prosrc, 'private_row_office_space') > 0
                        and pg_catalog.strpos(p.prosrc, 'c.id = v_contract and c.firm_id is null') > 0
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.private_case_row_no_firm()')), false)
       and (select count(*) = 1 from pg_catalog.pg_trigger g
             where g.tgrelid = to_regclass('public.deadlines') and g.tgname = 'trg_05_private_case_row' and g.tgenabled in ('O', 'A')
               and g.tgfoid = to_regprocedure('public.private_case_row_no_firm()') and g.tgtype = 23
               and (select pg_catalog.array_agg(a.attname::text order by a.attname) from pg_catalog.pg_attribute a
                     where a.attrelid = g.tgrelid and a.attnum = any (g.tgattr::int2[])) = array['case_request_id', 'contract_id', 'firm_id'])
       and coalesce((select p.prosecdef
                        and pg_catalog.strpos(p.prosrc, 'f.id = (v_old ->> ''firm_id'')::uuid') > 0
                        and pg_catalog.strpos(p.prosrc, 'office_scope_capped(v_user, v_firm)') > 0
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.solo_lawyer_client_cap()')), false) as ok;
