-- verify r30_founder_plans (20270119_10): read-only. Every line must be t.
select '20270119_10 two campaigns, both configured' as check,
       (select count(*) = 2 and bool_and(s.state <> 'closed') from public.founder_plan_seats() s) as ok
union all
select '20270119_10 counts never pass the capacity',
       (select bool_and(s.active + s.reserved + s.lapsed <= s.capacity) from public.founder_plan_seats() s)
union all
select '20270119_10 the lawyer plan still has its own count',
       (select f.capacity > 0 and f.seats_left >= 0 from public.founder_seat_summary() f)
union all
select '20270119_10 seat functions know the two plans and keep the lawyer rules',
       pg_get_functiondef('public.founder_reserve_seat(uuid, uuid)'::regprocedure) like '%founder_plan_reserve%'
       and pg_get_functiondef('public.founder_reserve_seat(uuid, uuid)'::regprocedure) like '%not_advocate%'
       and pg_get_functiondef('public.founder_activate(uuid)'::regprocedure) like '%founder_plan_activate%'
       and pg_get_functiondef('public.founder_activate(uuid)'::regprocedure) like '%pending_verification%'
union all
select '20270119_10 the status is kept by paid years only',
       pg_get_functiondef('public.founder_sync_continuity(uuid)'::regprocedure)
         like '%and sub.status in (''active'', ''expired'', ''past_due'', ''cancelled'')%and exists (select 1 from public.payment_orders o where o.id::text = sub.metadata ->> ''order_id'' and o.status = ''paid'');%'
union all
select '20270119_10 plan biz-sm-pro exists', exists (select 1 from public.subscription_plans p where p.id = 'biz-sm-pro' and p.tier = 'pro')
union all
select '20270119_10 the public counter reads the lawyer campaign only',
       to_regprocedure('public.library_counter_real(text)') is null
       or pg_get_functiondef(to_regprocedure('public.library_counter_real(text)')) like '%founder-2026%'
union all
select '20270119_10 office tools read the lawyer campaign only',
       to_regprocedure('public.office_plan_entitled(uuid)') is null
       or pg_get_functiondef(to_regprocedure('public.office_plan_entitled(uuid)')) like '%founder-2026%'
union all
select '20270119_10 storage alert reads the lawyer campaign only',
       to_regprocedure('public.founder_storage_usage()') is null
       or pg_get_functiondef(to_regprocedure('public.founder_storage_usage()')) like '%founder-2026%'
union all
select '20270119_10 service role only',
       not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public'
                      and p.proname in ('founder_grace_days', 'founder_plan_config', 'founder_plan_taken', 'founder_plan_reserve',
                                        'founder_plan_activate', 'founder_plan_seats', 'founder_sync_continuity',
                                        'founder_manual_grant', 'founder_manual_revoke', 'founder_reserve_seat', 'founder_activate')
                      and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE')))
union all
select '20270119_10 reminders table closed to sessions',
       (select c.relrowsecurity from pg_class c where c.oid = 'public.founder_plan_reminders'::regclass)
       and not has_table_privilege('anon', 'public.founder_plan_reminders', 'SELECT')
       and not has_table_privilege('authenticated', 'public.founder_plan_reminders', 'SELECT');
