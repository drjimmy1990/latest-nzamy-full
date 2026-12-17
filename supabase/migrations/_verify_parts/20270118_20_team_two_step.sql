-- >>> verify:team_two_step (owner package v9, OWN16-02: the authenticator app on every team account)
-- Run 20270118_20 after 20270116_10 and before the deploy. Before it: f. After it: t.
-- A later re-run of 20261127_50 puts the old backup-codes body back: f again — run 20270118_20 again.
select 'team_two_step: linking marks the account nezamy_team, every linked account carries the mark, and a linked member may hold backup codes; both functions stay off anon / authenticated (run 20270118_20)' as check,
       coalesce((select pg_catalog.strpos(p.prosrc, '{"nezamy_team":true}') > 0 and p.prosecdef
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.team_control_change(uuid, uuid, text, jsonb)')), false)
       and coalesce((select pg_catalog.strpos(p.prosrc, 'public.team_controls') > 0 and p.prosecdef
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.admin_mfa_backup_codes_replace(uuid, text[])')), false)
       and not exists (select 1 from public.team_controls tc join auth.users u on u.id = tc.user_id
                        where u.raw_app_meta_data ->> 'nezamy_team' is distinct from 'true') as ok;
-- <<< verify:team_two_step
