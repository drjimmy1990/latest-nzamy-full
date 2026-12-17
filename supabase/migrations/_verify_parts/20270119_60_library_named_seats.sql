-- read-only checks for 20270119_60_library_named_seats.sql (label, ok)
select 'r30 named library seats: library_seats + library_seat_events exist with RLS on and no session access (run 20270119_60)' as check,
       coalesce((select bool_and(c.relrowsecurity) and count(*) = 2 from pg_catalog.pg_class c
                  where c.oid in (to_regclass('public.library_seats'), to_regclass('public.library_seat_events'))), false)
       and coalesce(not has_table_privilege('authenticated', 'public.library_seats', 'SELECT')
                    and not has_table_privilege('anon', 'public.library_seats', 'SELECT')
                    and not has_table_privilege('authenticated', 'public.library_seat_events', 'SELECT')
                    and not has_table_privilege('anon', 'public.library_seat_events', 'SELECT'), false) as ok
union all
select 'r30 named library seats: one row per order slot; a holder''s points pointer is cleared with its lot; no unique index refuses the next period''s seat (re-run 20270119_60)',
       exists (select 1 from pg_catalog.pg_constraint where conname = 'library_seats_order_slot_key')
       and exists (select 1 from pg_catalog.pg_constraint c
                    where c.conrelid = to_regclass('public.library_seats') and c.contype = 'f'
                      and c.confrelid = to_regclass('public.points_lots') and c.confdeltype = 'n')
       and to_regclass('public.library_seats_one_per_person') is null
       and to_regclass('public.library_seats_entity_holder_idx') is not null
union all
select 'r30 named library seats: payment_orders accepts the kind seats and every earlier kind',
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), '''seats''') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), '''membership''') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), '''service''') > 0
                   from pg_catalog.pg_constraint c
                  where c.conrelid = to_regclass('public.payment_orders') and c.conname = 'payment_orders_kind_check'), false)
union all
select 'r30 named library seats: the twelve seat functions are service role only with an empty search_path',
       (select count(*) = 12 and bool_and(p.prosecdef and p.proconfig @> array['search_path=""']
                 and has_function_privilege('service_role', p.oid, 'EXECUTE')
                 and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                 and not has_function_privilege('anon', p.oid, 'EXECUTE'))
          from pg_catalog.pg_proc p
         where p.oid in (to_regprocedure('public.library_seat_entity_of(uuid)'), to_regprocedure('public.library_seat_managed_entity(uuid)'),
                         to_regprocedure('public.library_seat_holder_ok(text,uuid,uuid)'), to_regprocedure('public.library_seat_holder_gone(text,uuid,uuid)'),
                         to_regprocedure('public.library_seat_active_for(uuid)'), to_regprocedure('public.library_seat_plan_refs(uuid)'),
                         to_regprocedure('public.library_seats_held(text,uuid)'), to_regprocedure('public.library_seat_reserve(uuid)'),
                         to_regprocedure('public.library_seat_fulfil(uuid,integer,text,timestamp with time zone,timestamp with time zone,integer)'),
                         to_regprocedure('public.library_seat_assign(uuid,uuid,uuid)'), to_regprocedure('public.library_seat_withdraw(uuid,uuid)'),
                         to_regprocedure('public.library_seats_overview(text,uuid)')))
union all
select 'r30 named library seats: no account awaiting deletion is named; a test-mode seat opens the library to test accounts only; positions are seats running now',
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.library_seat_holder_ok(text,uuid,uuid)')), 'account_deletion_requests') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.library_seat_active_for(uuid)')), 'is_test_account') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.library_seat_plan_refs(uuid)')), 'is_test_account') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.library_seats_held(text,uuid)')), 's.starts_at <= now()') > 0), false)
union all
select 'r30 named library seats: every change of holder counts unless the previous one left; a renewed bundle carries its holder',
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.library_seat_assign(uuid,uuid,uuid)')), 'library_seat_holder_gone') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.library_seat_fulfil(uuid,integer,text,timestamp with time zone,timestamp with time zone,integer)')), '''renewal''') > 0), false)
union all
select 'r30 named library seats: library_access_for still answers admin, exception and type, and a named seat opens it (re-run 20270119_60 after 20261231_10)',
       coalesce((select pg_catalog.strpos(d, 'library_seat_active_for') > 0 and pg_catalog.strpos(d, 'acts_as_platform_staff') > 0
                        and pg_catalog.strpos(d, 'ends_with_subscription') > 0
                   from (select pg_catalog.pg_get_functiondef(to_regprocedure('public.library_access_for(uuid)')) as d) x), false)
union all
select 'r30 named library seats: a refund closes the order''s seats and keeps the l14 grant rule (re-run 20270119_60 after 20261204_20)',
       coalesce((select pg_catalog.strpos(d, 'library_seats') > 0 and pg_catalog.strpos(d, 'o.kind in (''plan'', ''library'')') > 0
                        and pg_catalog.strpos(d, 'set ends_at = greatest(starts_at + interval ''1 second'', now_at)') > 0
                   from (select pg_catalog.pg_get_functiondef(to_regprocedure('public.finish_payment_refund(uuid,text,text)')) as d) x), false);
