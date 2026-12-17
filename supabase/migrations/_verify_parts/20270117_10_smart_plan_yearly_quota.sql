-- >>> verify:r29_smart_plan_yearly — supabase/tests/rls/r29_smart_plan_yearly.test.sql
-- Release 29 track B (owner v9, 16 Dec 2026: OWN16-09, decision 12): the ind-ai fair use is 60 questions +
-- 5 contracts a SUBSCRIPTION YEAR; the top-up bonus table; the yearly subscriber's discount on a pack.
-- 20270117_10 runs BEFORE the deploy. Before it runs, every check answers ok = false («run …»).
-- It REPLACES the first two checks of verify:l20_ind_ai_fair_use_5 (default 5; 5 / 2 a month), which answer
-- f from then on. Read only.
select 'r29 smart plan: the subscription-year functions are SECURITY DEFINER with an empty search_path, service_role only (run 20270117_10)' as check,
       coalesce((select count(*) = 2
                        and bool_and(p.prosecdef
                                     and p.proconfig @> array['search_path=""']
                                     and not has_function_privilege('anon', p.oid, 'EXECUTE')
                                     and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                     and has_function_privilege('service_role', p.oid, 'EXECUTE'))
                   from pg_catalog.pg_proc p
                  where p.oid in (to_regprocedure('public.ai_plan_allowance_window(uuid)'),
                                  to_regprocedure('public.ai_plan_allowance_status(uuid)'))), false) as ok;
select 'r29 smart plan: the status defaults to 60 / 5, counts inside ai_plan_allowance_window, and keeps the failed-run rule and the clamp (run 20270117_10)' as check,
       coalesce(position('v_q      int := 60;' in pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_plan_allowance_status(uuid)'))) > 0
                and position('v_w      int := 5;' in pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_plan_allowance_status(uuid)'))) > 0
                and position('public.ai_plan_allowance_window(p_user)' in pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_plan_allowance_status(uuid)'))) > 0
                and position('r.status <> ''failed''' in pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_plan_allowance_status(uuid)'))) > 0
                and position('least(1000, greatest(0,' in pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_plan_allowance_status(uuid)'))) > 0, false) as ok;
select 'r29 smart plan: every active unexpired ind-ai subscriber has exactly one window, and it holds now() (run 20270117_10)' as check,
       case when to_regprocedure('public.ai_plan_allowance_window(uuid)') is null then false
            else (pg_catalog.xpath('/table/row/ok/text()', pg_catalog.query_to_xml(
              'select not exists (
                 select 1 from (select distinct s.user_id from public.subscriptions s
                                 where s.status = ''active'' and s.plan_id = ''ind-ai''
                                   and (s.current_period_end is null or s.current_period_end > pg_catalog.now())) u
                  where (select count(*) from public.ai_plan_allowance_window(u.user_id) w
                          where w.window_from <= pg_catalog.now() and pg_catalog.now() < w.window_to) <> 1) as ok',
              false, false, '')))[1]::text = 'true' end as ok;
select 'r29 smart plan: ind_ai_fair_use is 60 questions + 5 contracts a year with no monthly keys (run 20270117_10; another number means someone set it by hand)' as check,
       coalesce((select value -> 'questions_per_year' = '60'::jsonb and value -> 'works_per_year' = '5'::jsonb
                        and not (value ? 'questions_per_month') and not (value ? 'works_per_month')
                   from public.platform_settings where key = 'ind_ai_fair_use'), false) as ok;
select 'r29 top-ups: topup_bonus_pct is the owner''s table 0 / 20 / 40 / 50 / 50 / 50 / 50 (run 20270117_10; another number means an admin set it)' as check,
       coalesce((select value = '{"topup-100": 0, "topup-250": 20, "topup-500": 40, "topup-1000": 50, "topup-2500": 50, "topup-5000": 50, "topup-10000": 50}'::jsonb
                   from public.platform_settings where key = 'topup_bonus_pct'), false) as ok;
select 'r29 top-ups: annual_topup_discount_pct gives the yearly ind-ai subscriber 5 % on 100 and 15 % on 250 (run 20270117_10; another number means an admin set it)' as check,
       coalesce((select value = '{"ind-ai": {"topup-100": 5, "topup-250": 15}}'::jsonb
                   from public.platform_settings where key = 'annual_topup_discount_pct'), false) as ok;
-- <<< verify:r29_smart_plan_yearly
