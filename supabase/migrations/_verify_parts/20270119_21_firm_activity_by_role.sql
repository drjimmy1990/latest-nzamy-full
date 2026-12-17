-- verify:firm_activity_by_role (owner v9, rule ح٨). Read-only. Before 20270119_21: f. After it: t.
-- Docker: supabase/tests/rls/r30c_firm_activity_by_role.test.sql
select 'firm_activity_by_role: the details of a firm''s log follow the reader''s role (run 20270119_21)' as check,
       exists (select 1 from pg_catalog.pg_policies
                where schemaname = 'public' and tablename = 'activity_events' and permissive = 'RESTRICTIVE'
                  and policyname = 'firm activity: details by role' and cmd = 'SELECT')
       and coalesce((select p.prosecdef and 'search_path=""' = any (p.proconfig)
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.firm_activity_detail(uuid, uuid, uuid, text)')), false) as ok;
