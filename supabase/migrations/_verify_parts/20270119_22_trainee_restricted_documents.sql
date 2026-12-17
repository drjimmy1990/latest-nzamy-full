-- verify:trainee_restricted_documents (owner v9, rule ح٩). Read-only. Before 20270119_22: f. After it: t.
-- Docker: supabase/tests/rls/r30c_trainee_restricted_documents.test.sql
select 'trainee_restricted_documents: a firm trainee reads only his own uploads on a restricted case (run 20270119_22)' as check,
       exists (select 1 from pg_catalog.pg_policies
                where schemaname = 'public' and tablename = 'attachments' and permissive = 'RESTRICTIVE'
                  and policyname = 'restricted case documents: not for a trainee' and cmd = 'SELECT')
       and coalesce((select p.prosecdef and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.trainee_on_restricted_case(text)')), false) as ok;
