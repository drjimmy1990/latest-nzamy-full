-- verify:court_fees_paid_on_behalf (owner v10, R30 Q18). Read-only. Before 20270121_32: f. After it: t.
-- Docker: supabase/tests/rls/r32c_court_fees_paid_on_behalf.test.sql
select 'court_fees_paid_on_behalf: court fees are paid in the client''s name by default when the category changes to them, and the default leaves with the category (run 20270121_32)' as check,
       exists (select 1 from pg_catalog.pg_trigger g
                where g.tgrelid = 'public.lawyer_expenses'::regclass and g.tgname = 'trg_01_lawyer_expenses_recharge' and g.tgenabled = 'O')
       and coalesce((select p.prosecdef and p.prosrc like '%R30 Q18%' and p.prosrc like '%expense_unclassified%' and p.prosrc like '%expense_classifier_only%'
                            and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                            and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                       from pg_catalog.pg_proc p
                      where p.oid = to_regprocedure('public.lawyer_expense_recharge_guard()')), false) as ok;
