-- =============================================================================
-- Migration: 20270117_30_newclient_off.sql   (verify id: newclient_off)
-- =============================================================================
-- PURPOSE (owner package v9, approved decision): the coupon NEWCLIENT stops.
-- The row stays (its history and any order that used it keep their link);
-- active = false makes the checkout refuse it with its ordinary sentence.
-- Live before this file (read-only, 2026-12-17): active, never used.
--
-- Idempotent. Touches one row and no other coupon. To bring it back an admin
-- switches it on from «الكوبونات»; nothing in the code names the coupon.
-- ORDER: any time, independent of the deploy.
-- =============================================================================

set lock_timeout = '5s';

begin;

update public.coupons
   set active = false,
       updated_at = now()
 where pg_catalog.upper(code) = 'NEWCLIENT'
   and active is distinct from false;

do $$
begin
  if exists (select 1 from public.coupons where pg_catalog.upper(code) = 'NEWCLIENT' and active is distinct from false) then
    raise exception '20270117_30: NEWCLIENT is still active';
  end if;
end $$;

commit;
