-- prelude_subscription_plans_ind_ai.sql — the slice of public.subscription_plans
-- that 20270112_10 reads: ind-ai at its 249 a year (20261204_20) plus one other
-- plan that must not move. PRICE_YEARLY_IND_AI (psql var) overrides the 249 for
-- the negative control; it defaults to 249.
\set ON_ERROR_STOP 1
create table if not exists public.subscription_plans (
  id text primary key,
  price_monthly numeric not null default 0,
  price_quarterly numeric,
  price_semiannual numeric,
  price_yearly numeric
);
insert into public.subscription_plans (id, price_monthly, price_quarterly, price_semiannual, price_yearly) values
  ('ind-ai', 29, 79, 149, 249),
  ('lawyer-pro', 399, 1200, 2190, 3990)
on conflict (id) do nothing;
