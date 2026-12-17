-- read-only checks for 20270119_51_staff_authenticator_reset.sql (label, ok)
select 'r30 M3: staff_authenticator_reset() is security definer, empty search_path, service role only' as check,
       coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                        and has_function_privilege('service_role', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.staff_authenticator_reset(uuid,uuid,text)')), false) as ok
union all
select 'r30 M3: is_admin() asks a team-marked account for a verified authenticator (run 20270119_51 again after any re-run of 20261127_50 / 20261230_10)',
       pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.is_admin()'::regprocedure), 'nezamy_team') > 0
       and pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.is_admin()'::regprocedure), 'staff_role = ''marketing''') > 0;
