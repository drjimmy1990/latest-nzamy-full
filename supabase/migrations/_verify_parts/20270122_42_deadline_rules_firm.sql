-- verify:deadline_rules_firm (owner v10, 19 Dec 2026, R30 Q17). Read-only. Before 20270122_42: f. After it: t.
-- Docker: supabase/tests/rls/r33d_deadline_rules_firm.test.sql
select 'deadline_rules_firm: the firm a deadline rule is filed under is the writer''s own (run 20270122_42)' as check,
       (select count(*) = 2 from pg_catalog.pg_policies p
         where p.schemaname = 'public' and p.tablename = 'deadline_rules' and p.permissive = 'RESTRICTIVE'
           and p.policyname in ('firm_id is the writer''s firm (insert)', 'firm_id is the writer''s firm (update)')
           and p.cmd in ('INSERT', 'UPDATE') and p.with_check like '%can_write_firm_row(firm_id)%')
       and coalesce((select c.relrowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('public.deadline_rules')), false) as ok;
