-- =============================================================================
-- Migration: 20261215_60_l20_device_self_swap.sql   (verify id: l20_devices)
-- =============================================================================
-- PURPOSE (batch l20, L20-05 / owner ٢٥٣ — 28 Nov 2026)
--   The account device limit of owner ٢٣٣ (20261209_40: one mobile + one
--   computer per account) gains the three things ٢٥٣ asks for:
--
--   1. SELF-SERVICE REMOVAL, bounded against sharing: from his settings the
--      account holder may remove ONE of his registered devices once every 30
--      days, and at most twice in any 90 days; beyond that «تواصل مع الدعم»
--      (the admin reset of 20261108_20 is unchanged).
--        public.account_device_self_remove(user, device_id, caller_hash)
--      The caller must be on one of the account's own CONFIRMED devices (his
--      device cookie's hash): a browser the limit refused — someone else who
--      knows the password — cannot evict the owner's phone. Every removal is
--      written to an append-only ledger, public.account_device_self_swaps,
--      because user_devices cannot keep the history: account_device_gate's
--      ON CONFLICT clears revoked_at / revoke_reason when a revoked device
--      comes back. An admin reset neither uses nor restores the allowance.
--        public.account_device_swap_window(user) — the allowance now (used in
--      the last 30 / 90 days and the next date a removal is allowed), for the
--      settings screen; the same function the removal decides with.
--   2. IDLE RELEASE: a confirmed device not seen for 60 days holds no slot. It
--      is decided at check time inside account_device_gate (no cron): an idle
--      holder does not count against a new device of its class; when the new
--      device is confirmed the idle one is revoked (revoke_reason
--      'idle_release'); an idle device that comes back while another
--      non-idle device holds its class is refused (and revoked), otherwise it
--      is refreshed and keeps working. Removing an idle device from the
--      settings is free (not counted).
--   3. TEST ACCOUNTS FIRST: the global switch (account_device_limit_enabled)
--      stays as it is — OFF on production, this file does not touch its
--      value or default. A new list, library_monitor_settings.
--      account_device_limit_test_users (uuid[], at most 50, empty by
--      default), turns the limit on for those accounts only, so the owner's
--      test accounts can try it before the public switch is turned on.
--
--   account_device_gate is RE-CREATED from its only earlier body
--   (20261209_40). Middle edits, all marked «l20 ٢٥٣» below:
--     - the switch is on for a user when the global switch is on OR the user
--       is in account_device_limit_test_users;
--     - step 1 (a known confirmed device): an idle one (last_seen older than
--       60 days) is refused and revoked when another non-idle confirmed
--       device holds its class;
--     - step 2 (the class count): idle holders are not counted;
--     - step 3 (a candidate confirmed after the 2-minute wait): the class's
--       idle holders are revoked ('idle_release').
--   Everything else — the 2-minute wait, the bounded candidates (l19 S4), the
--   admin / platform_staff exemption, the advisory lock — is unchanged, and
--   both older verify blocks (20261209_40's own and _verify.sql l19_devices)
--   keep passing. Do NOT re-run 20261209_40 after this file: it would put the
--   l19 body back (no idle release, no test accounts).
--
--   user_devices.revoke_reason gains 'idle_release' (the CHECK is rebuilt with
--   every value it already allowed).
--
-- WHO MAY CALL: the three functions are SECURITY DEFINER, search_path = '',
--   EXECUTE for service_role only (the app calls them from the server with
--   the user id getUser() verified). The ledger: RLS on, no anon /
--   authenticated grant. No grant to anon / authenticated changes.
--
-- HOW TO RUN (BEFORE the deploy; safe to re-run):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261215_60_l20_device_self_swap.sql
--   Expect: NOTICE  l20_devices verify: OK …  and a row with ok = t.
--   Rows changed: none (no data row is written; the switch keeps its value).
--   Before this file runs the new code keeps the l19 rule: removal from the
--   settings answers «تواصل مع إدارة نظامي» while the limit is on.
-- RUN ORDER: after 20261209_40 (on production).
-- Docker: supabase/tests/rls/l20_device_self_swap.test.sql (chain in its header).
--
-- ROLLBACK (puts the l19 rule back):
--   re-run 20261209_40_l19_account_device_limit.sql (its gate body), then
--   drop function if exists public.account_device_self_remove(uuid, uuid, text);
--   drop function if exists public.account_device_swap_window(uuid);
--   drop table if exists public.account_device_self_swaps;
--   alter table public.library_monitor_settings drop column if exists account_device_limit_test_users;
-- =============================================================================

begin;
set local lock_timeout = '5s';

-- ── 0. preconditions ─────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('public.account_device_gate(uuid,text,text,text)') is null then
    raise exception '20261215_60: run 20261209_40_l19_account_device_limit.sql first';
  end if;
  if not exists (select 1 from pg_catalog.pg_attribute
                  where attrelid = 'public.user_devices'::regclass and attname = 'kind' and not attisdropped) then
    raise exception '20261215_60: run 20261209_40_l19_account_device_limit.sql first (user_devices.kind)';
  end if;
end $$;

-- ── 1. the test accounts (٢٥٣ item 3) ────────────────────────────────────────
alter table public.library_monitor_settings
  add column if not exists account_device_limit_test_users uuid[] not null default '{}'::uuid[];

do $$
begin
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.library_monitor_settings'::regclass
                    and conname = 'library_monitor_settings_device_test_users_check') then
    alter table public.library_monitor_settings
      add constraint library_monitor_settings_device_test_users_check
      check (pg_catalog.cardinality(account_device_limit_test_users) <= 50);
  end if;
end $$;

comment on column public.library_monitor_settings.account_device_limit_test_users is
  'Owner ٢٥٣ item 3 (20261215_60): the accounts (at most 50) the device limit applies to while the public switch account_device_limit_enabled is still off — the trial before the public launch. Empty by default.';

-- ── 2. revoke_reason gains 'idle_release' ────────────────────────────────────
do $widen$
declare
  c   record;
  has boolean := false;
begin
  for c in
    select con.conname, pg_catalog.pg_get_constraintdef(con.oid) as def
      from pg_catalog.pg_constraint con
     where con.conrelid = 'public.user_devices'::regclass
       and con.contype = 'c'
       and pg_catalog.pg_get_constraintdef(con.oid) ~ '\mrevoke_reason\M'
  loop
    if pg_catalog.strpos(c.def, 'idle_release') > 0 then
      has := true;
    end if;
  end loop;
  if has then
    raise notice '20261215_60: user_devices.revoke_reason already allows idle_release — unchanged';
  else
    for c in
      select con.conname
        from pg_catalog.pg_constraint con
       where con.conrelid = 'public.user_devices'::regclass
         and con.contype = 'c'
         and pg_catalog.pg_get_constraintdef(con.oid) ~ '\mrevoke_reason\M'
    loop
      execute pg_catalog.format('alter table public.user_devices drop constraint %I', c.conname);
    end loop;
    alter table public.user_devices
      add constraint user_devices_revoke_reason_check
      check (revoke_reason is null or revoke_reason in ('self', 'other_device', 'sign_out', 'admin_reset', 'idle_release'));
  end if;
end
$widen$;

-- ── 3. the ledger of self-service removals ───────────────────────────────────
create table if not exists public.account_device_self_swaps (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  device_id   uuid references public.user_devices(id) on delete set null,
  device_kind text check (device_kind is null or device_kind in ('mobile', 'desktop')),
  removed_at  timestamptz not null default now()
);

create index if not exists account_device_self_swaps_user_at
  on public.account_device_self_swaps (user_id, removed_at desc);

comment on table public.account_device_self_swaps is
  'Owner ٢٥٣ (20261215_60): one row per device the account holder removed himself (not an idle release, not an admin reset). Append-only; account_device_self_remove reads it for the 1-per-30-days / 2-per-90-days window. Service role only.';

alter table public.account_device_self_swaps enable row level security;
revoke all on public.account_device_self_swaps from public;
do $g$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_catalog.pg_roles where rolname = r) then
      execute pg_catalog.format('revoke all on public.account_device_self_swaps from %I', r);
    end if;
  end loop;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    grant select, insert on public.account_device_self_swaps to service_role;
  end if;
end
$g$;

-- ── 4. the allowance ─────────────────────────────────────────────────────────
-- used_30 / used_90: removals in the last 30 / 90 days. next_allowed_at: NULL
-- when a removal is allowed now, else the first moment it is (the later of:
-- the newest removal + 30 days while one is within 30 days; the second newest
-- + 90 days while two are within 90 days).
create or replace function public.account_device_swap_window(p_user uuid)
returns table (used_30 int, used_90 int, next_allowed_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with w as (
    select s.removed_at
      from public.account_device_self_swaps s
     where s.user_id = p_user
       and s.removed_at > pg_catalog.now() - interval '90 days'
  ), n as (
    select greatest(
             coalesce((select pg_catalog.max(w.removed_at) + interval '30 days' from w
                        where w.removed_at > pg_catalog.now() - interval '30 days'), '-infinity'::timestamptz),
             coalesce((select w.removed_at + interval '90 days' from w
                        order by w.removed_at desc offset 1 limit 1), '-infinity'::timestamptz)) as at
  )
  select (select pg_catalog.count(*) from w where w.removed_at > pg_catalog.now() - interval '30 days')::int,
         (select pg_catalog.count(*) from w)::int,
         (select case when n.at > pg_catalog.now() then n.at end from n);
$$;

comment on function public.account_device_swap_window(uuid) is
  'Owner ٢٥٣ (20261215_60): the self-service device removals of an account in the last 30 / 90 days and the next moment one is allowed (NULL = now). Rule: one per 30 days, at most two per 90 days. Service role only.';

-- ── 5. account_device_gate (re-created from 20261209_40; edits marked l20 ٢٥٣) ─
create or replace function public.account_device_gate(
  p_user        uuid,
  p_device_hash text,
  p_label       text,
  p_kind        text)
returns table (
  status      text,
  device_id   uuid,
  device_kind text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_enabled boolean;
  v_testers uuid[];
  v_type    text;
  v_label   text;
  v_kind    text;
  v_row     public.user_devices;
  v_found   boolean;
  v_taken   int;
  v_recent  int;
  v_id      uuid;
  v_idle    constant interval := interval '60 days';
begin
  if p_user is null or p_device_hash is null or p_device_hash !~ '^[0-9a-f]{64}$'
     or p_kind is null or p_kind not in ('mobile', 'desktop') then
    raise exception 'account_device_gate: invalid arguments' using errcode = '22023';
  end if;
  v_label := pg_catalog.left(coalesce(nullif(pg_catalog.btrim(p_label), ''), 'جهاز'), 120);

  -- l20 ٢٥٣: on for everyone (the public switch) or for the listed test accounts.
  select s.account_device_limit_enabled, s.account_device_limit_test_users into v_enabled, v_testers
    from public.library_monitor_settings s where s.id;
  if not (coalesce(v_enabled, false) or p_user = any (coalesce(v_testers, '{}'::uuid[]))) then
    return query select 'disabled'::text, null::uuid, null::text;
    return;
  end if;

  -- Admins and staff are exempt (owner ٢٣٣; the phone_otp_gate rule).
  select pr.user_type into v_type from public.profiles pr where pr.id = p_user;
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

comment on function public.account_device_gate(uuid, text, text, text) is
  'Owner ٢٣٣ (20261209_40) + ٢٥٣ (20261215_60): one mobile + one computer per account — disabled (the public switch off and the user not a listed test account) / exempt (admin, platform_staff) / ok (known confirmed device, grandfathered rows included) / pending (a candidate, its class free) / registered (a candidate confirmed after 2 minutes, silently; the class''s idle holders released) / refused (its class held by another confirmed device seen in the last 60 days). Same advisory lock as library_device_revoke. Service role only.';

-- ── 6. the self-service removal ──────────────────────────────────────────────
-- status:
--   disabled             the limit is off for this user → the app keeps the free removal of owner ٤٢٧
--   exempt               admin / platform_staff        → the same
--   not_found            no such confirmed active device of this user
--   caller_unregistered  the caller's own device is not one of the account's confirmed devices
--   released_idle        the device was idle (60 days): released, not counted
--   window               the allowance is used — next_allowed_at says when (else «تواصل مع الدعم»)
--   removed              revoked and written to the ledger
create or replace function public.account_device_self_remove(
  p_user        uuid,
  p_device_id   uuid,
  p_caller_hash text)
returns table (status text, next_allowed_at timestamptz, used_30 int, used_90 int)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_enabled boolean;
  v_testers uuid[];
  v_type    text;
  v_row     public.user_devices;
  v_u30     int;
  v_u90     int;
  v_next    timestamptz;
  v_idle    constant interval := interval '60 days';
begin
  if p_user is null or p_device_id is null then
    raise exception 'account_device_self_remove: invalid arguments' using errcode = '22023';
  end if;

  select s.account_device_limit_enabled, s.account_device_limit_test_users into v_enabled, v_testers
    from public.library_monitor_settings s where s.id;
  if not (coalesce(v_enabled, false) or p_user = any (coalesce(v_testers, '{}'::uuid[]))) then
    return query select 'disabled'::text, null::timestamptz, 0, 0;
    return;
  end if;

  select pr.user_type into v_type from public.profiles pr where pr.id = p_user;
  if v_type = 'admin' then
    return query select 'exempt'::text, null::timestamptz, 0, 0;
    return;
  end if;
  if to_regclass('public.platform_staff') is not null then
    if exists (select 1 from public.platform_staff ps where ps.user_id = p_user) then
      return query select 'exempt'::text, null::timestamptz, 0, 0;
      return;
    end if;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('library_device:' || p_user::text, 0));

  select d.* into v_row from public.user_devices d
   where d.user_id = p_user and d.id = p_device_id
     and d.revoked_at is null and d.verified_at is not null;
  if not found then
    return query select 'not_found'::text, null::timestamptz, 0, 0;
    return;
  end if;

  -- From the settings of one of his own devices only (a refused browser cannot evict).
  if p_caller_hash is null or p_caller_hash !~ '^[0-9a-f]{64}$'
     or not exists (select 1 from public.user_devices d
                     where d.user_id = p_user and d.device_hash = p_caller_hash
                       and d.revoked_at is null and d.verified_at is not null) then
    return query select 'caller_unregistered'::text, null::timestamptz, 0, 0;
    return;
  end if;

  -- An idle device is released without using the allowance.
  if v_row.last_seen < pg_catalog.now() - v_idle then
    update public.user_devices d
       set revoked_at = pg_catalog.now(), revoked_by = p_user, revoke_reason = 'idle_release'
     where d.id = v_row.id;
    select w.used_30, w.used_90, w.next_allowed_at into v_u30, v_u90, v_next
      from public.account_device_swap_window(p_user) w;
    return query select 'released_idle'::text, v_next, v_u30, v_u90;
    return;
  end if;

  select w.used_30, w.used_90, w.next_allowed_at into v_u30, v_u90, v_next
    from public.account_device_swap_window(p_user) w;
  if v_next is not null or v_u30 >= 1 or v_u90 >= 2 then
    return query select 'window'::text, v_next, v_u30, v_u90;
    return;
  end if;

  update public.user_devices d
     set revoked_at = pg_catalog.now(), revoked_by = p_user,
         revoke_reason = case when d.device_hash = p_caller_hash then 'self' else 'other_device' end
   where d.id = v_row.id;
  insert into public.account_device_self_swaps (user_id, device_id, device_kind)
  values (p_user, v_row.id, v_row.kind);

  select w.used_30, w.used_90, w.next_allowed_at into v_u30, v_u90, v_next
    from public.account_device_swap_window(p_user) w;
  return query select 'removed'::text, v_next, v_u30, v_u90;
end;
$$;

comment on function public.account_device_self_remove(uuid, uuid, text) is
  'Owner ٢٥٣ (20261215_60): the account holder removes one of his confirmed devices from the settings of another (or the same) confirmed device — once per 30 days, at most twice per 90 days (account_device_self_swaps); an idle device (60 days) is released free. disabled / exempt / not_found / caller_unregistered / released_idle / window / removed. Same advisory lock as account_device_gate. Service role only.';

-- ── 7. grants ────────────────────────────────────────────────────────────────
do $gr$
declare
  fn text;
  r  text;
begin
  foreach fn in array array['public.account_device_gate(uuid, text, text, text)',
                            'public.account_device_swap_window(uuid)',
                            'public.account_device_self_remove(uuid, uuid, text)'] loop
    execute pg_catalog.format('revoke all on function %s from public', fn);
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_catalog.pg_roles where rolname = r) then
        execute pg_catalog.format('revoke all on function %s from %I', fn, r);
      end if;
    end loop;
    if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
      execute pg_catalog.format('grant execute on function %s to service_role', fn);
    end if;
  end loop;
end
$gr$;

-- ── 8. self-check ────────────────────────────────────────────────────────────
do $verify$
declare
  fn      text;
  def     text;
  r       text;
  missing text := '';
begin
  foreach fn in array array['public.account_device_gate(uuid,text,text,text)',
                            'public.account_device_swap_window(uuid)',
                            'public.account_device_self_remove(uuid,uuid,text)'] loop
    if to_regprocedure(fn) is null then
      missing := missing || pg_catalog.format(' %s is missing;', fn);
      continue;
    end if;
    if not exists (select 1 from pg_catalog.pg_proc p
                    where p.oid = to_regprocedure(fn) and p.prosecdef and p.proconfig @> array['search_path=""']) then
      missing := missing || pg_catalog.format(' %s is not SECURITY DEFINER with an empty search_path;', fn);
    end if;
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_catalog.pg_roles where rolname = r) and has_function_privilege(r, fn, 'EXECUTE') then
        missing := missing || pg_catalog.format(' %s can execute %s;', r, fn);
      end if;
    end loop;
  end loop;
  def := coalesce(pg_catalog.pg_get_functiondef(to_regprocedure('public.account_device_gate(uuid,text,text,text)')), '');
  -- the l19 rules kept (20261209_40 verify + _verify l19_devices)
  foreach fn in array array['platform_staff', '''exempt''', 'interval ''2 minutes''', 'account_device_limit_enabled',
                            'v_recent >= 5', 'first_seen < now() - interval', 'd.kind = v_kind'] loop
    if pg_catalog.strpos(def, fn) = 0 then
      missing := missing || pg_catalog.format(' the gate lost «%s»;', fn);
    end if;
  end loop;
  -- the l20 rules
  if pg_catalog.strpos(def, 'account_device_limit_test_users') = 0 then
    missing := missing || ' the gate does not read the test accounts;';
  end if;
  if pg_catalog.strpos(def, 'interval ''60 days''') = 0 or pg_catalog.strpos(def, '''idle_release''') = 0 then
    missing := missing || ' the gate has no idle release;';
  end if;
  def := coalesce(pg_catalog.pg_get_functiondef(to_regprocedure('public.account_device_self_remove(uuid,uuid,text)')), '');
  if pg_catalog.strpos(def, 'account_device_swap_window(p_user)') = 0 or pg_catalog.strpos(def, 'caller_unregistered') = 0
     or pg_catalog.strpos(def, 'insert into public.account_device_self_swaps') = 0 then
    missing := missing || ' the self removal does not use the window, the caller check and the ledger;';
  end if;
  def := coalesce(pg_catalog.pg_get_functiondef(to_regprocedure('public.account_device_swap_window(uuid)')), '');
  if pg_catalog.strpos(def, 'interval ''30 days''') = 0 or pg_catalog.strpos(def, 'interval ''90 days''') = 0 then
    missing := missing || ' the window is not 30 / 90 days;';
  end if;
  if not coalesce((select c.relrowsecurity from pg_catalog.pg_class c
                    where c.oid = to_regclass('public.account_device_self_swaps')), false) then
    missing := missing || ' account_device_self_swaps is missing or has RLS off;';
  else
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_catalog.pg_roles where rolname = r)
         and (has_table_privilege(r, 'public.account_device_self_swaps', 'SELECT')
              or has_table_privilege(r, 'public.account_device_self_swaps', 'INSERT')) then
        missing := missing || pg_catalog.format(' %s can read or write account_device_self_swaps;', r);
      end if;
    end loop;
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint con
                  where con.conrelid = 'public.user_devices'::regclass and con.contype = 'c'
                    and pg_catalog.pg_get_constraintdef(con.oid) ~ 'idle_release'
                    and pg_catalog.pg_get_constraintdef(con.oid) ~ 'admin_reset') then
    missing := missing || ' user_devices.revoke_reason does not allow idle_release (and the older reasons);';
  end if;
  if not exists (select 1 from pg_catalog.pg_attribute
                  where attrelid = 'public.library_monitor_settings'::regclass
                    and attname = 'account_device_limit_test_users' and not attisdropped) then
    missing := missing || ' library_monitor_settings.account_device_limit_test_users is missing;';
  end if;
  if missing <> '' then
    raise exception 'l20_devices verify:%', missing;
  end if;
  raise notice 'l20_devices verify: OK — self removal (1 per 30 days, 2 per 90, from an own confirmed device, ledger), idle release at 60 days, test accounts (% listed), public switch % (unchanged)',
    (select pg_catalog.cardinality(s.account_device_limit_test_users) from public.library_monitor_settings s where s.id),
    (select case when s.account_device_limit_enabled then 'ON' else 'OFF' end from public.library_monitor_settings s where s.id);
end
$verify$;

commit;

notify pgrst, 'reload schema';

-- The SQL editor hides NOTICEs — read this row: ok must be t.
select '20261215_60 l20 devices: self removal 1/30 days + 2/90 days, idle release at 60 days, test accounts first (public switch unchanged)' as migration,
       coalesce(to_regprocedure('public.account_device_self_remove(uuid,uuid,text)') is not null
                and to_regprocedure('public.account_device_swap_window(uuid)') is not null
                and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.account_device_gate(uuid,text,text,text)')), '''idle_release''') > 0
                and not has_function_privilege('authenticated', to_regprocedure('public.account_device_self_remove(uuid,uuid,text)'), 'EXECUTE'), false) as ok;
