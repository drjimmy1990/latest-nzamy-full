-- verify:firm_deadlines_and_court_roles (owner v9, rules ح٣ and ح٢٣). Read-only. Before 20270119_23: f. After it: t.
-- Docker: supabase/tests/rls/r30c_firm_deadlines_and_court_roles.test.sql
select 'firm_deadlines_and_court_roles: no-case deadlines to their owner and managers, closing named and limited, court rows by firm role (run 20270119_23)' as check,
       exists (select 1 from pg_catalog.pg_policies where schemaname = 'public' and tablename = 'deadlines'
                  and policyname = 'firm deadline: no-case rows' and permissive = 'RESTRICTIVE' and cmd = 'SELECT')
       and (select count(*) = 6 from pg_catalog.pg_policies where schemaname = 'public' and permissive = 'RESTRICTIVE'
                  and tablename in ('hearings', 'case_stages', 'deadlines') and policyname like 'firm court rows by role (%')
       and exists (select 1 from pg_catalog.pg_trigger where tgrelid = 'public.deadlines'::regclass
                  and tgname = 'trg_10_firm_deadline_status' and not tgisinternal and tgenabled = 'O')
       and coalesce((select not p.prosecdef and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.my_deadlines()')), false) as ok;
