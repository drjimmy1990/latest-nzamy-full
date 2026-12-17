-- >>> verify:team_phone_gate (owner package v9, OWN16-02: a linked, enabled team member is not asked for a mobile code)
-- Run 20270117_20 any time after 20270116_10. Before it: f. After it: t.
-- A later re-run of 20261205_10 or 20270102_10 (phone_otp_gate) puts the old body back: f again — run 20270117_20 again.
-- Docker: supabase/tests/rls/team_phone_gate.test.sql
select 'team_phone_gate: phone_otp_gate exempts an ENABLED team_controls member (reason team) and still holds a marketing admin; security definer, empty search_path, never anon / authenticated (run 20270117_20)' as check,
       coalesce((select p.prosecdef
                        and 'search_path=""' = any (p.proconfig)
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE')
                        and pg_catalog.strpos(p.prosrc, 'tc.user_id = p_user and tc.enabled') > 0
                        and pg_catalog.strpos(p.prosrc, 'ps.staff_role = ''marketing''') > 0
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.phone_otp_gate(uuid)')), false) as ok;
-- <<< verify:team_phone_gate
