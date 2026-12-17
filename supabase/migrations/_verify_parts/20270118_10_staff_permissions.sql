-- >>> verify:staff_permissions (owner package v9, OWN16-02: permissions per staff member)
-- Run 20270118_10 any time. Before it: f. After it: t. Needs 20261019_30 (platform_staff).
-- Docker: supabase/tests/rls/staff_permissions.test.sql
select 'staff_permissions: platform_staff carries extra_actions / revoked_actions behind a closed list that never names a refund, the team, a deletion or view-as; a role change empties them; only the service role writes through the audited function (run 20270118_10)' as check,
       coalesce((select pg_catalog.strpos(d, 'orders.manage') > 0
                        and pg_catalog.strpos(d, 'payments.refund') = 0 and pg_catalog.strpos(d, 'staff.manage') = 0
                        and pg_catalog.strpos(d, 'users.delete') = 0 and pg_catalog.strpos(d, 'users.view_as') = 0
                   from (select pg_catalog.pg_get_constraintdef(c.oid) d from pg_catalog.pg_constraint c
                          where c.conrelid = to_regclass('public.platform_staff') and c.conname = 'platform_staff_permissions_check') x), false)
       and exists (select 1 from pg_catalog.pg_trigger t where t.tgrelid = to_regclass('public.platform_staff')
                    and t.tgname = 'trg_platform_staff_role_resets_permissions' and t.tgenabled <> 'D')
       and coalesce((select p.prosecdef and 'search_path=""' = any (p.proconfig)
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.staff_permissions_change(uuid, uuid, text, text[], text[], timestamptz)')), false)
       and not pg_catalog.has_table_privilege('authenticated', 'public.platform_staff', 'UPDATE') as ok;
-- <<< verify:staff_permissions
