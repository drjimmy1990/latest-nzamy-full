-- verify:member_private_space (owner v10, 19 Dec 2026, R30 Q17). Read-only. Before 20270121_30: f. After it: t.
-- A later re-run of 20261126_50 or 20261206_70 puts the old cap bodies back: f again — run 20270121_30 again.
-- Docker: supabase/tests/rls/r32c_member_private_space.test.sql
select 'member_private_space: the case and client limits read the stored scope, and a row on a case with no firm carries no firm (run 20270121_30)' as check,
       (select count(*) = 2 from pg_catalog.pg_proc p
         where p.oid in (to_regprocedure('public.solo_lawyer_case_cap()'), to_regprocedure('public.solo_lawyer_client_cap()'))
           and p.prosecdef and pg_catalog.strpos(p.prosrc, 'office_scope_capped(v_user, v_firm)') > 0)
       and coalesce(not has_function_privilege('authenticated', to_regprocedure('public.office_scope_capped(uuid,uuid)'), 'EXECUTE'), false)
       and coalesce(not has_function_privilege('anon', to_regprocedure('public.office_plan_entitled_self(uuid)'), 'EXECUTE'), false)
       and coalesce(not has_function_privilege('anon', to_regprocedure('public.office_plan_entitled_firm(uuid)'), 'EXECUTE'), false)
       and (select count(distinct g.tgrelid) = 8 from pg_catalog.pg_trigger g
             where g.tgname = 'trg_05_private_case_row' and not g.tgisinternal and g.tgenabled in ('O', 'A')
               and g.tgfoid = to_regprocedure('public.private_case_row_no_firm()'))
       -- a card that changes space meets that space's limit
       and (select count(*) = 1 from pg_catalog.pg_trigger g
             where g.tgrelid = to_regclass('public.lawyer_clients') and g.tgname = 'trg_solo_lawyer_client_cap' and g.tgenabled in ('O', 'A')
               and pg_catalog.pg_get_triggerdef(g.oid) like '%owner_user_id, firm_id ON%')
       -- an office row is not moved out of it; the firm account's own cases are the office's
       and coalesce((select p.prosecdef and pg_catalog.strpos(p.prosrc, 'office_row_private_case') > 0 and pg_catalog.strpos(p.prosrc, 'firm_account_case(') > 0
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.private_case_row_no_firm()')), false)
       and coalesce(not has_function_privilege('authenticated', to_regprocedure('public.firm_account_case(text,uuid)'), 'EXECUTE'), false)
       -- a session asks about itself only
       and coalesce((select p.prosecdef and p.proconfig @> array['search_path=""'] and pg_catalog.strpos(p.prosrc, 'office_scope_capped(auth.uid(), p_firm)') > 0
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.my_office_scope_locked(uuid)')), false)
       and coalesce(has_function_privilege('authenticated', to_regprocedure('public.my_office_scope_locked(uuid)'), 'EXECUTE'), false)
       and coalesce(not has_function_privilege('anon', to_regprocedure('public.my_office_scope_locked(uuid)'), 'EXECUTE'), false)
       -- a note on a private card is not shared with an office
       and coalesce((select pg_catalog.strpos(p.prosrc, 'c.firm_id = p_firm') > 0
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.client_note_scope_ok(uuid,text,uuid)')), false) as ok;
