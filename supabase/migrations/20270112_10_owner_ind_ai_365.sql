-- 20270112_10_owner_ind_ai_365.sql — owner decision, 13 Dec 2026 (package v6, file 03):
-- the individual's smart plan ind-ai = SAR 365 a year BEFORE VAT (419.75 with 15% VAT).
--
-- The owner's local candidate 20261213_90_owner_ind_ai_365.sql, renamed so it sorts
-- after the migrations already run (20270111_10 was the last); its body is unchanged.
-- Checkout charges the code's price book (src/lib/pricing/priceBook.ts), so the
-- deploy already charges 365; this row is what the admin's subscriptions, revenue
-- and stats screens read. Run it WITH the deploy (before or right after).
-- It does not reprice saved orders or subscriptions (there were none on ind-ai,
-- 14 Dec 2026). Idempotent for 249 -> 365; refuses an unexpected admin-edited
-- amount so a deliberate edit is never overwritten blindly.
-- Docker: supabase/tests/rls/owner_ind_ai_365.test.sql
begin;
set local lock_timeout = '5s';
do $$
declare v_price numeric;
begin
  select price_yearly into v_price from public.subscription_plans
   where id = 'ind-ai' for update;
  if not found then
    raise exception 'ind_ai_365: missing ind-ai subscription plan';
  end if;
  if v_price is null or v_price not in (249,365) then
    raise exception 'ind_ai_365: unexpected current price; review before applying';
  end if;
  update public.subscription_plans set price_yearly = 365
   where id = 'ind-ai' and price_yearly = 249;
  if not exists (select 1 from public.subscription_plans
                  where id = 'ind-ai' and price_yearly = 365) then
    raise exception 'ind_ai_365: verification failed';
  end if;
  raise notice 'ind_ai_365 verify: OK (365 SAR before VAT)';
end $$;
commit;
