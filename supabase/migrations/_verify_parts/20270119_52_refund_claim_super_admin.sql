-- read-only check for 20270119_52_refund_claim_super_admin.sql (label, ok)
select 'r30 M7 (owner v9 ح٢١): claim_payment_refund admits the super admin only; service role only, empty search_path (run 20270119_52)' as check,
       coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                        and p.prosrc like '%v_role is distinct from ''super_admin''%'
                        and p.prosrc not like '%in (''super_admin'', ''partner_ops'')%'
                        and has_function_privilege('service_role', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.claim_payment_refund(uuid,uuid,text)')), false) as ok;
