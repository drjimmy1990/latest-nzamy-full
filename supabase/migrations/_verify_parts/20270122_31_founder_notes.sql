-- >>> verify:founder_notes (owner v10, A 2.16 + 2.27 / R30 Q7: «قناة ملاحظات المؤسسين»)
-- Run 20270122_31 any time after 20270119_10. Before it: f, f. After it: t, t. Read-only.
-- («uid()», not «auth.uid()»: production has auth on the search_path, and the policy prints without it.)
select 'founder_notes: both tables have RLS, a session may only read, and the single policy of each is a read of the owner''s own rows (run 20270122_31)' as check,
       (select pg_catalog.count(*) = 2
               and coalesce(pg_catalog.bool_and(c.relrowsecurity
                        and not pg_catalog.has_table_privilege('anon', c.oid, 'SELECT')
                        and pg_catalog.has_table_privilege('authenticated', c.oid, 'SELECT')
                        and not pg_catalog.has_table_privilege('authenticated', c.oid, 'INSERT, UPDATE, DELETE')
                        and (select pg_catalog.count(*) = 1 and pg_catalog.bool_and(p.polcmd = 'r' and pg_catalog.pg_get_expr(p.polqual, p.polrelid) like '%uid()%')
                               from pg_catalog.pg_policy p where p.polrelid = c.oid)), false)
          from pg_catalog.pg_class c
         where c.oid in (to_regclass('public.founder_notes'), to_regclass('public.founder_note_replies'))) as ok
union all
select 'founder_notes: founder_note_add and founder_note_reply are security definer with an empty search_path, service role only (run 20270122_31)',
       (select pg_catalog.count(*) = 2
               and coalesce(pg_catalog.bool_and(p.prosecdef and 'search_path=""' = any (p.proconfig)
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE')), false)
          from pg_catalog.pg_proc p
         where p.oid in (to_regprocedure('public.founder_note_add(uuid,text)'), to_regprocedure('public.founder_note_reply(uuid,text)')));
-- <<< verify:founder_notes
