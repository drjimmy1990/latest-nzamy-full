-- l20_admin_payment_links.test.sql — proves 20261215_20 (L20-08: admin payment
-- links on Moyasar invoices).
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first). The migration runs TWICE
-- (idempotent), with one link created and paid between nothing — the second
-- run must keep every row and grant. From the repo root:
--   R=supabase/tests/rls; M=supabase/migrations; bash $R/run.sh \
--     $M/20260603_phase1_003_subscriptions_billing.sql \
--     $M/20260627_platform_settings.sql \
--     $M/20261019_10_library_access_grants.sql \
--     $M/20261022_10_payments_core.sql \
--     $M/20261215_20_admin_payment_links.sql \
--     $M/20261215_20_admin_payment_links.sql \
--     $R/l20_admin_payment_links.test.sql
--
-- NEGATIVE CONTROL (must FAIL) — the same chain without the two 20261215_20
-- files → "T0 FAIL: public.admin_payment_links does not exist".
-- A second negative control is built in (T5): a session (authenticated / anon)
-- that tries to read the table or call the function is refused — the test
-- RAISES if it is not.
--
-- Every assertion RAISES on failure. Names and numbers are placeholders.

do $$
begin
  if to_regclass('public.admin_payment_links') is null then
    raise exception 'T0 FAIL: public.admin_payment_links does not exist (20261215_20 not applied)';
  end if;
end $$;

-- stubs.sql gives app_user / anon direct grants on every table (default
-- privileges); on the live database a session holds only what `authenticated`
-- / `anon` hold, so those direct grants are revoked here.
revoke all on public.admin_payment_links from app_user;
revoke all on sequence public.admin_payment_link_ref_seq from app_user;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000a2001'),
  ('00000000-0000-0000-0000-0000000a2002')
on conflict do nothing;

-- T1 the server creates links: reference from the sequence, token random
set role service_role;
insert into public.admin_payment_links
  (id, purpose, title, description, customer_name, customer_phone, subtotal_halalas, vat_mode, vat_rate,
   vat_halalas, total_halalas, mode, moyasar_invoice_id, payment_url, created_by)
values
  ('00000000-0000-0000-0000-00000000b001', 'consultation', 'استشارة', 'استشارة قانونية', 'عميل تجريبي', '0500000000',
   10000, 'exclusive', 0.15, 1500, 11500, 'test', 'inv_test_1', 'https://checkout.example.invalid/invoices/1',
   '00000000-0000-0000-0000-0000000a2001'),
  ('00000000-0000-0000-0000-00000000b002', 'custom', 'دفعة', 'دفعة مخصصة', 'عميل تجريبي ثان', null,
   20000, 'agency_pass_through_234', 0, 0, 20000, 'live', 'inv_test_2', 'https://checkout.example.invalid/invoices/2',
   '00000000-0000-0000-0000-0000000a2001');
reset role;

do $$
declare
  a text; b text; t text;
begin
  select reference_code, public_token into a, t from public.admin_payment_links where id = '00000000-0000-0000-0000-00000000b001';
  select reference_code into b from public.admin_payment_links where id = '00000000-0000-0000-0000-00000000b002';
  if a !~ '^NZY-PAY-[0-9]{4}-[0-9]{4,}$' or b !~ '^NZY-PAY-[0-9]{4}-[0-9]{4,}$' or a = b then
    raise exception 'T1 FAIL: reference codes % / % are not two distinct NZY-PAY-<year>-<n>', a, b;
  end if;
  if t !~ '^[0-9a-f]{32}$' then
    raise exception 'T1 FAIL: public_token % is not 32 hex characters', t;
  end if;
end $$;

-- T2 the CHECKs: total = subtotal + vat, >= 100 halalas, pass-through has no VAT
do $$
begin
  begin
    insert into public.admin_payment_links (purpose, title, description, customer_name, subtotal_halalas, vat_mode,
      vat_halalas, total_halalas, mode)
    values ('custom', 'x', 'x', 'x', 10000, 'exclusive', 1500, 11000, 'test');
    raise exception 'T2 FAIL: a total that is not subtotal + vat was accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.admin_payment_links (purpose, title, description, customer_name, subtotal_halalas, vat_mode,
      vat_rate, vat_halalas, total_halalas, mode)
    values ('custom', 'x', 'x', 'x', 99, 'agency_pass_through_234', 0, 0, 99, 'test');
    raise exception 'T2 FAIL: a total under 100 halalas was accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.admin_payment_links (purpose, title, description, customer_name, subtotal_halalas, vat_mode,
      vat_rate, vat_halalas, total_halalas, mode)
    values ('custom', 'x', 'x', 'x', 10000, 'agency_pass_through_234', 0.15, 1500, 11500, 'test');
    raise exception 'T2 FAIL: a pass-through link carried VAT';
  exception when check_violation then null;
  end;
  begin
    update public.admin_payment_links set status = 'paid' where id = '00000000-0000-0000-0000-00000000b001';
    raise exception 'T2 FAIL: a paid status without a receipt number was accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.admin_payment_links (purpose, title, description, customer_name, subtotal_halalas, vat_mode,
      vat_halalas, total_halalas, mode, status)
    values ('custom', 'x', 'x', 'x', 10000, 'exclusive', 1500, 11500, 'test', 'cancelled');
    raise exception 'T2 FAIL: the two-L spelling «cancelled» was accepted (Moyasar spells it canceled)';
  exception when check_violation then null;
  end;
end $$;

-- T3 apply: a mismatch is refused; paid twice → one receipt number; never downgraded
set role service_role;
do $$
declare
  r jsonb; r2 jsonb; n1 text; seq_before bigint; seq_after bigint;
begin
  r := public.admin_payment_link_apply('00000000-0000-0000-0000-00000000b001', 'paid', 'pay_x', now(), 11400, 'SAR', 'test', null);
  if r->>'result' <> 'mismatch' then raise exception 'T3 FAIL: a wrong amount was not refused: %', r; end if;
  r := public.admin_payment_link_apply('00000000-0000-0000-0000-00000000b001', 'paid', 'pay_x', now(), 11500, 'SAR', 'live', null);
  if r->>'result' <> 'mismatch' then raise exception 'T3 FAIL: a wrong mode was not refused: %', r; end if;
  if (select status from public.admin_payment_links where id = '00000000-0000-0000-0000-00000000b001') <> 'initiated'
     or (select review_note from public.admin_payment_links where id = '00000000-0000-0000-0000-00000000b001') is null then
    raise exception 'T3 FAIL: a mismatch changed the status or left no review note';
  end if;

  r := public.admin_payment_link_apply('00000000-0000-0000-0000-00000000b001', 'paid', 'pay_1', now(), 11500, 'SAR', 'test', null);
  if r->>'result' <> 'paid' or (r->>'newly_paid')::boolean is not true or r->>'receipt_number' !~ '^NZ-[0-9]{4}-[0-9]{6,}$' then
    raise exception 'T3 FAIL: the first paid apply answered %', r;
  end if;
  n1 := r->>'receipt_number';
  select last_value into seq_before from public.payment_receipt_seq;
  r2 := public.admin_payment_link_apply('00000000-0000-0000-0000-00000000b001', 'paid', 'pay_1', now(), 11500, 'SAR', 'test', null);
  select last_value into seq_after from public.payment_receipt_seq;
  if r2->>'result' <> 'already' or (r2->>'newly_paid')::boolean or r2->>'receipt_number' <> n1 or seq_after <> seq_before then
    raise exception 'T3 FAIL: a second paid apply was not idempotent: % (sequence % → %)', r2, seq_before, seq_after;
  end if;

  r := public.admin_payment_link_apply('00000000-0000-0000-0000-00000000b001', 'canceled', null, null, null, null, null,
                                       '00000000-0000-0000-0000-0000000a2001');
  if r->>'result' <> 'kept' or (select status from public.admin_payment_links where id = '00000000-0000-0000-0000-00000000b001') <> 'paid' then
    raise exception 'T3 FAIL: a paid link was downgraded to canceled: %', r;
  end if;

  r := public.admin_payment_link_apply('00000000-0000-0000-0000-00000000b001', 'refunded', null, null, null, null, null, null);
  if r->>'result' <> 'changed'
     or (select receipt_number from public.admin_payment_links where id = '00000000-0000-0000-0000-00000000b001') <> n1 then
    raise exception 'T3 FAIL: a refund of a paid link did not apply or lost the receipt number: %', r;
  end if;
end $$;

-- T4 cancel an open link: stamps who and when; refunded is refused when not paid
do $$
declare r jsonb;
begin
  r := public.admin_payment_link_apply('00000000-0000-0000-0000-00000000b002', 'refunded', null, null, null, null, null, null);
  if r->>'result' <> 'kept' then raise exception 'T4 FAIL: an unpaid link became refunded: %', r; end if;
  r := public.admin_payment_link_apply('00000000-0000-0000-0000-00000000b002', 'canceled', null, null, null, null, null,
                                       '00000000-0000-0000-0000-0000000a2002');
  if r->>'result' <> 'changed' then raise exception 'T4 FAIL: cancel answered %', r; end if;
  if not exists (select 1 from public.admin_payment_links where id = '00000000-0000-0000-0000-00000000b002'
                  and status = 'canceled' and canceled_at is not null
                  and canceled_by = '00000000-0000-0000-0000-0000000a2002' and last_synced_at is not null) then
    raise exception 'T4 FAIL: the canceled link lacks canceled_at / canceled_by / last_synced_at';
  end if;
  -- money that arrives after a cancel is still recorded
  r := public.admin_payment_link_apply('00000000-0000-0000-0000-00000000b002', 'paid', 'pay_2', now(), 20000, 'SAR', 'live', null);
  if r->>'result' <> 'paid' then raise exception 'T4 FAIL: a payment after cancel was not recorded: %', r; end if;
  r := public.admin_payment_link_apply('00000000-0000-0000-0000-00000000b009', 'paid', null, null, 1, 'SAR', 'test', null);
  if r->>'result' <> 'not_found' then raise exception 'T4 FAIL: an unknown link answered %', r; end if;
  r := public.admin_payment_link_apply('00000000-0000-0000-0000-00000000b002', 'cancelled', null, null, null, null, null, null);
  if r->>'result' <> 'invalid_status' then raise exception 'T4 FAIL: an unknown status answered %', r; end if;
end $$;
reset role;

-- T5 (negative control) sessions hold nothing: no read, no write, no function
set role app_user;
do $$
begin
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000a2001', true);
  begin
    perform 1 from public.admin_payment_links limit 1;
    raise exception 'T5 FAIL: authenticated read admin_payment_links';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_payment_link_apply('00000000-0000-0000-0000-00000000b002', 'paid', null, null, 20000, 'SAR', 'live', null);
    raise exception 'T5 FAIL: authenticated executed admin_payment_link_apply';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.next_payment_link_reference();
    raise exception 'T5 FAIL: authenticated executed next_payment_link_reference';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.admin_payment_links (purpose, title, description, customer_name, subtotal_halalas, vat_mode,
      vat_halalas, total_halalas, mode) values ('custom', 'x', 'x', 'x', 10000, 'exclusive', 1500, 11500, 'test');
    raise exception 'T5 FAIL: authenticated inserted a link';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

set role anon;
do $$
begin
  begin
    perform public_token from public.admin_payment_links limit 1;
    raise exception 'T5 FAIL: anon read admin_payment_links';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

select 'l20_admin_payment_links: all assertions passed' as result;
