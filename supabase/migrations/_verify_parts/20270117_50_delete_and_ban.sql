-- Read-only checks for 20270117_50_delete_and_ban.sql. Every row: ok = t expected.
select '20270117_50 account_bans is server-only: RLS on, no policy, no privilege for anon / authenticated, service_role reads only' as check_name,
       coalesce((select c.relrowsecurity
                        and not exists (select 1 from pg_policy where polrelid = c.oid)
                        and not has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
                        and not has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
                        and has_table_privilege('service_role', c.oid, 'SELECT')
                        and not has_table_privilege('service_role', c.oid, 'INSERT, UPDATE, DELETE')
                   from pg_class c where c.oid = to_regclass('public.account_bans')), false) as ok
union all
select '20270117_50 the ban functions are SECURITY DEFINER, empty search_path, service_role only',
       (select count(*) = 7 from pg_proc p
         where p.oid in (to_regprocedure('public.account_banned(uuid, text, text)'),
                         to_regprocedure('public.confirmed_phone_taken(uuid, text)'),
                         to_regprocedure('public.account_ban_email_guard()'),
                         to_regprocedure('public.account_ban_licence_guard()'),
                         to_regprocedure('public.signup_identity_held(text, text)'),
                         to_regprocedure('public.account_ban_and_claim(uuid, uuid, text)'),
                         to_regprocedure('public.account_ban_lift(uuid, uuid, text, text)'))
           and p.prosecdef and p.proconfig @> array['search_path=""']
           and not has_function_privilege('anon', p.oid, 'EXECUTE')
           and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
           and has_function_privilege('service_role', p.oid, 'EXECUTE'))
union all
select '20270117_50 the two guards are bound and enabled (auth.users e-mail, lawyer_profiles licence number)',
       (select count(*) = 2 from pg_trigger t
         where t.tgenabled <> 'D'
           and ((t.tgrelid = 'auth.users'::regclass and t.tgname = 'trg_auth_users_account_ban')
             or (t.tgrelid = 'public.lawyer_profiles'::regclass and t.tgname = 'trg_lawyer_profiles_licence_ban')))
union all
select '20270117_50 a banned mobile is refused by the existing mobile rule (confirmed_phone_taken asks account_banned)',
       coalesce(position('account_banned' in (select prosrc from pg_proc
                 where oid = to_regprocedure('public.confirmed_phone_taken(uuid, text)'))) > 0, false);
