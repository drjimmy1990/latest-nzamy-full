-- verify:member_removal_returns_work (owner v10, 19 Dec 2026). Read-only. Before 20270122_50: f. After it: t.
-- A later re-run of 20261030_12, 20270121_30 or 20270122_41 puts older bodies back: f again — run 20270122_50 again.
-- Docker: supabase/tests/rls/r33e_member_removal_returns_work.test.sql
select 'member_removal_returns_work: a member who leaves gives his office work back to the office, whatever its plan (run 20270122_50)' as check,
       (select count(*) = 4 from pg_catalog.pg_proc p
         where p.oid in (to_regprocedure('public.solo_lawyer_case_cap()'), to_regprocedure('public.solo_lawyer_client_cap()'),
                         to_regprocedure('public.transfer_firm_assets(uuid,uuid,text,boolean)'), to_regprocedure('public.check_task_assignee_changes()'))
           and pg_catalog.strpos(p.prosrc, 'nzamy.firm_work_returns') > 0
           and (p.proname = 'check_task_assignee_changes'
                or (p.prosecdef and not has_function_privilege('authenticated', p.oid, 'EXECUTE') and not has_function_privilege('anon', p.oid, 'EXECUTE'))))
       and coalesce((select pg_catalog.strpos(p.prosrc, 'office_scope_capped(v_user, v_firm)') > 0
                        and pg_catalog.strpos(p.prosrc, 'f.id = (v_old ->> ''firm_id'')::uuid') > 0
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.solo_lawyer_client_cap()')), false)
       and coalesce((select pg_catalog.strpos(p.prosrc, '''canvas_boards''') > 0 and pg_catalog.strpos(p.prosrc, '''contract_party_national_ids''') > 0
                        and pg_catalog.strpos(p.prosrc, '''payments''') > 0 and pg_catalog.strpos(p.prosrc, '''assignee_user_id'', ''t.firm_id''') > 0
                        and pg_catalog.strpos(p.prosrc, 'firm_court_rows_stay_with_member') > 0
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.firm_asset_specs()')), false)
       and coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                        and has_function_privilege('authenticated', p.oid, 'EXECUTE') and not has_function_privilege('anon', p.oid, 'EXECUTE')
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.firm_member_handover(uuid,uuid)')), false) as ok;
