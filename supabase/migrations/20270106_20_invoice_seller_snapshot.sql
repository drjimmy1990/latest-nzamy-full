-- =============================================================================
-- Migration: 20270106_20_invoice_seller_snapshot.sql
--            (review note S1-d; verify id: invoice_seller_snapshot)
-- =============================================================================
-- PURPOSE
--   A paid platform order is the platform's simplified tax invoice; its number
--   is payment_orders.receipt_number, given by claim_payment_order()
--   (20261022_30) at the moment the payment is claimed. The seller printed on
--   it — legal name, CR, VAT number, address — and the ZATCA QR built from the
--   name and VAT number were read from platform_settings.billing_company at
--   DISPLAY time (src/lib/payments/billingCore.ts readReceiptWith /
--   readOrderAsStaffWith → billingView.ts receiptView). So every change of the
--   settings rewrote every invoice already issued — 20261208_31's own header
--   says it: «past receipts re-render with the new name / address / CR».
--   A tax invoice must keep the seller it was issued with.
--
--   This file:
--   1. public.payment_orders_seller_snapshot() — SECURITY DEFINER,
--      search_path '' — and the BEFORE INSERT OR UPDATE trigger
--      trg_payment_orders_seller_snapshot on payment_orders:
--        * at the issue moment of a PLATFORM invoice (receipt_number set on
--          this write, merchant = 'platform') it writes
--            metadata.seller_snapshot = {company: <billing_company as it is
--            now, or null when there is no such row>, taken_at: now()}
--          — so claim_payment_order's own UPDATE carries it, and the row it
--          returns already holds it. claim_payment_order itself is NOT
--          changed;
--        * once written, every later write keeps it as it was (a merge patch
--          — merge_payment_order_metadata is `metadata || patch` — or a
--          wholesale metadata write cannot drop or edit it), the same rule
--          20261030_12 applies to metadata.buyer_snapshot;
--        * at any other moment a seller_snapshot key arriving from outside is
--          dropped, so an invoice issued before this file never gets one
--          after the fact;
--        * it never raises: a failed read of the settings is a WARNING, the
--          payment is still claimed, and no snapshot is invented (the page
--          then reads the settings, as it does today).
--      `company: null` is a snapshot too: the invoice was issued with no
--      seller data, and a company filled in later must not turn it into a
--      tax invoice.
--   2. Raising verify.
--
--   The page reads the snapshot when the key is there and the current
--   settings only when it is absent (src/lib/payments/invoiceSeller.ts).
--
-- WHAT IT DOES NOT DO
--   * No backfill. An invoice issued before this file has no snapshot and
--     keeps reading the current settings, exactly as today: its real
--     issue-time seller is not recorded anywhere (billing_company was
--     rewritten by 20261208_31 and in /dashboard/admin/settings), so stamping
--     today's values on it would freeze a guess. See the S1-d report.
--   * Credit notes (payment_credit_notes) and the free-activation receipts
--     still read the current settings (billingCore.readCreditNoteWith /
--     readCompany). Not in this note.
--   * No column, no grant: metadata is already service-role only (20261022_10
--     grants authenticated a column list without it).
--
-- ORDER: after 20261022_10 / 20261022_30. Either order with the deploy: the
--   code reads metadata->seller_snapshot, which is simply absent before this
--   file runs (the page then reads the settings, as today).
-- SAFE TO RE-RUN: yes (create or replace / drop trigger if exists).
-- RUN: docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 \
--        < supabase/migrations/20270106_20_invoice_seller_snapshot.sql
--   Expect: NOTICE  20270106_20 verify: OK …
-- DOCKER: supabase/tests/rls/invoice_seller_snapshot.test.sql (its header has
--   the chain and the negative control).
-- ROLLBACK (the snapshots already written stay in metadata, unread by nothing
--   but the page):
--   drop trigger if exists trg_payment_orders_seller_snapshot on public.payment_orders;
--   drop function if exists public.payment_orders_seller_snapshot();
-- =============================================================================

SET search_path = public, extensions;

begin;
set local lock_timeout = '10s';

-- ── 0. Prerequisites ─────────────────────────────────────────────────────────
do $pre$
declare c text;
begin
  if to_regclass('public.payment_orders') is null then
    raise exception '20270106_20: public.payment_orders does not exist — run 20261022_10 first';
  end if;
  foreach c in array array['merchant', 'receipt_number', 'metadata'] loop
    if not exists (select 1 from pg_catalog.pg_attribute
                    where attrelid = 'public.payment_orders'::regclass and attname = c and not attisdropped) then
      raise exception '20270106_20: public.payment_orders.% is missing', c;
    end if;
  end loop;
  if to_regclass('public.platform_settings') is null then
    raise exception '20270106_20: public.platform_settings does not exist';
  end if;
end
$pre$;

-- ── 1. The snapshot ──────────────────────────────────────────────────────────
create or replace function public.payment_orders_seller_snapshot()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_company jsonb;
begin
  -- written once: no later write drops or edits it
  if tg_op = 'UPDATE' and coalesce(old.metadata, '{}'::jsonb) ? 'seller_snapshot' then
    new.metadata := coalesce(new.metadata, '{}'::jsonb)
                    || pg_catalog.jsonb_build_object('seller_snapshot', old.metadata -> 'seller_snapshot');
    return new;
  end if;

  -- the issue moment of a platform invoice: its number is given on this write
  if new.merchant = 'platform' and new.receipt_number is not null
     and (tg_op = 'INSERT' or old.receipt_number is null) then
    begin
      select s.value into v_company
        from public.platform_settings s
       where s.key = 'billing_company';
      new.metadata := (coalesce(new.metadata, '{}'::jsonb) - 'seller_snapshot')
                      || pg_catalog.jsonb_build_object('seller_snapshot', pg_catalog.jsonb_build_object(
                           'company', case when pg_catalog.jsonb_typeof(v_company) = 'object'
                                           then v_company else 'null'::jsonb end,
                           'taken_at', pg_catalog.now()));
      return new;
    exception when others then
      -- Never block a payment: this runs inside claim_payment_order's UPDATE.
      -- No snapshot is invented; the page reads the settings for this order.
      raise warning 'payment_orders_seller_snapshot: % (%) — order % (receipt %) claimed without a seller snapshot',
        sqlerrm, sqlstate, new.id, new.receipt_number;
    end;
  end if;

  -- any other moment: a seller snapshot is never written from outside
  if coalesce(new.metadata, '{}'::jsonb) ? 'seller_snapshot' then
    new.metadata := new.metadata - 'seller_snapshot';
  end if;
  return new;
end
$fn$;

comment on function public.payment_orders_seller_snapshot() is
  'S1-d (20270106_20): BEFORE INSERT OR UPDATE on payment_orders — when a platform order gets its receipt_number (the tax invoice is issued), metadata.seller_snapshot = {company: platform_settings.billing_company now (or null), taken_at}; kept as written on every later write; never written at any other moment. Never raises.';

revoke all on function public.payment_orders_seller_snapshot() from public;
do $g$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.payment_orders_seller_snapshot() from anon';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function public.payment_orders_seller_snapshot() from authenticated';
  end if;
end
$g$;

drop trigger if exists trg_payment_orders_seller_snapshot on public.payment_orders;
create trigger trg_payment_orders_seller_snapshot
  before insert or update on public.payment_orders
  for each row execute function public.payment_orders_seller_snapshot();

comment on trigger trg_payment_orders_seller_snapshot on public.payment_orders is
  'SELLER SNAPSHOT since 20270106_20 (review note S1-d) — read by _verify.sql.';

-- ── 2. Verify — raises, so the transaction rolls back ────────────────────────
do $v$
declare
  fn      constant text := 'public.payment_orders_seller_snapshot()';
  r       text;
  cfg     text[];
  owner   text;
  missing text := '';
begin
  if not exists (select 1 from pg_catalog.pg_trigger t
                  where t.tgrelid = 'public.payment_orders'::regclass
                    and t.tgname = 'trg_payment_orders_seller_snapshot'
                    and not t.tgisinternal and t.tgenabled <> 'D'
                    and (t.tgtype & 31) = 23         -- ROW | BEFORE | INSERT | UPDATE
                    and t.tgfoid = fn::regprocedure) then
    missing := missing || ' trg_payment_orders_seller_snapshot is missing, disabled, or not BEFORE INSERT OR UPDATE FOR EACH ROW;';
  end if;

  select p.proconfig, pg_catalog.pg_get_userbyid(p.proowner) into cfg, owner
    from pg_catalog.pg_proc p where p.oid = fn::regprocedure;
  if not (select prosecdef from pg_catalog.pg_proc where oid = fn::regprocedure)
     or cfg is null or not ('search_path=""' = any (cfg)) then
    missing := missing || format(' %s is not SECURITY DEFINER with search_path '''';', fn);
  end if;
  if not exists (select 1 from pg_catalog.pg_roles where rolname = owner and (rolsuper or rolbypassrls))
     and not pg_catalog.has_table_privilege(owner, 'public.platform_settings', 'SELECT') then
    missing := missing || format(' the function owner %s cannot read platform_settings — every invoice would be issued without a snapshot;', owner);
  end if;

  foreach r in array array['public', 'anon', 'authenticated'] loop
    if (r = 'public' or exists (select 1 from pg_catalog.pg_roles where rolname = r))
       and pg_catalog.has_function_privilege(r, fn, 'EXECUTE') then
      missing := missing || format(' %s can EXECUTE %s;', r, fn);
    end if;
  end loop;

  if missing <> '' then
    raise exception '20270106_20 verify FAILED:%', missing;
  end if;
  raise notice '20270106_20 verify: OK — a platform invoice gets metadata.seller_snapshot when claim_payment_order numbers it, kept as written afterwards (definer %); no API EXECUTE; no existing order changed', owner;
end
$v$;

commit;
