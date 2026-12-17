-- read-only check for 20270119_54_staff_permissions_role_check.sql (label, ok)
select 'r30 L3: staff_permissions_change also takes the role its lists were computed for; service role only, empty search_path (run 20270119_54)' as check,
       coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                        and p.prosrc like '%v_role is distinct from p_role%' and p.prosrc like '%for update%'
                        and has_function_privilege('service_role', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.staff_permissions_change(uuid,uuid,text,text[],text[],timestamptz,text)')), false) as ok;
