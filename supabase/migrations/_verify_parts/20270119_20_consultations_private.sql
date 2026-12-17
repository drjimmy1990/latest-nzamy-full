-- verify:consultations_private (owner v9, rule ح٦). Read-only. Before 20270119_20: f. After it: t.
-- A later re-run of 20261206_12 or 20261017_41 puts the old bodies back: f again — run 20270119_20 again.
-- Docker: supabase/tests/rls/r30c_consultations_private.test.sql
select 'consultations_private: a firm consultation is read and changed by its people only; sharing it is for its filer and its lawyer (run 20270119_20)' as check,
       coalesce((select pg_catalog.strpos(p.prosrc, 'sr.type = ''consultation''') > 0 and p.prosecdef
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.case_visible(text)')), false)
       and coalesce((select pg_catalog.strpos(p.prosrc, 'sr.type <> ''consultation''') > 0 and p.prosecdef
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.can_manage_case_team(text)')), false)
       and (select count(*) = 2 from pg_catalog.pg_policies
             where schemaname = 'public' and policyname = 'firm consultation: its people only'
               and permissive = 'RESTRICTIVE' and tablename in ('service_requests', 'consultations')) as ok;
