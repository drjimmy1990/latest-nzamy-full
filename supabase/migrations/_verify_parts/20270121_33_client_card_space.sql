-- verify:client_card_space (owner v10, 19 Dec 2026, R30 Q17). Read-only. Before 20270121_33: f. After it: t.
-- Docker: supabase/tests/rls/r32c_client_card_space.test.sql
select 'client_card_space: the firm and the lawyer of a client card are changed by the server only (run 20270121_33)' as check,
       coalesce((select not p.prosecdef and p.proconfig @> array['search_path=""']
                        and pg_catalog.strpos(p.prosrc, 'new.firm_id is distinct from old.firm_id') > 0
                        and pg_catalog.strpos(p.prosrc, 'new.owner_user_id is distinct from old.owner_user_id') > 0
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.guard_client_card_space()')), false)
       and (select count(*) = 1 from pg_catalog.pg_trigger g
             where g.tgrelid = to_regclass('public.lawyer_clients') and g.tgname = 'trg_00_client_card_space' and not g.tgisinternal
               and g.tgenabled in ('O', 'A') and g.tgfoid = to_regprocedure('public.guard_client_card_space()')
               -- before, for each row, on update, of these two columns
               and g.tgtype = 19
               and (select pg_catalog.array_agg(a.attname::text order by a.attname) from pg_catalog.pg_attribute a
                     where a.attrelid = g.tgrelid and a.attnum = any (g.tgattr::int2[])) = array['firm_id', 'owner_user_id'])
       -- a removed firm clears the column as the table's owner
       and coalesce((select pg_catalog.pg_get_userbyid(c.relowner) in ('postgres', 'supabase_admin')
                       from pg_catalog.pg_class c where c.oid = to_regclass('public.lawyer_clients')), false)
       -- the hand-over of a member who leaves writes as its owner; it records a refused move and goes on, so it is asked here
       and coalesce((select p.prosecdef and pg_catalog.pg_get_userbyid(p.proowner) in ('postgres', 'supabase_admin')
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.transfer_firm_assets(uuid,uuid,text,boolean)')), false) as ok;
