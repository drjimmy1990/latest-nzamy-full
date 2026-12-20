-- verify:public_entity_members (owner v10, 19 Dec 2026). Read-only. Before 20270122_52: f. After it: t.
-- Docker: supabase/tests/rls/r33e_public_entity_members.test.sql
select 'public_entity_members: government bodies and associations invite their members; the government plan holds the number of users (run 20270122_52)' as check,
       exists (select 1 from pg_catalog.pg_trigger g join pg_catalog.pg_proc p on p.oid = g.tgfoid
                where g.tgrelid = to_regclass('public.government_members') and g.tgname = 'trg_government_seat_cap' and not g.tgisinternal
                  and g.tgenabled <> 'D' and p.proname = 'government_seat_cap_guard')
       and (select count(*) = 2 from pg_catalog.pg_trigger g
             where g.tgrelid in (to_regclass('public.government_members'), to_regclass('public.ngo_members'))
               and g.tgname in ('trg_government_members_invitation_answer', 'trg_ngo_members_invitation_answer') and not g.tgisinternal and g.tgenabled <> 'D')
       and coalesce((select has_function_privilege('authenticated', p.oid, 'EXECUTE') and not has_function_privilege('anon', p.oid, 'EXECUTE')
                        and p.prosecdef and p.proconfig @> array['search_path=""'] and pg_catalog.strpos(p.prosrc, '''suspended''') > 0
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.leave_public_entity(text,uuid)')), false)
       and coalesce((select pg_catalog.strpos(p.prosrc, 'l.starts_at <= now()') > 0
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.government_users_cap(uuid)')), false)
       and (select count(*) = 3 from pg_catalog.pg_proc p
             where p.oid in (to_regprocedure('public.government_users_cap(uuid)'), to_regprocedure('public.public_entity_member_status(text,uuid)'),
                             to_regprocedure('public.government_seat_cap_guard()'))
               and p.prosecdef and p.proconfig @> array['search_path=""']
               and not has_function_privilege('authenticated', p.oid, 'EXECUTE') and not has_function_privilege('anon', p.oid, 'EXECUTE')) as ok;
