-- prelude_l21_free_memo.sql — production's service_requests status CHECK
-- (20260616_production_readiness_fixes.sql, its only definition) on top of
-- stubs.sql, which has none, so 20261220_20 widens the real list.
alter table public.service_requests drop constraint if exists service_requests_status_check;
alter table public.service_requests add constraint service_requests_status_check
  check (status in ('draft', 'pending', 'pending_payment', 'pending_assignment', 'assigned',
                    'in_review', 'completed', 'cancelled'));
