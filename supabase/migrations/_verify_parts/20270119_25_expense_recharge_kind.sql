-- verify:expense_recharge_kind (owner v9, rule ح٢). Read-only. Before 20270119_25: f. After it: t.
-- Docker: supabase/tests/rls/r30c_expense_recharge_kind.test.sql
select 'expense_recharge_kind: expenses are classified, an unclassified one is never billed, VAT leaves out what was paid in the client''s name (run 20270119_25)' as check,
       exists (select 1 from pg_catalog.pg_trigger g
                where g.tgrelid = 'public.lawyer_expenses'::regclass and g.tgname = 'trg_01_lawyer_expenses_recharge' and g.tgenabled = 'O')
       and coalesce((select p.prosecdef and p.prosrc like '%paid_on_behalf_halalas%'
                            and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                            and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                       from pg_catalog.pg_proc p
                      where p.oid = to_regprocedure('public.create_lawyer_invoice_v4(uuid,text,bigint,text,text,uuid,text,text,text,text,text,text,uuid[])')), false)
       and exists (select 1 from information_schema.column_privileges c
                    where c.table_schema = 'public' and c.table_name = 'lawyer_expenses' and c.column_name = 'recharge_kind'
                      and c.grantee = 'authenticated' and c.privilege_type = 'UPDATE')
       and coalesce((select p.prosrc like '%recharge_kind%' from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.finance_row_guard()')), false) as ok;
