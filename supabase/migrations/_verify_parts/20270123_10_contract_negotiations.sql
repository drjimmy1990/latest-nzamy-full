-- >>> verify:contract_negotiations (owner v10, contracts.html «مفاوض العقود»)
-- Run 20270123_10 any time after 20261202_40. Before it: f, f. After it: t, t. Read-only.
select 'contract_negotiations: the table exists with RLS on and no policy, service role only, and its rows go with the account (run 20270123_10)' as check,
       coalesce((select c.relrowsecurity
                        and not pg_catalog.has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
                        and not pg_catalog.has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
                        and pg_catalog.has_table_privilege('service_role', c.oid, 'UPDATE')
                        and not exists (select 1 from pg_catalog.pg_policy p where p.polrelid = c.oid)
                        and exists (select 1 from pg_catalog.pg_constraint k where k.conrelid = c.oid and k.contype = 'f'
                                     and k.confrelid = to_regclass('auth.users') and k.confdeltype = 'c')
                   from pg_catalog.pg_class c where c.oid = to_regclass('public.contract_negotiations')), false) as ok
union all
select 'contract_negotiations: the clean-up of old runs also removes a negotiation untouched for as long, service role only (run 20270123_10; again after any re-run of 20261202_40)',
       coalesce((select p.prosecdef and 'search_path=""' = any (p.proconfig)
                        and pg_catalog.strpos(p.prosrc, 'delete from public.contract_negotiations') > 0
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.ai_runs_retention()')), false);
-- <<< verify:contract_negotiations
