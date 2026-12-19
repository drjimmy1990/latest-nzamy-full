-- read-only check for 20270121_41_restore_phone_not_banned.sql (label, ok)
select 'r32 D4 (owner v10): «فك الإيقاف وتوثيق الجوال معًا» refuses a permanently banned account; the team mark is still written; service role only, empty search_path (run 20270121_41)' as check,
       coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                        and pg_catalog.strpos(p.prosrc, 'public.account_bans') > 0
                        and pg_catalog.strpos(p.prosrc, '{"nezamy_team":true}') > 0
                        and has_function_privilege('service_role', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.team_control_change(uuid,uuid,text,jsonb)')), false) as ok;
