-- verify:account_deletion_keeps_records (owner v10, 19 Dec 2026). Read-only. Before 20270122_51: f. After it: t.
-- A later re-run of 20261017_30, 20261026_70, 20261126_40 or 20270119_25 puts older bodies back: f again — run 20270122_51 again.
-- Docker: supabase/tests/rls/r33e_account_deletion_keeps_records.test.sql
select 'account_deletion_keeps_records: an account with money or activity records is deleted and the records stay (run 20270122_51)' as check,
       (select count(*) = 2 from pg_catalog.pg_proc p
         where p.oid in (to_regprocedure('public.finance_row_guard()'), to_regprocedure('public.business_delegations_guard_update()'))
           and pg_catalog.strpos(p.prosrc, 'public.row_link_gone(tg_relid, to_jsonb(old), to_jsonb(new))') > 0
           and pg_catalog.strpos(p.prosrc, 'nzamy.account_deletion') > 0)
       and coalesce((select pg_catalog.strpos(p.prosrc, 'a voided row never changes') > 0
                        and pg_catalog.strpos(p.prosrc, 'a trust ledger entry cannot be edited') > 0
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.finance_row_guard()')), false)
       and coalesce((select pg_catalog.strpos(p.prosrc, 'ACCOUNT_DELETE_ENTITY_OWNER') > 0 and pg_catalog.strpos(p.prosrc, 'ACCOUNT_DELETE_FIRM_ASSETS_LEFT') > 0
                        and pg_catalog.strpos(p.prosrc, '''lawyer_clients''') > 0
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.account_delete_keep_rules()')), false)
       and coalesce((select pg_catalog.strpos(p.prosrc, 'update public.service_requests sr') > 0 and pg_catalog.strpos(p.prosrc, '''businessRole''') > 0
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.account_keep_rules(uuid,text)')), false)
       and (select count(*) = 4 from pg_catalog.pg_proc p
             where p.oid in (to_regprocedure('public.row_link_gone(oid,jsonb,jsonb)'), to_regprocedure('public.account_keep_rules(uuid,text)'),
                             to_regprocedure('public.account_delete_keep_rules()'), to_regprocedure('public.account_purge_storage_paths(uuid)'))
               and p.prosecdef and p.proconfig @> array['search_path=""']
               and not has_function_privilege('authenticated', p.oid, 'EXECUTE') and not has_function_privilege('anon', p.oid, 'EXECUTE')
               and has_function_privilege('service_role', p.oid, 'EXECUTE')) as ok;
