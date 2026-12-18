-- verify:manual_statement_paid_on_behalf (owner v9, rule ح٢). Read-only. Before 20270120_10: f. After it: t.
-- Docker: supabase/tests/rls/manual_statement_paid_on_behalf.test.sql
select 'manual_statement_paid_on_behalf: a manual statement keeps what was paid in the client''s name out of the VAT; server only; v3 and v4 still there (run 20270120_10)' as check,
       coalesce((select p.prosecdef
                        and p.prosrc like '%(p_amount_halalas - p_paid_on_behalf_halalas) * vat_rate_bp%'
                        and p.prosrc like '%''paid_on_behalf_halalas'', p_paid_on_behalf_halalas%'
                        and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.create_lawyer_invoice_v5(uuid,text,bigint,text,text,uuid,text,text,text,text,text,text,bigint)')), false)
       and to_regprocedure('public.create_lawyer_invoice_v3(uuid,text,bigint,text,text,uuid,text,text,text,text,text,text)') is not null
       and to_regprocedure('public.create_lawyer_invoice_v4(uuid,text,bigint,text,text,uuid,text,text,text,text,text,text,uuid[])') is not null as ok;
