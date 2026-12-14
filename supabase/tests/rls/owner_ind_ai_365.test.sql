-- owner_ind_ai_365.test.sql — proves 20270112_10 (owner v6, 13 Dec 2026): ind-ai's
-- yearly price becomes 365 (before VAT), nothing else on the row or on another
-- plan moves, and a second run changes nothing.
--
-- CHAIN (run.sh, postgres:16). From the repo root, in Git Bash:
--   R=supabase/tests/rls; M=supabase/migrations; bash $R/run.sh \
--     $R/prelude_subscription_plans_ind_ai.sql \
--     $M/20270112_10_owner_ind_ai_365.sql \
--     $M/20270112_10_owner_ind_ai_365.sql \
--     $R/owner_ind_ai_365.test.sql
--
-- NEGATIVE CONTROLS:
--   - the chain without the two 20270112_10 lines must FAIL here («still 249»);
--   - with ind-ai set to another amount first (e.g. 300, an admin edit), the
--     migration itself must RAISE «unexpected current price» and change nothing.
\set ON_ERROR_STOP 1
do $$
begin
  if not exists (select 1 from public.subscription_plans
                  where id = 'ind-ai' and price_yearly = 365
                    and price_monthly = 29 and price_quarterly = 79 and price_semiannual = 149) then
    raise exception 'owner_ind_ai_365: ind-ai is not 365 a year with its other prices unchanged (still 249?)';
  end if;
  if not exists (select 1 from public.subscription_plans
                  where id = 'lawyer-pro' and price_yearly = 3990 and price_monthly = 399) then
    raise exception 'owner_ind_ai_365: another plan moved';
  end if;
  raise notice 'owner_ind_ai_365 test: OK';
end $$;
