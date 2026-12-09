-- =============================================================================
-- Migration: 20270102_10_marketing_sign_in_rules.sql   (verify id: marketing_sign_in_rules)
-- =============================================================================
-- PURPOSE (owner reply of 8 Dec 2026, Section 1 decision 4): a «تسويق»
-- (marketing) account — an admin by profiles.user_type whose
-- platform_staff.staff_role is 'marketing' — uses its console page (the
-- WhatsApp campaigns) only with two-step sign-in, a mobile confirmed by
-- WhatsApp and a device within the limit (one mobile + one computer).
-- Two-step sign-in is the app's (src/lib/auth/marketingAccess.ts); this file
-- carries the other two into the database's own sign-in rules:
--
--   1. public.phone_otp_gate(uuid): a marketing account is held until
--      profiles.phone_verified_at is set — whatever the sign-up switch says
--      and however old the account is, before the staff exemption. Its answer
--      is then {gated: true, reason: 'marketing'} or {gated: false, reason:
--      'verified'}. /verify-phone and /api/v1/auth/phone-otp/* act on this
--      answer, so the code flow opens for exactly the account the console's
--      checklist sends there. Every other account: the same answer as before.
--   2. public.account_device_gate(uuid, text, text, text): the limit is ON for
--      a marketing account whatever the public switch says, and the
--      admin/staff exemption does not cover it. Every other account: the same
--      answer as before (switch off → 'disabled'; admin / platform_staff →
--      'exempt').
--
-- This supersedes 20261231_10's «KEPT AS THEY ARE: phone_otp_gate /
-- account_device_gate» line for these two functions.
--
-- Both bodies are re-created from production's pg_get_functiondef (read-only
-- check 2026-12-09; identical to 20261205_10 and 20261215_60). The only
-- changes are the marketing branches; every string _verify.sql pins in them
-- (l15 / l19 / l20 blocks) is kept. CREATE OR REPLACE keeps the owner, the
-- grants (service_role only) and the signatures. Idempotent; safe to run twice.
--
-- PRODUCTION FACTS (read-only, 2026-12-09): platform_staff holds one row
-- (super_admin) and no marketing account, the account device switch is off,
-- the sign-up phone switch is on. Nobody is held or limited by this file
-- today; it applies from the first marketing account on.
--
-- ORDER: after 20261205_10, 20261209_40, 20261215_60 and 20261230_10 (the
-- marketing role). Run BEFORE deploying the code of the same patch. Run as
-- supabase_admin, like every migration.
--   A later re-run of 20261205_10 (phone_otp_gate) or 20261209_40 /
--   20261215_60 (account_device_gate) puts the old body back:
--   _verify.sql «verify:marketing_sign_in_rules» turns f — run this file again.
--
-- ROLLBACK: re-run the create-or-replace blocks of public.phone_otp_gate
-- (20261205_10) and public.account_device_gate (20261215_60), then remove the
-- verify:marketing_sign_in_rules block from _verify.sql.
--
-- Docker: supabase/tests/rls/marketing_sign_in_rules.test.sql
-- =============================================================================

set lock_timeout = '5s';

begin;

-- ── 0. Prerequisites ─────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.phone_otp_gate(uuid)') is null then
    raise exception '20270102_10: public.phone_otp_gate(uuid) missing — run 20261205_10 first (this file only replaces it)';
  end if;
  if to_regprocedure('public.account_device_gate(uuid, text, text, text)') is null then
    raise exception '20270102_10: public.account_device_gate(uuid, text, text, text) missing — run 20261209_40 and 20261215_60 first';
  end if;
  if not exists (select 1 from pg_catalog.pg_attribute
                  where attrelid = to_regclass('public.library_monitor_settings')
                    and attname = 'account_device_limit_test_users' and not attisdropped) then
    raise exception '20270102_10: library_monitor_settings.account_device_limit_test_users missing — run 20261215_60 first';
  end if;
  if not exists (select 1 from pg_catalog.pg_attribute
                  where attrelid = to_regclass('public.profiles')
                    and attname = 'phone_verified_at' and not attisdropped) then
    raise exception '20270102_10: profiles.phone_verified_at missing — run 20261205_10 first';
  end if;
end
$$;

-- ── 1. phone_otp_gate: a marketing account confirms its mobile ───────────────
create or replace function public.phone_otp_gate(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_value    jsonb;
  v_enabled  boolean := false;
  v_since    timestamptz;
  v_created  timestamptz;
  v_profile  jsonb;
begin
  if p_user is null then
    return pg_catalog.jsonb_build_object('gated', false, 'reason', 'no_user');
  end if;

  select pg_catalog.to_jsonb(p.*) into v_profile from public.profiles p where p.id = p_user;

  -- 20270102_10 (owner 2026-12-08 decision 4): a «تسويق» account confirms its
  -- mobile by WhatsApp whatever the sign-up switch says and however old it is.
  -- The role holds only while the account is an admin (requireStaff's rule).
  if v_profile ->> 'user_type' = 'admin' and to_regclass('public.platform_staff') is not null then
    if exists (select 1 from public.platform_staff ps where ps.user_id = p_user and ps.staff_role = 'marketing') then
      if v_profile ->> 'phone_verified_at' is not null then
        return pg_catalog.jsonb_build_object('gated', false, 'reason', 'verified');
      end if;
      return pg_catalog.jsonb_build_object('gated', true, 'reason', 'marketing');
    end if;
  end if;

  select s.value into v_value from public.platform_settings s where s.key = 'signup_phone_otp';
  if pg_catalog.jsonb_typeof(v_value) = 'object' and pg_catalog.jsonb_typeof(v_value -> 'enabled') = 'boolean' then
    v_enabled := (v_value ->> 'enabled')::boolean;
  end if;
  begin
    v_since := (v_value ->> 'enabled_at')::timestamptz;
  exception when others then
    v_since := null;
  end;
  if not v_enabled or v_since is null then
    return pg_catalog.jsonb_build_object('gated', false, 'reason', 'off');
  end if;

  select u.created_at into v_created from auth.users u where u.id = p_user;
  if v_created is null or v_created < v_since then
    return pg_catalog.jsonb_build_object('gated', false, 'reason', 'before_switch', 'enabled_at', v_since);
  end if;

  if v_profile ->> 'user_type' = 'admin' then
    return pg_catalog.jsonb_build_object('gated', false, 'reason', 'staff');
  end if;
  if to_regclass('public.platform_staff') is not null then
    if exists (select 1 from public.platform_staff ps where ps.user_id = p_user) then
      return pg_catalog.jsonb_build_object('gated', false, 'reason', 'staff');
    end if;
  end if;
  if v_profile ->> 'is_demo' = 'true'
     or exists (select 1 from public.test_accounts t where t.user_id = p_user) then
    return pg_catalog.jsonb_build_object('gated', false, 'reason', 'test_account');
  end if;
  if v_profile ->> 'phone_verified_at' is not null then
    return pg_catalog.jsonb_build_object('gated', false, 'reason', 'verified');
  end if;
  return pg_catalog.jsonb_build_object('gated', true, 'reason', 'unverified', 'enabled_at', v_since);
end
$$;

comment on function public.phone_otp_gate(uuid) is
  'Batch l15 (20261205_10) + 20270102_10: {gated, reason} — is this account held until its mobile is confirmed by WhatsApp? A «تسويق» (marketing) admin: held until profiles.phone_verified_at is set, whatever the switch (reason marketing / verified). Everyone else: held only while signup_phone_otp is on, the account was created after the switch-on, it is not staff / a test account, and the mobile is not confirmed. Service role only.';

-- ── 2. account_device_gate: the limit applies to a marketing account ─────────
create or replace function public.account_device_gate(p_user uuid, p_device_hash text, p_label text, p_kind text)
returns table(status text, device_id uuid, device_kind text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_enabled   boolean;
  v_testers   uuid[];
  v_type      text;
  v_marketing boolean := false;
  v_label     text;
  v_kind      text;
  v_row       public.user_devices;
  v_found     boolean;
  v_taken     int;
  v_recent    int;
  v_id        uuid;
  v_idle      constant interval := interval '60 days';
begin
  if p_user is null or p_device_hash is null or p_device_hash !~ '^[0-9a-f]{64}$'
     or p_kind is null or p_kind not in ('mobile', 'desktop') then
    raise exception 'account_device_gate: invalid arguments' using errcode = '22023';
  end if;
  v_label := pg_catalog.left(coalesce(nullif(pg_catalog.btrim(p_label), ''), 'جهاز'), 120);

  -- 20270102_10 (owner 2026-12-08 decision 4): a «تسويق» account (an admin whose
  -- platform_staff role is marketing) is limited whatever the switch says and
  -- is not exempt as staff.
  select pr.user_type into v_type from public.profiles pr where pr.id = p_user;
  if v_type = 'admin' and to_regclass('public.platform_staff') is not null then
    v_marketing := exists (select 1 from public.platform_staff ps where ps.user_id = p_user and ps.staff_role = 'marketing');
  end if;

  -- l20 ٢٥٣: on for everyone (the public switch) or for the listed test accounts.
  select s.account_device_limit_enabled, s.account_device_limit_test_users into v_enabled, v_testers
    from public.library_monitor_settings s where s.id;
  if not (coalesce(v_enabled, false) or p_user = any (coalesce(v_testers, '{}'::uuid[])) or v_marketing) then
    return query select 'disabled'::text, null::uuid, null::text;
    return;
  end if;

  -- Admins and staff are exempt (owner ٢٣٣; the phone_otp_gate rule) — not a marketing account.
  if not v_marketing then
    if v_type = 'admin' then
      return query select 'exempt'::text, null::uuid, null::text;
      return;
    end if;
    if to_regclass('public.platform_staff') is not null then
      if exists (select 1 from public.platform_staff ps where ps.user_id = p_user) then
        return query select 'exempt'::text, null::uuid, null::text;
        return;
      end if;
    end if;
  end if;

  -- One decision per user at a time — the key library_device_revoke takes.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('library_device:' || p_user::text, 0));

  select d.* into v_row from public.user_devices d
   where d.user_id = p_user and d.device_hash = p_device_hash;
  v_found := found;

  -- 1. A known, active, verified device: ok, whatever its browser says now.
  if v_found and v_row.revoked_at is null and v_row.verified_at is not null then
    -- l20 ٢٥٣: an idle device (unseen for 60 days) holds no slot. It comes
    -- back only while no other non-idle confirmed device holds its class;
    -- otherwise it is released now and refused.
    if v_row.last_seen < pg_catalog.now() - v_idle then
      select pg_catalog.count(*)::int into v_taken
        from public.user_devices d
       where d.user_id = p_user
         and d.id <> v_row.id
         and d.revoked_at is null
         and d.verified_at is not null
         and d.kind = coalesce(v_row.kind, p_kind)
         and d.last_seen >= pg_catalog.now() - v_idle;
      if v_taken >= 1 then
        update public.user_devices d
           set revoked_at = pg_catalog.now(), revoked_by = null, revoke_reason = 'idle_release'
         where d.id = v_row.id;
        return query select 'refused'::text, null::uuid, coalesce(v_row.kind, p_kind);
        return;
      end if;
    end if;
    if v_row.kind is null or v_row.last_seen < now() - interval '5 minutes' or v_row.label is distinct from v_label then
      update public.user_devices d
         set kind = coalesce(d.kind, p_kind), last_seen = now(), label = v_label
       where d.id = v_row.id;
    end if;
    return query select 'ok'::text, v_row.id, coalesce(v_row.kind, p_kind);
    return;
  end if;

  -- 2. Any other device: refused at once when another CONFIRMED device holds
  --    its class (nothing is written). A row that already carries a class
  --    keeps it. l20 ٢٥٣: an idle holder (unseen for 60 days) does not count.
  v_kind := case when v_found and v_row.kind is not null then v_row.kind else p_kind end;

  select pg_catalog.count(*)::int into v_taken
    from public.user_devices d
   where d.user_id = p_user
     and d.revoked_at is null
     and d.verified_at is not null
     and d.kind = v_kind
     and d.device_hash <> p_device_hash
     and d.last_seen >= pg_catalog.now() - v_idle;

  if v_taken >= 1 then
    return query select 'refused'::text, null::uuid, v_kind;
    return;
  end if;

  -- 3. The class is free. A candidate seen first at least 2 minutes ago (or a
  --    row left waiting for an old e-mail code) is confirmed now — silently.
  --    The wait is what keeps a first device from locking itself out: when a
  --    browser's first requests run in parallel, each mints its own id and the
  --    last answer to arrive decides which id the browser keeps; only an id the
  --    browser still sends after the wait takes the slot.
  if v_found and v_row.revoked_at is null and v_row.verified_at is null
     and v_row.first_seen <= now() - interval '2 minutes' then
    update public.user_devices d
       set verified_at = now(), kind = v_kind, label = v_label, last_seen = now(), opened_at = now(),
           code_hash = null, code_expires_at = null, code_attempts = 0
     where d.id = v_row.id;
    -- l20 ٢٥٣: the idle holders of this class lose their slot now.
    update public.user_devices d
       set revoked_at = pg_catalog.now(), revoked_by = null, revoke_reason = 'idle_release'
     where d.user_id = p_user
       and d.id <> v_row.id
       and d.revoked_at is null
       and d.verified_at is not null
       and d.kind = v_kind
       and d.last_seen < pg_catalog.now() - v_idle;
    return query select 'registered'::text, v_row.id, v_kind;
    return;
  end if;

  -- 4. A recent candidate: allowed while the class is free.
  if v_found and v_row.revoked_at is null and v_row.verified_at is null then
    if v_row.last_seen < now() - interval '5 minutes' or v_row.label is distinct from v_label or v_row.kind is distinct from v_kind then
      update public.user_devices d set last_seen = now(), label = v_label, kind = v_kind where d.id = v_row.id;
    end if;
    return query select 'pending'::text, v_row.id, v_kind;
    return;
  end if;

  -- 5. A new device, or one revoked (an admin reset): a candidate from now.
  --    l19 review S4: bounded. A brand-new id first prunes this user's stale
  --    candidates (never confirmed, not revoked, first seen over a day ago),
  --    then writes nothing when 5 candidates of its class were first seen in
  --    the last 10 minutes — still allowed (its class is free), asked about
  --    again on its next request.
  if not v_found then
    delete from public.user_devices d
     where d.user_id = p_user
       and d.verified_at is null
       and d.revoked_at is null
       and d.first_seen < now() - interval '1 day';
    select pg_catalog.count(*)::int into v_recent
      from public.user_devices d
     where d.user_id = p_user
       and d.verified_at is null
       and d.revoked_at is null
       and d.kind = v_kind
       and d.first_seen > now() - interval '10 minutes';
    if v_recent >= 5 then
      return query select 'pending'::text, null::uuid, v_kind;
      return;
    end if;
  end if;
  insert into public.user_devices as d (user_id, device_hash, label, kind)
  values (p_user, p_device_hash, v_label, v_kind)
  on conflict on constraint user_devices_user_hash_key do update
     set revoked_at = null, revoked_by = null, revoke_reason = null, verified_at = null,
         label = excluded.label, kind = excluded.kind, first_seen = now(), last_seen = now(),
         code_hash = null, code_expires_at = null, code_attempts = 0
  returning d.id into v_id;
  return query select 'pending'::text, v_id, v_kind;
end;
$$;

-- ── 3. Self-check (raises) ───────────────────────────────────────────────────
do $verify$
declare
  missing text := '';
  phone   oid := to_regprocedure('public.phone_otp_gate(uuid)');
  dev     oid := to_regprocedure('public.account_device_gate(uuid, text, text, text)');
  def     text;
  fn      oid;
begin
  foreach fn in array array[phone, dev] loop
    if not (select p.prosecdef from pg_catalog.pg_proc p where p.oid = fn) then
      missing := missing || pg_catalog.format(' %s is not SECURITY DEFINER;', fn::regprocedure);
    end if;
    if not coalesce((select 'search_path=""' = any (p.proconfig) from pg_catalog.pg_proc p where p.oid = fn), false) then
      missing := missing || pg_catalog.format(' %s''s search_path is not empty;', fn::regprocedure);
    end if;
    if pg_catalog.has_function_privilege('anon', fn, 'EXECUTE')
       or pg_catalog.has_function_privilege('authenticated', fn, 'EXECUTE') then
      missing := missing || pg_catalog.format(' anon / authenticated may execute %s;', fn::regprocedure);
    end if;
  end loop;
  def := pg_catalog.pg_get_functiondef(phone);
  if pg_catalog.strpos(def, '''reason'', ''marketing''') = 0 or pg_catalog.strpos(def, 'ps.staff_role = ''marketing''') = 0 then
    missing := missing || ' phone_otp_gate has no marketing branch;';
  end if;
  def := pg_catalog.pg_get_functiondef(dev);
  if pg_catalog.strpos(def, 'or v_marketing)') = 0 or pg_catalog.strpos(def, 'if not v_marketing then') = 0 then
    missing := missing || ' account_device_gate has no marketing branch;';
  end if;
  -- the l19 / l20 pins of _verify.sql still hold
  if pg_catalog.strpos(def, 'account_device_limit_enabled') = 0 or pg_catalog.strpos(def, 'platform_staff') = 0
     or pg_catalog.strpos(def, '''exempt''') = 0 or pg_catalog.strpos(def, 'd.kind = v_kind') = 0
     or pg_catalog.strpos(def, 'v_recent >= 5') = 0 or pg_catalog.strpos(def, '''idle_release''') = 0
     or pg_catalog.strpos(def, 'interval ''60 days''') = 0 or pg_catalog.strpos(def, 'account_device_limit_test_users') = 0 then
    missing := missing || ' account_device_gate lost an l19 / l20 rule;';
  end if;
  if public.phone_otp_gate(null) ->> 'gated' <> 'false' then
    missing := missing || ' phone_otp_gate(null) is not «not gated»;';
  end if;
  if missing <> '' then
    raise exception '20270102_10 self-check failed:%', missing;
  end if;
  raise notice '20270102_10 marketing_sign_in_rules verify: OK';
end
$verify$;

commit;
