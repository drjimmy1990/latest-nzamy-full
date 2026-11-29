-- =============================================================================
-- Migration: 20261215_20_admin_payment_links.sql   (verify id: l20_paylinks)
-- =============================================================================
-- PURPOSE (batch l20, L20-08 — owner package of 28 Nov, §8; owner ٢٤٣ / ٢٥٤)
--   «منشئ روابط السداد المباشرة من لوحة الإدارة»: a super admin creates a
--   Moyasar invoice (a hosted payment link) for a consultation, a legal
--   representation, a direct contract or any custom amount, sends the link to
--   the client, and the platform follows it to paid / canceled / expired.
--   A paid link never touches subscriptions, points or orders: it is money
--   received against a reference, with an online receipt number.
--
-- WHAT IT CREATES (idempotent — safe to run any number of times)
--   1. public.admin_payment_link_ref_seq + public.next_payment_link_reference()
--      → 'NZY-PAY-<Riyadh year>-<at least 4 digits>' (one sequence for all
--      years; never max + 1, so two admins never get the same reference).
--      SECURITY DEFINER, search_path '', service role only.
--   2. public.admin_payment_links — one row per link. Amounts in halalas with
--      CHECKs (subtotal > 0, vat >= 0, total = subtotal + vat, total >= 100 —
--      Moyasar's minimum), vat_mode inclusive | exclusive |
--      agency_pass_through_234, status = Moyasar's invoice statuses
--      (initiated, paid, failed, refunded, canceled, on_hold, expired, voided —
--      «canceled» with one L, as Moyasar spells it), mode test | live,
--      reference_code / moyasar_invoice_id / receipt_number UNIQUE,
--      public_token (random, for the public result page), the creator and the
--      canceller. updated_at trigger. RLS on, NO policy: anon and
--      authenticated hold nothing (revoked); only the server (service role)
--      reads or writes — the admin routes are super_admin-only.
--   3. public.admin_payment_link_apply(p_link, p_status, p_payment_id,
--        p_paid_at, p_amount, p_currency, p_mode, p_actor) → jsonb,
--      SECURITY DEFINER, search_path '', service role only. Under a row lock:
--        * 'paid'  — refused (result 'mismatch', review_note set) unless the
--          amount, currency and mode the server re-fetched from Moyasar equal
--          the row's; else status paid, paid_at, the payment id and
--          receipt_number = coalesce(receipt_number, public.next_receipt_number())
--          (the same «NZ-<year>-<n>» sequence as paid orders), only when not
--          already paid → result 'paid' with newly_paid true exactly once;
--        * 'refunded' / 'voided' — only from paid (the receipt number stays);
--        * any open status — never downgrades a paid / refunded / voided link;
--          'canceled' stamps canceled_at / canceled_by.
--      Every call stamps last_synced_at.
--   Every new object carries the literal "20261215_20" in its comment — the
--   marker the verify block reads.
--
-- PREREQUISITES (the file stops with a clear message without them):
--   20261022_10 (public.next_receipt_number(), public.handle_updated_at()),
--   public.service_requests (20260518).
-- ORDER: BEFORE or AFTER the deploy. Before it runs, the admin screen answers
--   «روابط السداد غير متاحة حالياً» (503) and the webhook falls through to the
--   ordinary order path exactly as today (a missing table is not an error
--   there). Run it before announcing the screen.
-- SAFE TO RE-RUN: yes (if not exists / create or replace / drop … if exists).
-- ROLLBACK (only with the owner's yes — it deletes the payment-link records):
--   drop function if exists public.admin_payment_link_apply(uuid, text, text, timestamptz, integer, text, text, uuid);
--   drop table if exists public.admin_payment_links;
--   drop function if exists public.next_payment_link_reference();
--   drop sequence if exists public.admin_payment_link_ref_seq;
-- =============================================================================

begin;
set local lock_timeout = '5s';

do $pre$
begin
  if to_regprocedure('public.next_receipt_number()') is null then
    raise exception '20261215_20: public.next_receipt_number() is missing (run 20261022_10_payments_core.sql first)';
  end if;
  if to_regprocedure('public.handle_updated_at()') is null then
    raise exception '20261215_20: public.handle_updated_at() is missing';
  end if;
  if to_regclass('public.service_requests') is null then
    raise exception '20261215_20: public.service_requests is missing';
  end if;
end
$pre$;

-- ── 1. reference codes ─────────────────────────────────────────────────────
create sequence if not exists public.admin_payment_link_ref_seq;
revoke all on sequence public.admin_payment_link_ref_seq from public, anon, authenticated;
grant usage on sequence public.admin_payment_link_ref_seq to service_role;
comment on sequence public.admin_payment_link_ref_seq is
  '20261215_20 (L20-08): payment-link reference numbers. Service role only.';

create or replace function public.next_payment_link_reference()
returns text
language sql
volatile
security definer
set search_path = ''
as $$
  select 'NZY-PAY-' || to_char(now() at time zone 'Asia/Riyadh', 'YYYY')
         || '-' || lpad(n::text, greatest(4, length(n::text)), '0')
    from (select nextval('public.admin_payment_link_ref_seq') as n) s;
$$;
comment on function public.next_payment_link_reference() is
  '20261215_20 (L20-08): next payment-link reference, NZY-PAY-<Riyadh year>-<at least 4 digits>. Service role only.';
revoke all on function public.next_payment_link_reference() from public, anon, authenticated;
grant execute on function public.next_payment_link_reference() to service_role;

-- ── 2. admin_payment_links ─────────────────────────────────────────────────
create table if not exists public.admin_payment_links (
  id                  uuid primary key default gen_random_uuid(),
  reference_code      text not null default public.next_payment_link_reference()
                        constraint admin_payment_links_reference_code_key unique,
  public_token        text not null default replace(gen_random_uuid()::text, '-', ''),
  purpose             text not null
                        constraint admin_payment_links_purpose_check
                        check (purpose in ('consultation', 'legal_representation', 'direct_contract', 'custom')),
  title               text not null constraint admin_payment_links_title_check check (length(btrim(title)) between 1 and 200),
  description         text not null constraint admin_payment_links_description_check check (length(btrim(description)) between 1 and 500),
  internal_notes      text null,
  customer_name       text not null constraint admin_payment_links_customer_name_check check (length(btrim(customer_name)) between 1 and 120),
  customer_phone      text null,
  customer_email      text null,
  user_id             uuid null references auth.users(id) on delete set null,
  service_request_id  text null references public.service_requests(id) on delete set null,
  subtotal_halalas    integer not null constraint admin_payment_links_subtotal_check check (subtotal_halalas > 0),
  vat_mode            text not null
                        constraint admin_payment_links_vat_mode_check
                        check (vat_mode in ('inclusive', 'exclusive', 'agency_pass_through_234')),
  vat_rate            numeric(4,3) not null default 0.15
                        constraint admin_payment_links_vat_rate_check check (vat_rate in (0, 0.15)),
  vat_halalas         integer not null constraint admin_payment_links_vat_check check (vat_halalas >= 0),
  total_halalas       integer not null,
  currency            text not null default 'SAR' constraint admin_payment_links_currency_check check (currency = 'SAR'),
  moyasar_invoice_id  text null constraint admin_payment_links_moyasar_invoice_id_key unique,
  moyasar_payment_id  text null,
  payment_url         text null constraint admin_payment_links_payment_url_check check (payment_url is null or payment_url like 'https://%'),
  mode                text not null constraint admin_payment_links_mode_check check (mode in ('test', 'live')),
  status              text not null default 'initiated'
                        constraint admin_payment_links_status_check
                        check (status in ('initiated', 'paid', 'failed', 'refunded', 'canceled', 'on_hold', 'expired', 'voided')),
  failure_message     text null,
  review_note         text null,
  expires_at          timestamptz null,
  paid_at             timestamptz null,
  refunded_at         timestamptz null,
  receipt_number      text null constraint admin_payment_links_receipt_number_key unique,
  created_by          uuid null references auth.users(id) on delete set null,
  canceled_by         uuid null references auth.users(id) on delete set null,
  canceled_at         timestamptz null,
  last_synced_at      timestamptz null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint admin_payment_links_total_check
    check (total_halalas = subtotal_halalas + vat_halalas and total_halalas >= 100),
  constraint admin_payment_links_pass_through_check
    check (vat_mode <> 'agency_pass_through_234' or (vat_halalas = 0 and vat_rate = 0)),
  constraint admin_payment_links_paid_check
    check (status not in ('paid', 'refunded', 'voided') or (receipt_number is not null and paid_at is not null))
);

comment on table public.admin_payment_links is
  '20261215_20 (L20-08): admin payment links on Moyasar invoices. Service role only (super_admin routes); never grants a subscription.';

create index if not exists admin_payment_links_created_idx on public.admin_payment_links (created_at desc);
create index if not exists admin_payment_links_status_idx on public.admin_payment_links (status, mode);

drop trigger if exists set_updated_at_admin_payment_links on public.admin_payment_links;
create trigger set_updated_at_admin_payment_links
  before update on public.admin_payment_links
  for each row execute function public.handle_updated_at();

alter table public.admin_payment_links enable row level security;
revoke all on public.admin_payment_links from public, anon, authenticated;
grant all on public.admin_payment_links to service_role;

-- ── 3. admin_payment_link_apply ────────────────────────────────────────────
create or replace function public.admin_payment_link_apply(
  p_link       uuid,
  p_status     text,
  p_payment_id text,
  p_paid_at    timestamptz,
  p_amount     integer,
  p_currency   text,
  p_mode       text,
  p_actor      uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  l public.admin_payment_links%rowtype;
begin
  if p_status is null or p_status not in ('initiated', 'paid', 'failed', 'refunded', 'canceled', 'on_hold', 'expired', 'voided') then
    return jsonb_build_object('result', 'invalid_status');
  end if;

  select * into l from public.admin_payment_links where id = p_link for update;
  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;

  if p_status = 'paid' then
    if l.status in ('paid', 'refunded', 'voided') then
      update public.admin_payment_links set last_synced_at = now() where id = l.id;
      return jsonb_build_object('result', 'already', 'status', l.status, 'newly_paid', false,
                                'receipt_number', l.receipt_number);
    end if;
    if p_amount is distinct from l.total_halalas or p_currency is distinct from l.currency or p_mode is distinct from l.mode then
      update public.admin_payment_links
         set review_note = left(format('Moyasar reported paid with %s %s (%s mode); the link expects %s %s (%s mode)',
                                       coalesce(p_amount::text, '?'), coalesce(p_currency, '?'), coalesce(p_mode, '?'),
                                       l.total_halalas, l.currency, l.mode), 300),
             last_synced_at = now()
       where id = l.id;
      return jsonb_build_object('result', 'mismatch', 'status', l.status, 'newly_paid', false);
    end if;
    update public.admin_payment_links
       set status = 'paid',
           paid_at = coalesce(p_paid_at, now()),
           moyasar_payment_id = coalesce(p_payment_id, moyasar_payment_id),
           receipt_number = coalesce(receipt_number, public.next_receipt_number()),
           review_note = null,
           last_synced_at = now()
     where id = l.id
     returning * into l;
    return jsonb_build_object('result', 'paid', 'status', 'paid', 'newly_paid', true,
                              'receipt_number', l.receipt_number);
  end if;

  if p_status in ('refunded', 'voided') then
    if l.status = 'paid' then
      update public.admin_payment_links
         set status = p_status, refunded_at = now(), last_synced_at = now()
       where id = l.id;
      return jsonb_build_object('result', 'changed', 'status', p_status, 'previous', l.status, 'newly_paid', false);
    end if;
    update public.admin_payment_links set last_synced_at = now() where id = l.id;
    return jsonb_build_object('result', 'kept', 'status', l.status, 'newly_paid', false);
  end if;

  -- an open status: never downgrade money that was received
  if l.status in ('paid', 'refunded', 'voided') or l.status = p_status then
    update public.admin_payment_links set last_synced_at = now() where id = l.id;
    return jsonb_build_object('result', 'kept', 'status', l.status, 'newly_paid', false);
  end if;
  update public.admin_payment_links
     set status = p_status,
         canceled_at = case when p_status = 'canceled' then now() else canceled_at end,
         canceled_by = case when p_status = 'canceled' then p_actor else canceled_by end,
         last_synced_at = now()
   where id = l.id;
  return jsonb_build_object('result', 'changed', 'status', p_status, 'previous', l.status, 'newly_paid', false);
end;
$$;
comment on function public.admin_payment_link_apply(uuid, text, text, timestamptz, integer, text, text, uuid) is
  '20261215_20 (L20-08): applies a Moyasar invoice status the server re-fetched to one payment link, under a row lock; paid only on matching amount/currency/mode, the receipt number once. Service role only.';
revoke all on function public.admin_payment_link_apply(uuid, text, text, timestamptz, integer, text, text, uuid) from public, anon, authenticated;
grant execute on function public.admin_payment_link_apply(uuid, text, text, timestamptz, integer, text, text, uuid) to service_role;

-- ── verify ─────────────────────────────────────────────────────────────────
do $verify$
declare
  missing text := '';
  p text;
  r text;
  fn text;
begin
  if to_regclass('public.admin_payment_links') is null then
    missing := missing || ' admin_payment_links is missing;';
  else
    if not coalesce((select relrowsecurity from pg_catalog.pg_class where oid = 'public.admin_payment_links'::regclass), false) then
      missing := missing || ' RLS is off on admin_payment_links;';
    end if;
    if exists (select 1 from pg_catalog.pg_policy where polrelid = 'public.admin_payment_links'::regclass) then
      missing := missing || ' admin_payment_links has a policy (it must be service role only);';
    end if;
    foreach p in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
      foreach r in array array['anon', 'authenticated'] loop
        if has_table_privilege(r, 'public.admin_payment_links', p) then
          missing := missing || format(' %s holds %s on admin_payment_links;', r, p);
        end if;
      end loop;
    end loop;
    if has_column_privilege('authenticated', 'public.admin_payment_links', 'customer_phone', 'SELECT')
       or has_column_privilege('anon', 'public.admin_payment_links', 'public_token', 'SELECT') then
      missing := missing || ' a session role can read a column of admin_payment_links;';
    end if;
    foreach r in array array['admin_payment_links_total_check', 'admin_payment_links_pass_through_check',
                             'admin_payment_links_paid_check', 'admin_payment_links_status_check',
                             'admin_payment_links_reference_code_key', 'admin_payment_links_moyasar_invoice_id_key',
                             'admin_payment_links_receipt_number_key'] loop
      if not exists (select 1 from pg_catalog.pg_constraint
                      where conrelid = 'public.admin_payment_links'::regclass and conname = r) then
        missing := missing || format(' %s is missing;', r);
      end if;
    end loop;
    if strpos(coalesce(obj_description('public.admin_payment_links'::regclass, 'pg_class'), ''), '20261215_20') = 0 then
      missing := missing || ' admin_payment_links lost its 20261215_20 comment;';
    end if;
  end if;
  if has_sequence_privilege('authenticated', 'public.admin_payment_link_ref_seq', 'USAGE')
     or has_sequence_privilege('anon', 'public.admin_payment_link_ref_seq', 'USAGE') then
    missing := missing || ' a session role can use admin_payment_link_ref_seq;';
  end if;
  foreach fn in array array['public.next_payment_link_reference()',
                            'public.admin_payment_link_apply(uuid, text, text, timestamp with time zone, integer, text, text, uuid)'] loop
    if to_regprocedure(fn) is null then
      missing := missing || format(' %s is missing;', fn);
    else
      if not coalesce((select prosecdef and proconfig @> array['search_path=""'] from pg_catalog.pg_proc
                        where oid = to_regprocedure(fn)), false) then
        missing := missing || format(' %s is not SECURITY DEFINER with search_path = '''';', fn);
      end if;
      if has_function_privilege('anon', fn, 'EXECUTE') or has_function_privilege('authenticated', fn, 'EXECUTE') then
        missing := missing || format(' %s is callable by anon / authenticated;', fn);
      end if;
      if not has_function_privilege('service_role', fn, 'EXECUTE') then
        missing := missing || format(' service_role cannot EXECUTE %s;', fn);
      end if;
      if strpos(coalesce(obj_description(to_regprocedure(fn), 'pg_proc'), ''), '20261215_20') = 0 then
        missing := missing || format(' %s lost its 20261215_20 comment;', fn);
      end if;
    end if;
  end loop;
  if to_regprocedure('public.admin_payment_link_apply(uuid, text, text, timestamp with time zone, integer, text, text, uuid)') is not null
     and position('for update' in lower(pg_get_functiondef(to_regprocedure('public.admin_payment_link_apply(uuid, text, text, timestamp with time zone, integer, text, text, uuid)')))) = 0 then
    missing := missing || ' admin_payment_link_apply lost its row lock;';
  end if;

  if missing <> '' then
    raise exception 'l20_paylinks verify:%', missing;
  end if;
  raise notice 'l20_paylinks verify: OK — admin_payment_links (RLS, service role only, amount/VAT/paid CHECKs, unique reference / invoice / receipt) + next_payment_link_reference / admin_payment_link_apply (definer, row lock, service role only)';
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20261215_20 admin payment links (Moyasar invoices, super admin only, receipt once)' as migration,
       to_regclass('public.admin_payment_links') is not null
       and to_regprocedure('public.admin_payment_link_apply(uuid, text, text, timestamp with time zone, integer, text, text, uuid)') is not null
       and not has_function_privilege('authenticated', 'public.admin_payment_link_apply(uuid, text, text, timestamp with time zone, integer, text, text, uuid)', 'EXECUTE')
       and not has_table_privilege('authenticated', 'public.admin_payment_links', 'SELECT')
       as ok, true;
