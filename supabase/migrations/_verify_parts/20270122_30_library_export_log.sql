-- >>> verify:library_export_log (owner v10, B 5.5 / R30 Q22: copies, prints and downloads of the library)
-- Run 20270122_30 any time after 20261031_10. Before it: f, f. After it: t, t. Read-only.
select 'library_export_log: the table exists with RLS on and no policy, service role only, no column that could hold a text, and its rows go with the account (run 20270122_30)' as check,
       coalesce((select c.relrowsecurity
                        and not pg_catalog.has_table_privilege('anon', c.oid, 'SELECT')
                        and not pg_catalog.has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
                        and pg_catalog.has_table_privilege('service_role', c.oid, 'INSERT')
                        and not exists (select 1 from pg_catalog.pg_policy p where p.polrelid = c.oid)
                        and exists (select 1 from pg_catalog.pg_constraint k where k.conrelid = c.oid and k.contype = 'f'
                                     and k.confrelid = to_regclass('auth.users') and k.confdeltype = 'c')
                        and (select pg_catalog.array_agg(a.attname::text order by a.attname::text)
                               from pg_catalog.pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped)
                            = array['chars', 'first_at', 'hour', 'id', 'items', 'kind', 'last_at', 'ref', 'source', 'times', 'user_id']
                   from pg_catalog.pg_class c where c.oid = to_regclass('public.library_export_log')), false) as ok
union all
select 'library_export_log: library_export_record and library_export_top are security definer with an empty search_path, service role only (run 20270122_30)',
       (select pg_catalog.count(*) = 2
               and coalesce(pg_catalog.bool_and(p.prosecdef and 'search_path=""' = any (p.proconfig)
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE')), false)
          from pg_catalog.pg_proc p
         where p.oid in (to_regprocedure('public.library_export_record(uuid,text,text,text,integer,integer)'),
                         to_regprocedure('public.library_export_top(timestamptz,integer)')));
-- <<< verify:library_export_log
