-- >>> verify:activity_signals (owner package v9, OWN15-02: the activity label)
-- Run 20270119_31 any time after 20261215_60. Before it: f. After it: t. Read-only.
select 'activity_signals: account_activity_signals(uuid[]) exists, is read-only (stable), security definer with an empty search_path, service role only (run 20270119_31)' as check,
       coalesce((select p.prosecdef and p.provolatile = 's' and 'search_path=""' = any (p.proconfig)
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.account_activity_signals(uuid[])')), false) as ok;
-- <<< verify:activity_signals
