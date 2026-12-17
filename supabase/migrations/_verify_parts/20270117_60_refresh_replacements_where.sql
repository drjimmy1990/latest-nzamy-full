-- >>> verify:refresh_replacements_where (the graph watchdog's replacement refresh runs on the REST path)
-- Run 20270117_60 any time. Before it: f. After it: t. A later re-run of 20261118_10 puts the old body back: f again.
select 'refresh_replacements_where: graph_rag_refresh_replacements deletes with a WHERE (safeupdate refuses it otherwise); empty search_path, service role only (run 20270117_60)' as check,
       coalesce((select pg_catalog.strpos(p.prosrc, 'delete from library_graph.replacement_pairs where true;') > 0
                        and pg_catalog.strpos(p.prosrc, 'delete from library_graph.replacement_pairs;') = 0
                        and 'search_path=""' = any (p.proconfig)
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.graph_rag_refresh_replacements()')), false) as ok;
-- <<< verify:refresh_replacements_where
