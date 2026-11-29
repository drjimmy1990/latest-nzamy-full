-- =============================================================================
-- Migration: 20261215_30_account_coupons.sql   (verify id: l20_coupons)
-- =============================================================================
-- PURPOSE (batch l20 — owner package of 28 Nov, item L20-09: one code system
-- inside the user's account — a purchase discount, free AI points, extra
-- library days stacked after the current end, or a bundle of days + points)
--
--   The l16 / l18 files already give the account box «تفعيل كود» a free-plan
--   code and a points code (20261206_30 coupon_redeem_open, once per user,
--   row lock, the 3-line free activation receipt) and a 0 SAR discount code
--   at checkout (20261208_30). This file adds the two kinds the owner asked
--   for that nothing can redeem yet, and the per-code points validity:
--
--   1. public.coupons
--        discount_type CHECK (coupons_discount_type_check) widened to
--          'percentage' | 'fixed' | 'points_grant' | 'plan_upgrade'
--          | 'library_days' | 'bundle_grant' (the older four unchanged);
--        library_days_granted int (null, or 1..3660 — the bounds of
--          library_grant_access) — the days a library-days / bundle code adds;
--        gift_points_valid_days int (null, or 1..3650) — how long the points
--          of THIS code last; null = the platform's gift_valid_days
--          (pointsSettings.readGiftValidDays, read by the server);
--        coupons_account_grant_shape_check: a library-days code carries its
--          days, a bundle code its days AND its points (> 0).
--   2. public.coupon_redemptions
--        library_days int (null) — the days a redemption added (readable by
--          its owner: the receipt names them);
--        kind CHECK widened to 'plan' | 'points' | 'library_days' | 'bundle';
--        shape CHECK rebuilt: plan (item + billing, no points / days), points
--          (points > 0, no item / days), library_days (days > 0, no item /
--          points), bundle (days > 0 and points > 0, no item). The list > 0
--          and the full-discount CHECKs (full price → 100 % → net 0, VAT 0)
--          are untouched.
--   3. public.redeem_account_coupon(p_user_id, p_code, p_list_net, p_now)
--        → jsonb, SECURITY DEFINER, search_path '', service role only. ONE
--        transaction for a library-days or a bundle code, under a row lock on
--        the coupon (two redemptions of one code queue here):
--          - the code (upper / trimmed) → invalid when unknown;
--          - a DISCOUNT code (fixed / percentage) → {status: 'discount'}:
--            never consumed here (it applies at checkout);
--          - a free-plan or points code → {status: 'other_grant'}: the l16
--            function (coupon_redeem_open) keeps redeeming those;
--          - active, inside its dates, the account type in
--            eligible_user_types, the lawyer's practice kind when the code
--            names one (metadata.lawyer_scope 'advocate' | 'consultant',
--            against lawyer_profiles.practice_kind; a missing row is an
--            advocate — the platform's existing rule), uses left
--            (used_count < max_uses), once per account (a non-void
--            redemption or a coupon_usage row → already_used; the unique keys
--            coupon_usage_coupon_user_key and coupon_redemptions_once_key
--            hold it too);
--          - then the redemption row (list = discount = p_list_net, net 0,
--            VAT 0, a receipt number), its coupon_usage row (order_id
--            'redemption:<id>', so used_count moves by its trigger), the
--            library days through library_grant_access (20261030_65: the
--            per-user lock, then the window from the END of the latest
--            running grant — the days never overlap what he holds), plan_ref
--            'lib-admin', source 'admin', reason «تفعيل بكود هدية <code>»,
--            and for a bundle the points (credit_wallet_points, source
--            'gift', the general wallet, expiring after the code's
--            gift_points_valid_days, else p_default_gift_days);
--          - answers {status: 'granted', id, kind, library_days, points,
--            starts_at, ends_at, points_expires_at, receipt_number}, or
--            {status: invalid | discount | other_grant | already_used |
--            exhausted}.
--        p_list_net (halalas > 0) is the listed value the receipt shows; the
--        server computes it from the price book (the shortest library pass on
--        sale, pro rata by day, + 1 SAR per bundle point) — never invented
--        here.
--   Every new object carries "20261215_30" in its comment (the verify marker).
--
-- PRIVILEGES: nothing to anon; authenticated gets SELECT on the one new
--   column of its own redemption rows (library_days) — never library_grant_id
--   (20261208_30's check); the function is EXECUTE for service_role only.
--   coupons stays server-only (20261026_20).
-- PREREQUISITES (the file stops with a clear message without them):
--   20261206_30 (coupon_redemptions), 20261208_30 (library_grant_id),
--   20261030_65 (library_grant_access), 20261127_40 (credit_wallet_points),
--   20261022_10 (next_receipt_number).
--
-- HOW TO RUN (on the server):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261215_30_account_coupons.sql
--   Expect: NOTICE  l20_coupons verify: OK …  and a row with `t`.
--   Rows changed: none (columns, CHECKs and a function; no data is written).
-- RUN ORDER: BEFORE THE DEPLOY of batch l20. The new code reads the two new
--   coupon columns and coupon_redemptions.library_days; before this file the
--   code box still redeems free-plan / points / discount codes (it reads the
--   coupon again without the new columns), and a library-days / bundle code
--   cannot exist (the CHECK refuses it).
-- SAFE TO RE-RUN: yes (if not exists / drop … if exists / create or replace).
-- ROLLBACK (only with the owner's yes, and only while no library-days /
--   bundle code exists — the old CHECKs refuse those rows):
--   drop function if exists public.redeem_account_coupon(uuid, text, integer, integer, timestamptz);
--   alter table public.coupons drop constraint if exists coupons_account_grant_shape_check;
--   alter table public.coupons drop constraint if exists coupons_discount_type_check;
--   alter table public.coupons add constraint coupons_discount_type_check
--     check (discount_type in ('percentage', 'fixed', 'points_grant', 'plan_upgrade'));
--   alter table public.coupons drop column if exists library_days_granted, drop column if exists gift_points_valid_days;
--   (coupon_redemptions: restore its l16 kind / shape CHECKs, then drop library_days.)
-- =============================================================================

begin;
set local lock_timeout = '5s';

do $pre$
begin
  if to_regclass('public.coupons') is null or to_regclass('public.coupon_usage') is null then
    raise exception '20261215_30: public.coupons / public.coupon_usage are missing (run 20260603_phase1_003_subscriptions_billing.sql first)';
  end if;
  if to_regclass('public.coupon_redemptions') is null then
    raise exception '20261215_30: public.coupon_redemptions is missing (run 20261206_30_pay_coupon_redemptions.sql first)';
  end if;
  if not exists (select 1 from pg_catalog.pg_attribute
                  where attrelid = 'public.coupon_redemptions'::regclass and attname = 'library_grant_id' and not attisdropped) then
    raise exception '20261215_30: coupon_redemptions.library_grant_id is missing (run 20261208_30_l18_pay_free_activation.sql first)';
  end if;
  if to_regprocedure('public.library_grant_access(uuid, text, text, integer, uuid, uuid, text, text)') is null then
    raise exception '20261215_30: public.library_grant_access is missing (run 20261030_65_library_grant_admin.sql first)';
  end if;
  if to_regprocedure('public.credit_wallet_points(uuid, integer, text, timestamp with time zone, uuid, text, text)') is null then
    raise exception '20261215_30: public.credit_wallet_points is missing (run 20261127_40_points_wallets.sql first)';
  end if;
  if to_regprocedure('public.next_receipt_number()') is null then
    raise exception '20261215_30: public.next_receipt_number() is missing (run 20261022_10_payments_core.sql first)';
  end if;
end
$pre$;

-- ── 1. coupons: the two new kinds, their days, the points' validity ─────────
alter table public.coupons add column if not exists library_days_granted int null;
alter table public.coupons add column if not exists gift_points_valid_days int null;

do $types$
declare
  r record;
  dropped int := 0;
begin
  -- the discount_type CHECK of 20260603_phase1_003 is the unnamed inline one
  -- (named coupons_discount_type_check by Postgres); found by its text, so a
  -- differently named copy is replaced too
  for r in
    select c.conname, pg_catalog.pg_get_constraintdef(c.oid) as def
      from pg_catalog.pg_constraint c
     where c.conrelid = 'public.coupons'::regclass and c.contype = 'c'
       and pg_catalog.pg_get_constraintdef(c.oid) like '%discount_type%'
       and pg_catalog.pg_get_constraintdef(c.oid) like '%plan_upgrade%'
       and pg_catalog.pg_get_constraintdef(c.oid) not like '%bundle_grant%'
  loop
    execute format('alter table public.coupons drop constraint %I', r.conname);
    dropped := dropped + 1;
  end loop;
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.coupons'::regclass and conname = 'coupons_discount_type_check') then
    alter table public.coupons add constraint coupons_discount_type_check
      check (discount_type in ('percentage', 'fixed', 'points_grant', 'plan_upgrade', 'library_days', 'bundle_grant'));
  end if;
  raise notice '20261215_30: % older discount_type CHECK(s) replaced', dropped;

  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.coupons'::regclass and conname = 'coupons_library_days_granted_check') then
    alter table public.coupons add constraint coupons_library_days_granted_check
      check (library_days_granted is null or (library_days_granted >= 1 and library_days_granted <= 3660));
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.coupons'::regclass and conname = 'coupons_gift_points_valid_days_check') then
    alter table public.coupons add constraint coupons_gift_points_valid_days_check
      check (gift_points_valid_days is null or (gift_points_valid_days >= 1 and gift_points_valid_days <= 3650));
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.coupons'::regclass and conname = 'coupons_account_grant_shape_check') then
    alter table public.coupons add constraint coupons_account_grant_shape_check
      check ((discount_type <> 'library_days' or library_days_granted is not null)
         and (discount_type <> 'bundle_grant' or (library_days_granted is not null and coalesce(points_granted, 0) > 0)));
  end if;
end
$types$;

comment on constraint coupons_discount_type_check on public.coupons is
  '20261215_30 (l20, L20-09): a purchase discount (percentage / fixed), a free plan (plan_upgrade), free points (points_grant), extra library days (library_days) or days + points (bundle_grant).';
comment on column public.coupons.library_days_granted is
  '20261215_30 (l20, L20-09): the library days a library_days / bundle_grant code adds, stacked after the end of the running grant (1..3660).';
comment on column public.coupons.gift_points_valid_days is
  '20261215_30 (l20, L20-09): how many days the points of this code last; null = the platform''s gift_valid_days.';
comment on constraint coupons_account_grant_shape_check on public.coupons is
  '20261215_30 (l20, L20-09): a library_days code carries its days; a bundle_grant code its days and its points.';

-- ── 2. coupon_redemptions: the days, the two new kinds ─────────────────────
alter table public.coupon_redemptions add column if not exists library_days int null;
comment on column public.coupon_redemptions.library_days is
  '20261215_30 (l20, L20-09): the library days a library_days / bundle redemption added (null for a plan or points redemption).';

alter table public.coupon_redemptions drop constraint if exists coupon_redemptions_kind_check;
alter table public.coupon_redemptions add constraint coupon_redemptions_kind_check
  check (kind in ('plan', 'points', 'library_days', 'bundle'));
alter table public.coupon_redemptions drop constraint if exists coupon_redemptions_shape_check;
alter table public.coupon_redemptions add constraint coupon_redemptions_shape_check
  check ((kind = 'plan' and item_id is not null and billing is not null and points is null and library_days is null)
      or (kind = 'points' and points is not null and points > 0 and item_id is null and library_days is null)
      or (kind = 'library_days' and library_days is not null and library_days > 0 and points is null and item_id is null)
      or (kind = 'bundle' and library_days is not null and library_days > 0 and points is not null and points > 0 and item_id is null));
comment on constraint coupon_redemptions_shape_check on public.coupon_redemptions is
  '20261215_30 (l20, L20-09): plan (item + billing), points (points), library_days (days), bundle (days + points) — nothing else on the row.';

-- the receipt names the days: the owner reads his own rows (20261206_30's policy)
grant select (library_days) on public.coupon_redemptions to authenticated;

-- ── 3. redeem_account_coupon ────────────────────────────────────────────────
create or replace function public.redeem_account_coupon(
  p_user_id           uuid,
  p_code              text,
  p_list_net          int default null,
  p_default_gift_days int default null,
  p_now               timestamptz default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_now      timestamptz := coalesce(p_now, pg_catalog.now());
  v_code     text := pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')));
  v_coupon   record;
  v_scope    text;
  v_kind     text;
  v_days     int;
  v_points   int;
  v_gift     int;
  v_expires  timestamptz;
  v_id       uuid;
  v_receipt  text;
  v_grant    jsonb;
  v_gid      uuid;
  v_lot      uuid;
  v_practice text;
begin
  if p_user_id is null then
    raise exception 'redeem_account_coupon: p_user_id is required' using errcode = '22023';
  end if;
  if v_code = '' then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;

  -- two redemptions of one code queue here
  select k.* into v_coupon from public.coupons k where k.code = v_code for update;
  if v_coupon.id is null then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  if v_coupon.discount_type in ('fixed', 'percentage') then
    -- a purchase discount is never consumed in the account box
    return pg_catalog.jsonb_build_object('status', 'discount', 'coupon_id', v_coupon.id);
  end if;
  if v_coupon.discount_type in ('plan_upgrade', 'points_grant') then
    return pg_catalog.jsonb_build_object('status', 'other_grant', 'coupon_id', v_coupon.id);
  end if;
  if v_coupon.discount_type not in ('library_days', 'bundle_grant') then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;

  -- once per account: an earlier redemption (any status but void) or a use
  if exists (select 1 from public.coupon_redemptions r
              where r.coupon_id = v_coupon.id and r.user_id = p_user_id and r.status <> 'void')
     or exists (select 1 from public.coupon_usage u where u.coupon_id = v_coupon.id and u.user_id = p_user_id) then
    return pg_catalog.jsonb_build_object('status', 'already_used');
  end if;

  if not v_coupon.active
     or (v_coupon.valid_from is not null and v_coupon.valid_from > v_now)
     or (v_coupon.valid_until is not null and v_coupon.valid_until < v_now) then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  if coalesce(pg_catalog.array_length(v_coupon.eligible_user_types, 1), 0) > 0
     and not exists (select 1 from public.profiles pr
                      where pr.id = p_user_id and pr.user_type = any (v_coupon.eligible_user_types)) then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  -- a licensed practising lawyer, or a legal consultant (lawyer_profiles.practice_kind)
  v_scope := v_coupon.metadata ->> 'lawyer_scope';
  if v_scope is not null then
    if v_scope not in ('advocate', 'consultant')
       or not exists (select 1 from public.profiles pr where pr.id = p_user_id and pr.user_type = 'lawyer') then
      return pg_catalog.jsonb_build_object('status', 'invalid');
    end if;
    select lp.practice_kind into v_practice from public.lawyer_profiles lp where lp.user_id = p_user_id;
    if coalesce(v_practice, 'advocate') <> v_scope then
      return pg_catalog.jsonb_build_object('status', 'invalid');
    end if;
  end if;
  if v_coupon.max_uses is not null and v_coupon.max_uses > 0
     and coalesce(v_coupon.used_count, 0) >= v_coupon.max_uses then
    return pg_catalog.jsonb_build_object('status', 'exhausted');
  end if;

  v_days := v_coupon.library_days_granted;
  if v_days is null or v_days < 1 or v_days > 3660 then
    return pg_catalog.jsonb_build_object('status', 'invalid');
  end if;
  if v_coupon.discount_type = 'bundle_grant' then
    v_kind := 'bundle';
    v_points := v_coupon.points_granted;
    if v_points is null or v_points <= 0 then
      return pg_catalog.jsonb_build_object('status', 'invalid');
    end if;
    v_gift := coalesce(v_coupon.gift_points_valid_days, p_default_gift_days);
    if v_gift is null or v_gift < 1 then
      raise exception 'redeem_account_coupon: a bundle code needs the points'' validity (gift_points_valid_days or p_default_gift_days)' using errcode = '22023';
    end if;
    v_expires := v_now + v_gift * interval '1 day';
  else
    v_kind := 'library_days';
    v_points := null;
  end if;
  if p_list_net is null or p_list_net <= 0 then
    raise exception 'redeem_account_coupon: p_list_net must be the listed value (> 0)' using errcode = '22023';
  end if;

  v_receipt := public.next_receipt_number();
  insert into public.coupon_redemptions
    (coupon_id, coupon_code, user_id, kind, item_id, billing, points, library_days,
     list_net_halalas, discount_halalas, net_halalas, vat_halalas, status, receipt_number)
  values
    (v_coupon.id, v_coupon.code, p_user_id, v_kind, null, null, v_points, v_days,
     p_list_net, p_list_net, 0, 0, 'opened', v_receipt)
  returning id into v_id;

  -- the use (coupons.used_count moves by trg_coupon_usage_count)
  insert into public.coupon_usage (coupon_id, user_id, order_id, discount_applied)
  values (v_coupon.id, p_user_id, 'redemption:' || v_id::text, p_list_net / 100.0);

  -- the days, after the end of what he holds (library_grant_access: per-user lock, then the window)
  v_grant := public.library_grant_access(p_user_id, 'lib-admin', 'admin', v_days, null, null,
                                         'تفعيل بكود هدية ' || v_coupon.code,
                                         'coupon_redemption:' || v_id::text);
  v_gid := (v_grant ->> 'id')::uuid;

  if v_kind = 'bundle' then
    v_lot := public.credit_wallet_points(p_user_id, v_points, 'gift', v_expires, null,
                                         'coupon:' || v_id::text, 'general');
  end if;

  update public.coupon_redemptions
     set status = 'granted', granted_at = v_now, library_grant_id = v_gid, points_lot_id = v_lot, updated_at = v_now
   where id = v_id;

  return pg_catalog.jsonb_build_object(
    'status', 'granted', 'id', v_id, 'kind', v_kind, 'coupon_id', v_coupon.id,
    'library_days', v_days, 'points', v_points,
    'starts_at', v_grant ->> 'starts_at', 'ends_at', v_grant ->> 'ends_at',
    'points_expires_at', v_expires, 'receipt_number', v_receipt);
end
$$;

comment on function public.redeem_account_coupon(uuid, text, integer, integer, timestamptz) is
  '20261215_30 (l20, L20-09): redeems a library_days / bundle_grant code once per account in one transaction under a row lock on the coupon — the days through library_grant_access (stacked after the running grant), the bundle''s points through credit_wallet_points — with its free-activation receipt. A discount code answers discount (never consumed); a free-plan / points code answers other_grant (coupon_redeem_open). Service role only.';
revoke all on function public.redeem_account_coupon(uuid, text, integer, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.redeem_account_coupon(uuid, text, integer, integer, timestamptz) to service_role;

-- ── verify ─────────────────────────────────────────────────────────────────
do $verify$
declare
  missing text := '';
  fn constant text := 'public.redeem_account_coupon(uuid, text, integer, integer, timestamp with time zone)';
  def text;
begin
  select pg_catalog.pg_get_constraintdef(oid) into def from pg_catalog.pg_constraint
   where conrelid = 'public.coupons'::regclass and conname = 'coupons_discount_type_check';
  if def is null or position('library_days' in def) = 0 or position('bundle_grant' in def) = 0
     or position('plan_upgrade' in def) = 0 or position('points_grant' in def) = 0 then
    missing := missing || format(' coupons_discount_type_check does not list the six kinds (%s);', coalesce(def, 'missing'));
  end if;
  if (select count(*) from pg_catalog.pg_constraint
       where conrelid = 'public.coupons'::regclass and contype = 'c'
         and pg_catalog.pg_get_constraintdef(oid) like '%plan_upgrade%') <> 1 then
    missing := missing || ' an older discount_type CHECK is still on coupons;';
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint where conrelid = 'public.coupons'::regclass and conname = 'coupons_account_grant_shape_check') then
    missing := missing || ' coupons_account_grant_shape_check is missing;';
  end if;
  if not exists (select 1 from pg_catalog.pg_attribute where attrelid = 'public.coupons'::regclass and attname = 'library_days_granted' and not attisdropped)
     or not exists (select 1 from pg_catalog.pg_attribute where attrelid = 'public.coupons'::regclass and attname = 'gift_points_valid_days' and not attisdropped) then
    missing := missing || ' coupons.library_days_granted / gift_points_valid_days is missing;';
  end if;
  select pg_catalog.pg_get_constraintdef(oid) into def from pg_catalog.pg_constraint
   where conrelid = 'public.coupon_redemptions'::regclass and conname = 'coupon_redemptions_kind_check';
  if def is null or position('bundle' in def) = 0 or position('library_days' in def) = 0 then
    missing := missing || ' coupon_redemptions_kind_check lacks library_days / bundle;';
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint where conrelid = 'public.coupon_redemptions'::regclass and conname = 'coupon_redemptions_full_discount_check')
     or not exists (select 1 from pg_catalog.pg_constraint where conrelid = 'public.coupon_redemptions'::regclass and conname = 'coupon_redemptions_list_check') then
    missing := missing || ' the full-discount / list CHECK of 20261206_30 is gone;';
  end if;
  if not has_column_privilege('authenticated', 'public.coupon_redemptions', 'library_days', 'SELECT')
     or has_column_privilege('authenticated', 'public.coupon_redemptions', 'library_grant_id', 'SELECT')
     or has_column_privilege('authenticated', 'public.coupon_redemptions', 'user_id', 'SELECT')
     or has_table_privilege('authenticated', 'public.coupon_redemptions', 'INSERT')
     or has_table_privilege('authenticated', 'public.coupon_redemptions', 'UPDATE')
     or has_table_privilege('anon', 'public.coupon_redemptions', 'SELECT')
     or has_column_privilege('anon', 'public.coupon_redemptions', 'library_days', 'SELECT') then
    missing := missing || ' coupon_redemptions privileges are not own-row read of library_days only;';
  end if;
  if to_regprocedure(fn) is null then
    missing := missing || format(' %s is missing;', fn);
  else
    if not coalesce((select prosecdef and proconfig @> array['search_path=""'] from pg_catalog.pg_proc
                      where oid = to_regprocedure(fn)), false) then
      missing := missing || ' redeem_account_coupon is not SECURITY DEFINER with search_path = '''';';
    end if;
    if has_function_privilege('anon', fn, 'EXECUTE') or has_function_privilege('authenticated', fn, 'EXECUTE')
       or not has_function_privilege('service_role', fn, 'EXECUTE') then
      missing := missing || ' redeem_account_coupon is not service_role only;';
    end if;
    if strpos(coalesce(obj_description(to_regprocedure(fn), 'pg_proc'), ''), '20261215_30') = 0 then
      missing := missing || ' redeem_account_coupon lost its 20261215_30 comment;';
    end if;
    def := pg_catalog.pg_get_functiondef(to_regprocedure(fn));
    if position('for update' in lower(def)) = 0 or position('library_grant_access' in def) = 0 then
      missing := missing || ' redeem_account_coupon lost its row lock or its stacked library grant;';
    end if;
  end if;

  if missing <> '' then
    raise exception 'l20_coupons verify:%', missing;
  end if;
  raise notice 'l20_coupons verify: OK — coupons take library_days / bundle_grant (+ days, points validity, shape CHECK); coupon_redemptions take library_days / bundle (own-row read of library_days); redeem_account_coupon (definer, row lock, once per account, stacked days, service role only)';
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20261215_30 l20 account coupons (library days / bundle codes, redeem_account_coupon)' as migration,
       to_regprocedure('public.redeem_account_coupon(uuid, text, integer, integer, timestamp with time zone)') is not null
       and not has_function_privilege('anon', 'public.redeem_account_coupon(uuid, text, integer, integer, timestamp with time zone)', 'EXECUTE')
       as ok, true;
