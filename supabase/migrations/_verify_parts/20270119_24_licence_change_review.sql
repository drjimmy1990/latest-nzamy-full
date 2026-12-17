-- verify:licence_change_review (owner v9, rule ح٥). Read-only. Before 20270119_24: f. After it: t.
-- Docker: supabase/tests/rls/r30c_licence_change_review.test.sql
select 'licence_change_review: a verified lawyer''s new licence number goes back to review, the old one is kept (run 20270119_24)' as check,
       exists (select 1 from pg_catalog.pg_trigger g
                where g.tgrelid = 'public.lawyer_profiles'::regclass and g.tgname = 'trg_lawyer_licence_change_review' and g.tgenabled = 'O')
       and coalesce((select p.prosecdef and p.prosrc like '%licence_history%' from pg_catalog.pg_proc p
                      where p.oid = to_regprocedure('public.lawyer_licence_change_review()')), false) as ok;
