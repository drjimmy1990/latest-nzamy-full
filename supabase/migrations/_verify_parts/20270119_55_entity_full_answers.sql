-- read-only checks for 20270119_55_entity_full_answers.sql (label, ok)
select 'r30 OWN16-23: the three entity tables carry full_answers_verified_at and its guard trigger (run 20270119_55)' as check,
       (select count(*) = 3 from information_schema.columns where table_schema = 'public' and column_name = 'full_answers_verified_at'
          and table_name in ('business_profiles', 'government_profiles', 'ngo_profiles'))
       and (select count(*) = 3 from pg_catalog.pg_trigger where tgname = 'entity_full_answers_guard' and not tgisinternal and tgenabled <> 'D') as ok
union all
select 'r30 OWN16-23: no session may write the mark',
       coalesce((select bool_and(not has_column_privilege(r.role, 'public.' || c.table_name, c.column_name, 'UPDATE')
                                 and not has_column_privilege(r.role, 'public.' || c.table_name, c.column_name, 'INSERT'))
                   from information_schema.columns c, (values ('anon'), ('authenticated')) as r(role)
                  where c.table_schema = 'public' and c.column_name = 'full_answers_verified_at'), false)
union all
select 'r30 OWN16-23: the reader, the state and the switch are service role only with an empty search_path',
       (select count(*) = 3 and bool_and(p.prosecdef and p.proconfig @> array['search_path=""']
                 and has_function_privilege('service_role', p.oid, 'EXECUTE')
                 and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                 and not has_function_privilege('anon', p.oid, 'EXECUTE'))
          from pg_catalog.pg_proc p
         where p.oid in (to_regprocedure('public.entity_full_answers_of(uuid)'), to_regprocedure('public.entity_full_answers_state(uuid)'),
                         to_regprocedure('public.entity_full_answers_set(uuid,uuid,boolean,text)')));
