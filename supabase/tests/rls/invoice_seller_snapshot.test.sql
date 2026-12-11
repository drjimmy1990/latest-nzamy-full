-- invoice_seller_snapshot.test.sql — proves 20270106_20 (review note S1-d: a
-- platform tax invoice keeps the seller details it was issued with).
--
-- CHAIN (run.sh; the rules ask for postgres:15). The migration runs TWICE
-- (idempotent). The chain is accounts_firms_owner_answers.test.sql's (it
-- builds payment_orders and 20261030_12's trg_payment_orders_keep_tax_invoice,
-- the buyer_snapshot keeper this trigger sits beside), plus 20261022_30 (the
-- issue path, claim_payment_order). From the repo root:
--   T=supabase/tests/rls; M=supabase/migrations; PG_IMAGE=postgres:15-alpine bash $T/run.sh \
--     $T/prelude_lawyer_profiles_live.sql $T/prelude_signup_metadata_live.sql \
--     $M/20261016_10_lawyer_profiles_select_column_lock.sql $M/20261019_20_lawyer_practice_kind.sql \
--     $T/prelude_case_tables_real.sql $M/20260903_phase1_case_tables.sql \
--     $M/20260903_phase2_clients_and_firm_membership.sql $M/20260904_phase5_deadline_radar.sql \
--     $M/20261019_21_consultant_court_write_guard.sql $M/20260905_phase3_consultations_and_contracts.sql \
--     $M/20260910_case_notes.sql $M/20261017_41_notes_visibility_case_team.sql $T/prelude_attachments_live.sql \
--     $M/20261025_51_soft_delete_case_notes_docs.sql $M/20261025_31_dashboard_notes.sql \
--     $M/20261025_32_case_tracking_links.sql $M/20260603_phase1_003_subscriptions_billing.sql \
--     $M/20260627_platform_settings.sql $M/20261019_10_library_access_grants.sql $M/20261022_10_payments_core.sql \
--     $M/20260706_entitlement_requests.sql $T/prelude_storage_objects_stub.sql \
--     $M/20261026_70_account_deletion.sql $M/20261026_70_account_deletion.sql \
--     supabase/storage_policies_documents.sql \
--     $T/prelude_accounts_firms_before.sql \
--     $M/20261030_12_accounts_firms_owner_answers.sql \
--     $M/20261022_30_claim_payment_order.sql \
--     $M/20270106_20_invoice_seller_snapshot.sql $M/20270106_20_invoice_seller_snapshot.sql \
--     $T/invoice_seller_snapshot.test.sql
--
-- NEGATIVE CONTROL (must FAIL) — the chain without the two 20270106_20 files:
--   → "T1 FAIL: the claimed order carries no seller_snapshot (the invoice
--      would read today's settings)".
--
-- Orders (user …5d01): o1 claimed with company A · o2 office order · o3 an
-- invoice paid before 20270106_20 (inserted with the trigger off) · o4
-- claimed with no billing_company row · o5 claimed while the settings cannot
-- be read · o6 claimed with the settings seeded empty (no VAT yet).
-- Every assertion RAISES on failure.
\set ON_ERROR_STOP on

insert into auth.users (id) values ('00000000-0000-0000-0000-000000005d01');
insert into public.profiles (id, user_type, display_name) values
  ('00000000-0000-0000-0000-000000005d01', 'individual', 'مشترٍ');

update public.platform_settings
   set value = '{"legal_name_ar":"شركة أ","cr_number":"1010000001","vat_number":"300000000000003","address_ar":"الرياض"}'::jsonb
 where key = 'billing_company';

insert into public.payment_orders (id, user_id, merchant, kind, item_id, billing, net_halalas, vat_halalas, total_halalas, vat_mode, status)
values ('00000000-0000-0000-0000-0000000005a1', '00000000-0000-0000-0000-000000005d01', 'platform', 'plan', 'lawyer-pro', 'monthly', 10000, 1500, 11500, 'exclusive', 'initiated'),
       ('00000000-0000-0000-0000-0000000005a2', '00000000-0000-0000-0000-000000005d01', 'office',   'service', 'office-fee', 'once', 10000, 1500, 11500, 'exclusive', 'initiated');

-- T1 the issue path: claim_payment_order snapshots the seller, in the row it returns
do $$
declare
  rec  record;
  n    int := 0;
begin
  for rec in select * from public.claim_payment_order('00000000-0000-0000-0000-0000000005a1', 'pay_1', true) loop
    n := n + 1;
    if rec.receipt_number is null or rec.status <> 'paid' then
      raise exception 'T1 FAIL: the claim returned (%, %), expected a paid order with a receipt number', rec.status, rec.receipt_number;
    end if;
    if not (coalesce(rec.metadata, '{}'::jsonb) ? 'seller_snapshot') then
      raise exception 'T1 FAIL: the claimed order carries no seller_snapshot (the invoice would read today''s settings)';
    end if;
    if rec.metadata #>> '{seller_snapshot,company,legal_name_ar}' is distinct from 'شركة أ'
       or rec.metadata #>> '{seller_snapshot,company,vat_number}' is distinct from '300000000000003'
       or rec.metadata #>> '{seller_snapshot,taken_at}' is null then
      raise exception 'T1 FAIL: the snapshot is %', rec.metadata -> 'seller_snapshot';
    end if;
  end loop;
  if n <> 1 then raise exception 'T1 FAIL: the claim returned % rows, expected 1', n; end if;
  -- a second claim of the same order is still a no-op (zero rows)
  select count(*) into n from public.claim_payment_order('00000000-0000-0000-0000-0000000005a1', 'pay_1', true);
  if n <> 0 then raise exception 'T1 FAIL: a second claim returned % rows', n; end if;
  raise notice 'T1 PASS: claim_payment_order returns its one paid row with metadata.seller_snapshot = {company: the settings of now, taken_at}; a second claim returns none';
end $$;

-- T2 the settings change; the issued invoice does not
update public.platform_settings
   set value = '{"legal_name_ar":"شركة ب","cr_number":"1010000002","vat_number":"300000000000013","address_ar":"جدة"}'::jsonb
 where key = 'billing_company';
do $$
declare s jsonb;
begin
  select metadata -> 'seller_snapshot' into s from public.payment_orders where id = '00000000-0000-0000-0000-0000000005a1';
  if s #>> '{company,legal_name_ar}' is distinct from 'شركة أ' then
    raise exception 'T2 FAIL: after the settings changed the invoice reads %', s;
  end if;
  raise notice 'T2 PASS: billing_company changed to شركة ب; the invoice keeps شركة أ';
end $$;

-- T3 written once: a merge patch with a forged snapshot, a wholesale metadata
-- rewrite and a later status change all keep the original
do $$
declare s jsonb;
begin
  perform public.merge_payment_order_metadata('00000000-0000-0000-0000-0000000005a1',
    '{"seller_snapshot":{"company":{"legal_name_ar":"مزوّر"},"taken_at":"2020-01-01"},"trace":"x"}'::jsonb);
  update public.payment_orders set metadata = '{"other":1}'::jsonb where id = '00000000-0000-0000-0000-0000000005a1';
  update public.payment_orders set status = 'refunded', refunded_halalas = 11500, refunded_at = now()
   where id = '00000000-0000-0000-0000-0000000005a1';
  select metadata -> 'seller_snapshot' into s from public.payment_orders where id = '00000000-0000-0000-0000-0000000005a1';
  if s #>> '{company,legal_name_ar}' is distinct from 'شركة أ' or s ->> 'taken_at' like '2020%' then
    raise exception 'T3 FAIL: the snapshot became %', s;
  end if;
  if (select metadata ->> 'other' from public.payment_orders where id = '00000000-0000-0000-0000-0000000005a1') is distinct from '1' then
    raise exception 'T3 FAIL: the other metadata keys were not written';
  end if;
  raise notice 'T3 PASS: a forged merge, a metadata rewrite and a refund leave the snapshot as issued; other keys are written as before';
end $$;

-- T4 20261030_12's buyer_snapshot keeper still works beside it
do $$
declare m jsonb;
begin
  update public.payment_orders
     set metadata = metadata || '{"buyer_snapshot":{"user_id":"00000000-0000-0000-0000-000000005d01","name":"مشترٍ"}}'::jsonb
   where id = '00000000-0000-0000-0000-0000000005a1';
  update public.payment_orders set metadata = '{}'::jsonb where id = '00000000-0000-0000-0000-0000000005a1';
  select metadata into m from public.payment_orders where id = '00000000-0000-0000-0000-0000000005a1';
  if m #>> '{buyer_snapshot,name}' is distinct from 'مشترٍ' or m #>> '{seller_snapshot,company,legal_name_ar}' is distinct from 'شركة أ' then
    raise exception 'T4 FAIL: after a metadata wipe the row holds %', m;
  end if;
  raise notice 'T4 PASS: a metadata wipe keeps both buyer_snapshot (20261030_12) and seller_snapshot';
end $$;

-- T5 only a platform invoice: an office order gets no snapshot
do $$
declare m jsonb;
begin
  perform public.claim_payment_order('00000000-0000-0000-0000-0000000005a2', 'pay_2', true);
  select metadata into m from public.payment_orders where id = '00000000-0000-0000-0000-0000000005a2';
  if m ? 'seller_snapshot' then raise exception 'T5 FAIL: an office order got a platform seller snapshot: %', m; end if;
  raise notice 'T5 PASS: an office order (not the platform''s tax invoice) gets no seller_snapshot';
end $$;

-- T6 an invoice issued before 20270106_20 is left alone: no snapshot appears
-- later, even through a merge that carries one (the page keeps falling back
-- to the settings for it, as today)
alter table public.payment_orders disable trigger trg_payment_orders_seller_snapshot;
insert into public.payment_orders (id, user_id, merchant, kind, item_id, billing, net_halalas, vat_halalas, total_halalas,
                                   vat_mode, status, receipt_number, paid_at, live)
values ('00000000-0000-0000-0000-0000000005a3', '00000000-0000-0000-0000-000000005d01', 'platform', 'plan', 'lawyer-pro', 'monthly',
        10000, 1500, 11500, 'exclusive', 'paid', 'NZ-2026-OLD001', now() - interval '30 days', true);
alter table public.payment_orders enable trigger trg_payment_orders_seller_snapshot;
do $$
declare m jsonb;
begin
  perform public.merge_payment_order_metadata('00000000-0000-0000-0000-0000000005a3',
    '{"seller_snapshot":{"company":{"legal_name_ar":"مزوّر"}},"fulfilled":true}'::jsonb);
  update public.payment_orders set fulfilled_at = now() where id = '00000000-0000-0000-0000-0000000005a3';
  select metadata into m from public.payment_orders where id = '00000000-0000-0000-0000-0000000005a3';
  if m ? 'seller_snapshot' then raise exception 'T6 FAIL: an old invoice got a snapshot after the fact: %', m; end if;
  if m ->> 'fulfilled' is distinct from 'true' then raise exception 'T6 FAIL: the rest of the merge was lost: %', m; end if;
  raise notice 'T6 PASS: an invoice issued before this file gets no snapshot later (a merge carrying one is stripped of it, the rest kept)';
end $$;

-- T7 no billing_company row at issue time → the snapshot says so (company
-- null), so the invoice never borrows a company filled in later
insert into public.payment_orders (id, user_id, merchant, kind, item_id, billing, net_halalas, vat_halalas, total_halalas, vat_mode, status)
values ('00000000-0000-0000-0000-0000000005a4', '00000000-0000-0000-0000-000000005d01', 'platform', 'topup', 'topup-1000', 'once', 10000, 0, 10000, 'exclusive', 'initiated'),
       ('00000000-0000-0000-0000-0000000005a6', '00000000-0000-0000-0000-000000005d01', 'platform', 'topup', 'topup-1000', 'once', 10000, 0, 10000, 'exclusive', 'initiated');
create temporary table t7_saved as select * from public.platform_settings where key = 'billing_company';
delete from public.platform_settings where key = 'billing_company';
do $$
declare s jsonb;
begin
  perform public.claim_payment_order('00000000-0000-0000-0000-0000000005a4', 'pay_4', true);
  select metadata -> 'seller_snapshot' into s from public.payment_orders where id = '00000000-0000-0000-0000-0000000005a4';
  if s is null or not (s ? 'company') or jsonb_typeof(s -> 'company') <> 'null' or s ->> 'taken_at' is null then
    raise exception 'T7 FAIL: with no billing_company row the snapshot is %', s;
  end if;
  raise notice 'T7 PASS: no billing_company row → seller_snapshot {company: null, taken_at}';
end $$;
-- the seeded empty company (no VAT number yet) is kept as it was
insert into public.platform_settings (key, value)
values ('billing_company', '{"legal_name_ar": null, "cr_number": null, "vat_number": null, "address_ar": null}'::jsonb);
do $$
declare s jsonb;
begin
  perform public.claim_payment_order('00000000-0000-0000-0000-0000000005a6', 'pay_6', true);
  select metadata -> 'seller_snapshot' into s from public.payment_orders where id = '00000000-0000-0000-0000-0000000005a6';
  if jsonb_typeof(s -> 'company') <> 'object' or (s -> 'company' ->> 'vat_number') is not null then
    raise exception 'T7 FAIL: the empty company was snapshotted as %', s;
  end if;
  raise notice 'T7 PASS: an empty company (no VAT number yet) is snapshotted as it was';
end $$;
update public.platform_settings p set value = t.value from t7_saved t where p.key = 'billing_company';

-- T8 never blocks a payment: a definer that cannot read platform_settings
-- (owner moved to a role with no privileges for this block only) → WARNING,
-- the claim still returns its paid row, and no snapshot is written (the page
-- falls back)
insert into public.payment_orders (id, user_id, merchant, kind, item_id, billing, net_halalas, vat_halalas, total_halalas, vat_mode, status)
values ('00000000-0000-0000-0000-0000000005a5', '00000000-0000-0000-0000-000000005d01', 'platform', 'topup', 'topup-1000', 'once', 10000, 1500, 11500, 'exclusive', 'initiated');
create role t8_no_read nologin;
alter function public.payment_orders_seller_snapshot() owner to t8_no_read;
create temporary table t8_claim as
  select * from public.claim_payment_order('00000000-0000-0000-0000-0000000005a5', 'pay_5', true);
alter function public.payment_orders_seller_snapshot() owner to postgres;
do $$
declare rec record;
begin
  if (select count(*) from t8_claim) <> 1 then raise exception 'T8 FAIL: the claim returned no row'; end if;
  select status, receipt_number, metadata into rec from public.payment_orders where id = '00000000-0000-0000-0000-0000000005a5';
  if rec.status <> 'paid' or rec.receipt_number is null then
    raise exception 'T8 FAIL: the order is (%, %), expected paid with a receipt number', rec.status, rec.receipt_number;
  end if;
  if rec.metadata ? 'seller_snapshot' then raise exception 'T8 FAIL: a snapshot was written without reading the settings: %', rec.metadata; end if;
  raise notice 'T8 PASS: an unreadable billing_company logs a WARNING; the payment is still claimed (paid, numbered) and no snapshot is invented';
end $$;

-- T9 catalog: trigger, definer, empty search_path, no API EXECUTE; the user
-- still reads no metadata
do $$
declare
  r   text;
  cfg text[];
begin
  if not exists (select 1 from pg_trigger t
                  where t.tgrelid = 'public.payment_orders'::regclass
                    and t.tgname = 'trg_payment_orders_seller_snapshot'
                    and not t.tgisinternal and t.tgenabled <> 'D'
                    and (t.tgtype & 31) = 23            -- ROW | BEFORE | INSERT | UPDATE
                    and t.tgfoid = 'public.payment_orders_seller_snapshot()'::regprocedure) then
    raise exception 'T9 FAIL: trg_payment_orders_seller_snapshot is missing, disabled, or not BEFORE INSERT OR UPDATE FOR EACH ROW';
  end if;
  select p.proconfig into cfg from pg_proc p where p.oid = 'public.payment_orders_seller_snapshot()'::regprocedure;
  if not (select prosecdef from pg_proc where oid = 'public.payment_orders_seller_snapshot()'::regprocedure)
     or cfg is null or not ('search_path=""' = any (cfg)) then
    raise exception 'T9 FAIL: payment_orders_seller_snapshot is not SECURITY DEFINER with search_path '''' (proconfig %)', cfg;
  end if;
  foreach r in array array['public', 'anon', 'authenticated'] loop
    if has_function_privilege(r, 'public.payment_orders_seller_snapshot()', 'EXECUTE') then
      raise exception 'T9 FAIL: % can EXECUTE payment_orders_seller_snapshot', r;
    end if;
  end loop;
  if has_column_privilege('authenticated', 'public.payment_orders', 'metadata', 'SELECT') then
    raise exception 'T9 FAIL: authenticated can read payment_orders.metadata';
  end if;
  raise notice 'T9 PASS: trigger BEFORE INSERT OR UPDATE FOR EACH ROW; definer, search_path ''''; no API EXECUTE; metadata still not granted to authenticated';
end $$;
