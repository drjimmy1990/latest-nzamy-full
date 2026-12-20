-- =============================================================================
-- 20270122_12_receipt_provider_share.sql — release 33, track A (owner v10, 19 Dec
-- 2026, R30 Q19: «عمولة المنصة ورسومها فقط هي إيراد للمنصة»)   verify id: r33_receipt_share
--
-- WHAT
--   public.receipts.provider_share: how much of a staff receipt belongs to the service
--   provider (SAR, with the receipt's own two decimals). The platform's revenue is the
--   rest. null = not classified yet: every receipt issued before this file, until a
--   person says what its share is. Nothing is filled in here: no share is guessed.
--   The share is never negative and never more than the receipt (a check).
--
--   The client of an order may read its receipts (receipts_select_own). The share is
--   between the platform and the provider, so the sessions' read is by column from now
--   on: every column they could read, without this one. No screen reads the table from
--   a session today (both admin routes use the service role).
--
-- ORDER: after 20260826_receipts. Either order with the deploy: without this file the
--   screens behave as before. Idempotent: twice is the same as once.
--
-- ROLLBACK (by hand; the recorded shares are lost)
--   alter table public.receipts drop column provider_share;
--   grant select on public.receipts to authenticated;
-- =============================================================================

set lock_timeout = '5s';

begin;

alter table public.receipts add column if not exists provider_share numeric(12,2);
comment on column public.receipts.provider_share is
  '20270122_12 (owner v10, R30 Q19): the service provider''s part of the amount, in SAR; the rest is the platform''s revenue. null = not classified yet. Staff only.';

alter table public.receipts drop constraint if exists receipts_provider_share_check;
alter table public.receipts add constraint receipts_provider_share_check
  check (provider_share is null or (provider_share >= 0 and provider_share <= amount));

-- the receipts still to classify (the revenue page reads them whatever their date)
create index if not exists receipts_unclassified_idx on public.receipts (id) where provider_share is null;

revoke select on public.receipts from anon, authenticated, public;
grant select (id, request_id, issue_year, serial, amount, currency, amount_words, payer_name, method,
              reference, attachment_id, notes, issued_by, issued_at)
  on public.receipts to authenticated;

do $verify$
begin
  if has_column_privilege('authenticated', 'public.receipts', 'provider_share', 'SELECT')
     or has_column_privilege('anon', 'public.receipts', 'provider_share', 'SELECT')
     or not has_column_privilege('authenticated', 'public.receipts', 'amount', 'SELECT')
     or not has_column_privilege('service_role', 'public.receipts', 'provider_share', 'SELECT') then
    raise exception '20270122_12 verify: the share must be readable by the service role only, the rest of the receipt as before';
  end if;
  raise notice 'r33_receipt_share verify: OK';
end $verify$;

commit;

notify pgrst, 'reload schema';
