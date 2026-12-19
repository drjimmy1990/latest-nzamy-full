-- verify:consultations_management_read (owner v10, 19 Dec 2026, R30 Q14). Read-only. Before 20270121_31: f. After it: t.
-- A later re-run of one of the files its header names puts an old body back: f again — run 20270121_31 again.
-- Docker: supabase/tests/rls/r32c_consultations_management_read.test.sql and r32c_consultation_children.test.sql
select 'consultations_management_read: the firm account and the managing partner read the firm''s consultations, and only a consultation''s own people change it (run 20270121_31)' as check,
       coalesce((select pg_catalog.strpos(p.prosrc, 'consultation_write_ok() holds the writes') > 0 and p.prosecdef
                        and pg_catalog.strpos(p.prosrc, 'am.status = ''active''') > 0
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.case_visible(text)')), false)
       and coalesce((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_catalog.pg_proc p
                      where p.oid = to_regprocedure('public.consultation_write_ok(text)')), false)
       and coalesce(not has_function_privilege('anon', to_regprocedure('public.consultation_write_ok(text)'), 'EXECUTE'), false)
       and coalesce((select pg_catalog.strpos(p.prosrc, 'sr.type <> ''consultation''') > 0 from pg_catalog.pg_proc p
                      where p.oid = to_regprocedure('public.can_manage_case_team(text)')), false)
       and (select count(*) = 2 from pg_catalog.pg_proc p
             where p.oid in (to_regprocedure('public.can_restrict_case(text)'), to_regprocedure('public.can_supervise_case_records(text)'))
               and p.prosecdef and pg_catalog.strpos(p.prosrc, 'sr.type <> ''consultation''') > 0)
       and (select count(*) = 1 from pg_catalog.pg_policies
             where schemaname = 'public' and tablename = 'consultations' and cmd = 'UPDATE' and permissive = 'RESTRICTIVE'
               and qual like '%consultation_write_ok%' and with_check like '%consultation_write_ok%')
       and (select count(*) = 14 from pg_catalog.pg_policies
             where schemaname = 'public' and permissive = 'RESTRICTIVE' and with_check like '%consultation_write_ok%'
               and policyname in ('firm consultation: its people write (insert)', 'firm consultation: its people write (update)')
               and tablename in ('tasks', 'hearings', 'deadlines', 'case_stages', 'case_graphs', 'case_tracking_links', 'contracts'))
       and (select count(*) = 2 from pg_catalog.pg_proc p
             where p.oid in (to_regprocedure('public.consultation_note_scope_ok(text,text)'), to_regprocedure('public.case_note_scope_ok(text,text,uuid)'))
               and p.prosecdef and pg_catalog.strpos(p.prosrc, 'consultation_write_ok(') > 0)
       and coalesce((select pg_catalog.strpos(p.prosrc, 'firm_account_case(p_request, p_firm)') > 0
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.case_note_scope_ok(text,text,uuid)')), false)
       and (select count(*) = 1 from pg_catalog.pg_trigger g
             where g.tgrelid = to_regclass('public.consultations') and g.tgname = 'trg_00_consultation_firm' and not g.tgisinternal
               and g.tgenabled in ('O', 'A') and g.tgfoid = to_regprocedure('public.guard_consultation_firm()'))
       and (select count(*) = 4 from pg_catalog.pg_policies
             where schemaname = 'public' and tablename in ('canvas_boards', 'case_free_boards')
               and cmd in ('INSERT', 'UPDATE') and permissive = 'PERMISSIVE' and with_check like '%consultation_write_ok%')
       -- what hangs on it through a contract, a deadline or its money
       and coalesce((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_catalog.pg_proc p
                      where p.oid = to_regprocedure('public.contract_write_ok(text)')), false)
       and coalesce(not has_function_privilege('anon', to_regprocedure('public.contract_write_ok(text)'), 'EXECUTE'), false)
       and coalesce((select pg_catalog.strpos(p.prosrc, 'contract_scope_visible(') > 0 and pg_catalog.strpos(p.prosrc, 'contract_write_ok(') > 0
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.can_manage_contract(text)')), false)
       and (select count(*) = 3 from pg_catalog.pg_proc p
             where p.oid in (to_regprocedure('public.case_row_scope_ok(text,uuid)'), to_regprocedure('public.trust_target_ok(uuid,text,uuid)'),
                             to_regprocedure('public.can_issue_tracking_link(text)'))
               and p.prosecdef and pg_catalog.strpos(p.prosrc, 'consultation_write_ok(') > 0)
       and (select count(*) = 3 from pg_catalog.pg_policies
             where schemaname = 'public' and tablename in ('time_entries', 'lawyer_expenses', 'client_trust_ledger')
               and cmd = 'UPDATE' and qual like '%consultation_write_ok%' and with_check like '%consultation_write_ok%')
       and (select count(*) = 1 from pg_catalog.pg_policies
             where schemaname = 'public' and tablename = 'activity_events' and cmd = 'INSERT' and with_check like '%consultation_write_ok%')
       and (select count(*) = 2 from pg_catalog.pg_policies
             where schemaname = 'public' and tablename = 'notification_outbox' and cmd in ('INSERT', 'UPDATE')
               and with_check like '%consultation_write_ok%' and with_check like '%contract_write_ok%')
       and (select count(*) = 2 from pg_catalog.pg_policies
             where schemaname = 'public' and tablename = 'deadlines' and permissive = 'RESTRICTIVE' and with_check like '%contract_write_ok%')
       and (select count(*) = 1 from pg_catalog.pg_policies
             where schemaname = 'public' and tablename = 'deadlines' and policyname = 'firm deadline: no-case rows' and qual like '%contract_scope_visible%') as ok;
