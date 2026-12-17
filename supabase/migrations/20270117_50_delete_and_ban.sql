-- =============================================================================
-- Migration: 20270117_50_delete_and_ban.sql  (release 29, track E, item E5)
-- =============================================================================
-- PURPOSE (owner v9, decision 5, 16 Dec 2026)
--   A permanent delete frees the account's e-mail, mobile and licence number
--   and bans nobody — that stays exactly as it is. This file adds the separate,
--   explicit option «حذف نهائي + حظر دائم»: the account is deleted the same way,
--   and its identifiers stay banned so the person cannot register again.
--
--   1. public.account_bans — one open row per banned account. The identifiers
--      are kept as the freeze keeps them (readable, not hashed: 20270107_40
--      leaves them on the account's rows), because the super admin must see
--      what a ban holds before lifting it. Normalised:
--        phone_key    9665XXXXXXXX whatever the spelling typed;
--        email_key    trimmed, lower case; never the no-email placeholder;
--        licence_key  lawyer_registry_norm_licence (the key of
--                     lawyer_profiles_verified_licence_uniq).
--      No name is stored. Lifting a ban erases the identifiers it releases.
--      RLS on, no policy, service_role only.
--   2. account_ban_and_claim(actor, user, reason) — the super admin's order, in
--      ONE transaction: the ban row, its audit row, and the purge claim
--      (account_purge_claim_user, 20261026_70). A refused claim leaves no ban.
--      Refuses: an actor who is not a super_admin, a reason outside 10–300
--      characters, oneself, a staff account (an admin, a platform_staff row, or
--      an enabled team member of 20270116_10), an account with nothing to ban.
--      The app then runs the same purge the ordinary delete runs.
--   3. account_ban_lift(actor, ban, reason, identifier) — super_admin, reason
--      required, audited. No identifier = the whole ban; 'phone' / 'email' /
--      'licence' = that one only (a licence the banned person had typed may
--      belong to a real lawyer).
--   4. Who is refused — always ANOTHER account (the banned account's own rows
--      are written by its freeze and purge and never trip a guard):
--        mobile   confirmed_phone_taken (20261208_50) also answers true for a
--                 banned mobile, so the sign-up guard (20261215_41) and the
--                 confirmation guard refuse it with the existing notice;
--        e-mail   trigger trg_auth_users_account_ban on auth.users (sign-up by
--                 password or Google, and a change of e-mail);
--        licence  trigger trg_lawyer_profiles_licence_ban on lawyer_profiles
--                 (sign-up and a change of number).
--   5. signup_identity_held(email, licence) — 'email' / 'licence' / null, for
--      the sign-up form's answer after the database refused the account.
--   6. Verify block — RAISES unless all of it holds.
--
-- DATA: none. No row is read for change, changed or deleted.
-- ORDER: after 20261026_70, 20261122_40, 20261208_50, 20261215_41, 20270107_40
--   and 20270113_10 (checked below). Before or after the deploy: until it runs
--   the new option answers «needs a database update» (503) and the ordinary
--   delete works as today.
-- RUN: docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 \
--        < supabase/migrations/20270117_50_delete_and_ban.sql
--   Expect: NOTICE  delete_and_ban verify: OK …   and a final row with ok = t.
-- SAFE TO RE-RUN: yes (if not exists / create or replace / drop trigger if exists).
-- ROLLBACK (every open ban stops being enforced):
--   begin;
--   drop trigger if exists trg_auth_users_account_ban on auth.users;
--   drop trigger if exists trg_lawyer_profiles_licence_ban on public.lawyer_profiles;
--   -- then re-run section 1 of 20261208_50 (confirmed_phone_taken without the ban)
--   drop function if exists public.account_ban_email_guard(), public.account_ban_licence_guard(),
--     public.signup_identity_held(text, text), public.account_ban_lift(uuid, uuid, text, text),
--     public.account_ban_and_claim(uuid, uuid, text), public.account_banned(uuid, text, text);
--   drop table if exists public.account_bans;
--   drop function if exists public.account_ban_phone_key(text), public.account_ban_email_key(text);
--   commit;
-- TESTED: supabase/tests/rls/r29_delete_and_ban.test.sql (Docker,
--   postgres:15-alpine, this file run twice; negative control in its header).
-- =============================================================================

begin;
set local lock_timeout = '10s';

do $pre$
declare
  f text;
begin
  if to_regclass('auth.users') is null or to_regclass('public.profiles') is null
     or to_regclass('public.lawyer_profiles') is null or to_regclass('public.platform_staff') is null
     or to_regclass('public.admin_audit_events') is null or to_regclass('public.account_deletion_requests') is null then
    raise exception '20270117_50: a table this file builds on is missing (auth.users, profiles, lawyer_profiles, platform_staff, admin_audit_events, account_deletion_requests)';
  end if;
  foreach f in array array['public.confirmed_phone_taken(uuid, text)', 'public.signup_phone_unavailable(uuid, text)',
                           'public.lawyer_registry_norm_licence(text)', 'public.is_no_email(text)',
                           'public.account_purge_claim_user(uuid, uuid)'] loop
    if to_regprocedure(f) is null then
      raise exception '20270117_50: % is missing (run 20261026_70, 20261122_40, 20261208_50, 20261215_41 and 20270113_10 first)', f;
    end if;
  end loop;
end
$pre$;

-- ── 1. the bans ─────────────────────────────────────────────────────────────
create table if not exists public.account_bans (
  id          uuid primary key default gen_random_uuid(),
  account_id  uuid not null,
  phone_key   text,
  email_key   text,
  licence_key text,
  reason      text not null,
  banned_by   uuid not null,
  banned_at   timestamptz not null default now(),
  lifted_at   timestamptz,
  lifted_by   uuid,
  lift_reason text,
  constraint account_bans_reason check (length(btrim(reason)) between 10 and 300),
  constraint account_bans_lift check (num_nonnulls(lifted_at, lifted_by, lift_reason) in (0, 3)),
  constraint account_bans_holds check (lifted_at is not null or num_nonnulls(phone_key, email_key, licence_key) > 0)
);

comment on table public.account_bans is
  '20270117_50 (owner v9, decision 5): «حذف نهائي + حظر دائم» — the mobile / e-mail / licence number of an account deleted AND banned, so the person cannot register again. account_id has no foreign key: the row outlives the account. An ordinary permanent delete writes nothing here. A lifted ban keeps its dates and reasons and forgets the identifiers. Server-only: RLS on, no policy, service_role.';

create unique index if not exists account_bans_open_account on public.account_bans (account_id) where lifted_at is null;
create index if not exists account_bans_open_phone   on public.account_bans (phone_key)   where lifted_at is null;
create index if not exists account_bans_open_email   on public.account_bans (email_key)   where lifted_at is null;
create index if not exists account_bans_open_licence on public.account_bans (licence_key) where lifted_at is null;

alter table public.account_bans enable row level security;
revoke all on public.account_bans from public, anon, authenticated;
-- the app only reads it; every write goes through the two functions below
revoke all on public.account_bans from service_role;
grant select on public.account_bans to service_role;

-- ── 2. one key per identifier ───────────────────────────────────────────────
create or replace function public.account_ban_phone_key(p text)
returns text
language sql
immutable
parallel safe
set search_path to ''
as $fn$
  select case when d.v ~ '^(00)?9660?5[0-9]{8}$' or d.v ~ '^0?5[0-9]{8}$' then '966' || right(d.v, 9)
              else nullif(d.v, '') end
    from (select regexp_replace(translate(coalesce(p, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'),
                                '[^0-9]', '', 'g') as v) d
$fn$;

comment on function public.account_ban_phone_key(text) is
  '20270117_50: the one key of a mobile — a Saudi mobile in any spelling (+9665…, 009665…, 9665…, 05…, 5…, Arabic digits, spaces) → 9665XXXXXXXX; any other number → its digits; empty → null.';

create or replace function public.account_ban_email_key(p text)
returns text
language sql
immutable
parallel safe
security definer
set search_path to ''
as $fn$
  select case when public.is_no_email(p) then null else nullif(lower(btrim(p)), '') end
$fn$;

comment on function public.account_ban_email_key(text) is
  '20270117_50: the key of an e-mail — trimmed, lower case; null for an empty one and for the no-email placeholder (20270113_10), which is nobody''s address.';

-- ── 3. is this identifier banned (for another account)? ─────────────────────
create or replace function public.account_banned(p_user uuid, p_kind text, p_value text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $fn$
  select case p_kind
    when 'phone' then exists (select 1 from public.account_bans b
      where b.lifted_at is null and b.account_id is distinct from p_user
        and b.phone_key = public.account_ban_phone_key(p_value))
    when 'email' then exists (select 1 from public.account_bans b
      where b.lifted_at is null and b.account_id is distinct from p_user
        and b.email_key = public.account_ban_email_key(p_value))
    when 'licence' then exists (select 1 from public.account_bans b
      where b.lifted_at is null and b.account_id is distinct from p_user
        and b.licence_key = public.lawyer_registry_norm_licence(p_value))
    else false end
$fn$;

comment on function public.account_banned(uuid, text, text) is
  '20270117_50: an open ban of ANOTHER account holds this mobile / e-mail / licence number (kind: phone | email | licence). p_user = the account asking (null: a visitor); its own ban never answers, so the freeze and the purge of a banned account are not refused. service_role only.';

-- ── 4. the mobile: the existing rule, plus the bans ─────────────────────────
-- 20261208_50's body, unchanged, with one question before it. Used by
-- trg_phone_verified_unique, signup_phone_unavailable (trg_signup_phone_guard)
-- and profiles_no_email_phone_change.
create or replace function public.confirmed_phone_taken(p_user uuid, p_phone text)
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v text := pg_catalog.btrim(coalesce(p_phone, ''));
begin
  if v = '' then
    return false;
  end if;
  -- owner v9, decision 5 (20270117_50): a mobile under a permanent ban
  if public.account_banned(p_user, 'phone', v) then
    return true;
  end if;
  -- fold the three spellings to +9665XXXXXXXX, then compare all three
  if v ~ '^9665[0-9]{8}$' then
    v := '+' || v;
  elsif v ~ '^05[0-9]{8}$' then
    v := '+966' || pg_catalog.substr(v, 2);
  end if;
  if v !~ '^\+9665[0-9]{8}$' then
    return exists (select 1 from public.profiles p
                    where p.phone_verified_at is not null and p.id is distinct from p_user and p.phone = v);
  end if;
  return exists (select 1 from public.profiles p
                  where p.phone_verified_at is not null and p.id is distinct from p_user
                    and p.phone in (v, pg_catalog.substr(v, 2), '0' || pg_catalog.substr(v, 5)));
end
$fn$;

comment on function public.confirmed_phone_taken(uuid, text) is
  '20261208_50 (owner ٢٣٥) + 20270117_50 (owner v9, decision 5): another account already has this mobile CONFIRMED (profiles.phone + phone_verified_at; +9665… / 9665… / 05… compared alike), or it is under a permanent ban (account_bans). Used by trg_phone_verified_unique and the sign-up guard. service_role only.';

-- ── 5. the e-mail and the licence number ────────────────────────────────────
create or replace function public.account_ban_email_guard()
returns trigger
language plpgsql
security definer
set search_path to ''
as $fn$
begin
  if tg_op = 'UPDATE' and new.email is not distinct from old.email then
    return new;
  end if;
  if public.account_banned(new.id, 'email', new.email::text) then
    raise exception 'account_banned_email: this e-mail address may not open an account'
      using errcode = '23505', constraint = 'account_banned_email';
  end if;
  return new;
end
$fn$;

comment on function public.account_ban_email_guard() is
  '20270117_50: BEFORE INSERT OR UPDATE OF email on auth.users (trg_auth_users_account_ban) — refuses (23505 account_banned_email) an e-mail under a permanent ban, whatever opened the account (password, Google) and on a change of e-mail.';

drop trigger if exists trg_auth_users_account_ban on auth.users;
create trigger trg_auth_users_account_ban
  before insert or update of email on auth.users
  for each row execute function public.account_ban_email_guard();

create or replace function public.account_ban_licence_guard()
returns trigger
language plpgsql
security definer
set search_path to ''
as $fn$
begin
  if tg_op = 'UPDATE' and new.license_number is not distinct from old.license_number then
    return new;
  end if;
  if public.account_banned(new.user_id, 'licence', new.license_number) then
    raise exception 'account_banned_licence: this licence number may not be used on an account'
      using errcode = '23505', constraint = 'account_banned_licence';
  end if;
  return new;
end
$fn$;

comment on function public.account_ban_licence_guard() is
  '20270117_50: BEFORE INSERT OR UPDATE OF license_number on lawyer_profiles (trg_lawyer_profiles_licence_ban) — refuses (23505 account_banned_licence) a licence number under a permanent ban.';

-- The name sorts AFTER trg_lawyer_profiles_from_signup (20261019_20), which
-- fills the number from the sign-up form: this one sees the filled row.
drop trigger if exists trg_lawyer_profiles_licence_ban on public.lawyer_profiles;
create trigger trg_lawyer_profiles_licence_ban
  before insert or update of license_number on public.lawyer_profiles
  for each row execute function public.account_ban_licence_guard();

create or replace function public.signup_identity_held(p_email text, p_licence text)
returns text
language sql
stable
security definer
set search_path to ''
as $fn$
  select case when public.account_banned(null, 'email', p_email) then 'email'
              when public.account_banned(null, 'licence', p_licence) then 'licence' end
$fn$;

comment on function public.signup_identity_held(text, text) is
  '20270117_50: which of the two a sign-up the database refused was refused on — email | licence | null (neither is banned). Asked by the sign-up check route after a refusal. service_role only.';

-- ── 6. the super admin's two orders ─────────────────────────────────────────
create or replace function public.account_ban_and_claim(p_actor uuid, p_user uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_reason  text := btrim(coalesce(p_reason, ''));
  v_held    jsonb;
  v_phone   text;
  v_email   text;
  v_licence text;
  v_kinds   text[];
  v_ban     uuid;
begin
  if length(v_reason) not between 10 and 300 then
    raise exception using errcode = '22023', message = 'ACCOUNT_BAN_REASON';
  end if;
  perform 1 from public.platform_staff s join public.profiles p on p.id = s.user_id
    where s.user_id = p_actor and s.staff_role = 'super_admin' and p.user_type = 'admin'
    for share of s, p;
  if not found then
    raise exception using errcode = '42501', message = 'ACCOUNT_BAN_FORBIDDEN';
  end if;
  if p_user = p_actor then
    raise exception using errcode = '55000', message = 'ACCOUNT_BAN_SELF';
  end if;
  if exists (select 1 from public.platform_staff s where s.user_id = p_user)
     or exists (select 1 from public.profiles p where p.id = p_user and p.user_type = 'admin') then
    raise exception using errcode = '55000', message = 'ACCOUNT_BAN_STAFF';
  end if;
  -- A linked team lawyer (20270116_10) keeps user_type 'lawyer' and has no
  -- platform_staff row. Nothing unlinks a member: the team tools disable him
  -- (enabled = false), and only then may he be banned. The table may be absent.
  if to_regclass('public.team_controls') is not null then
    if exists (select 1 from public.team_controls c where c.user_id = p_user and c.enabled) then
      raise exception using errcode = '55000', message = 'ACCOUNT_BAN_STAFF';
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('account_ban:' || p_user::text, 0));
  select public.account_ban_email_key(u.email::text) into v_email from auth.users u where u.id = p_user;
  if not found then
    raise exception using errcode = 'P0002', message = 'ACCOUNT_BAN_NO_USER';
  end if;

  -- a delete that was blocked after its ban: the same ban goes on
  select b.id, array_remove(array[case when b.phone_key is not null then 'phone' end,
                                  case when b.email_key is not null then 'email' end,
                                  case when b.licence_key is not null then 'licence' end], null)
    into v_ban, v_kinds
    from public.account_bans b where b.account_id = p_user and b.lifted_at is null;

  if v_ban is null then
    -- what an old freeze had taken off the account (20270105_10), if it still holds it
    select r.released_identity into v_held from public.account_deletion_requests r
      where r.user_id = p_user and r.status in ('requested', 'purging', 'blocked') and r.released_identity is not null
      limit 1;
    select public.account_ban_phone_key(p.phone) into v_phone from public.profiles p where p.id = p_user;
    select public.lawyer_registry_norm_licence(lp.license_number) into v_licence from public.lawyer_profiles lp where lp.user_id = p_user;
    v_phone   := coalesce(v_phone, public.account_ban_phone_key(v_held ->> 'phone'));
    v_licence := coalesce(v_licence, public.lawyer_registry_norm_licence(v_held ->> 'license_number'));
    v_kinds := array_remove(array[case when v_phone is not null then 'phone' end,
                                  case when v_email is not null then 'email' end,
                                  case when v_licence is not null then 'licence' end], null);
    if cardinality(v_kinds) = 0 then
      raise exception using errcode = '55000', message = 'ACCOUNT_BAN_NOTHING';
    end if;
    -- one lock per number, the key the sign-up and confirmation guards take
    if v_phone is not null then
      perform pg_advisory_xact_lock(hashtextextended('confirmed_phone:' || right(v_phone, 9), 0));
    end if;
    insert into public.account_bans (account_id, phone_key, email_key, licence_key, reason, banned_by)
    values (p_user, v_phone, v_email, v_licence, v_reason, p_actor)
    returning id into v_ban;
    insert into public.admin_audit_events
      (actor_id, actor_type, action, target_type, target_id, before_state, after_state, metadata)
    values (p_actor, 'admin', 'account_banned', 'user', p_user::text, null,
      jsonb_build_object('ban_id', v_ban, 'identifiers', to_jsonb(v_kinds)),
      jsonb_build_object('reason', v_reason, 'phone_last4', right(v_phone, 4)));
  end if;

  return jsonb_build_object('ban_id', v_ban, 'identifiers', to_jsonb(v_kinds),
                            'request_id', public.account_purge_claim_user(p_user, p_actor));
end
$fn$;

comment on function public.account_ban_and_claim(uuid, uuid, text) is
  '20270117_50 (owner v9, decision 5): «حذف نهائي + حظر دائم» — super_admin only, reason 10–300 characters. Writes the ban (or goes on with the open one of a delete that was blocked), its audit row and the purge claim in one transaction: {ban_id, identifiers, request_id}. Refusals: ACCOUNT_BAN_REASON / _FORBIDDEN / _SELF / _STAFF / _NO_USER / _NOTHING, and the claim''s own. service_role only.';

create or replace function public.account_ban_lift(p_actor uuid, p_ban uuid, p_reason text, p_identifier text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_reason   text := btrim(coalesce(p_reason, ''));
  b          public.account_bans%rowtype;
  v_had      text[];
  v_released text[];
  v_left     text[];
begin
  if length(v_reason) not between 10 and 300 then
    raise exception using errcode = '22023', message = 'ACCOUNT_BAN_REASON';
  end if;
  perform 1 from public.platform_staff s join public.profiles p on p.id = s.user_id
    where s.user_id = p_actor and s.staff_role = 'super_admin' and p.user_type = 'admin'
    for share of s, p;
  if not found then
    raise exception using errcode = '42501', message = 'ACCOUNT_BAN_FORBIDDEN';
  end if;

  select * into b from public.account_bans x where x.id = p_ban and x.lifted_at is null for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'ACCOUNT_BAN_NOT_FOUND';
  end if;
  v_had := array_remove(array[case when b.phone_key is not null then 'phone' end,
                              case when b.email_key is not null then 'email' end,
                              case when b.licence_key is not null then 'licence' end], null);
  if p_identifier is not null and not (p_identifier = any (v_had)) then
    raise exception using errcode = 'P0002', message = 'ACCOUNT_BAN_NOT_FOUND';
  end if;
  v_released := case when p_identifier is null then v_had else array[p_identifier] end;
  v_left := array(select k from unnest(v_had) k where not (k = any (v_released)));

  if cardinality(v_left) = 0 then
    update public.account_bans x
       set phone_key = null, email_key = null, licence_key = null,
           lifted_at = now(), lifted_by = p_actor, lift_reason = v_reason
     where x.id = b.id;
  else
    update public.account_bans x
       set phone_key   = case when p_identifier = 'phone'   then null else x.phone_key end,
           email_key   = case when p_identifier = 'email'   then null else x.email_key end,
           licence_key = case when p_identifier = 'licence' then null else x.licence_key end
     where x.id = b.id;
  end if;

  insert into public.admin_audit_events
    (actor_id, actor_type, action, target_type, target_id, before_state, after_state, metadata)
  values (p_actor, 'admin', 'account_ban_lifted', 'user', b.account_id::text,
    jsonb_build_object('ban_id', b.id, 'identifiers', to_jsonb(v_had)),
    jsonb_build_object('ban_id', b.id, 'identifiers', to_jsonb(v_left)),
    jsonb_build_object('reason', v_reason, 'released', to_jsonb(v_released), 'ban_reason', b.reason,
                       'phone_last4', case when 'phone' = any (v_released) then right(b.phone_key, 4) end));
  return jsonb_build_object('released', to_jsonb(v_released), 'left', to_jsonb(v_left));
end
$fn$;

comment on function public.account_ban_lift(uuid, uuid, text, text) is
  '20270117_50 (owner v9, decision 5): lifts a permanent ban, or one identifier of it (phone | email | licence) — super_admin only, reason 10–300 characters, audited. The released identifiers are erased from the row. {released, left}. Refusals: ACCOUNT_BAN_REASON / _FORBIDDEN / _NOT_FOUND. service_role only.';

-- ── 7. privileges ───────────────────────────────────────────────────────────
do $g$
declare
  f text;
begin
  foreach f in array array['public.account_ban_phone_key(text)', 'public.account_ban_email_key(text)',
                           'public.account_banned(uuid, text, text)', 'public.confirmed_phone_taken(uuid, text)',
                           'public.account_ban_email_guard()', 'public.account_ban_licence_guard()',
                           'public.signup_identity_held(text, text)',
                           'public.account_ban_and_claim(uuid, uuid, text)',
                           'public.account_ban_lift(uuid, uuid, text, text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end
$g$;

-- ── 8. verify — raises, so the transaction rolls back ───────────────────────
do $verify$
declare
  missing text := '';
  f text;
  r text;
begin
  foreach f in array array['public.account_banned(uuid, text, text)', 'public.confirmed_phone_taken(uuid, text)',
                           'public.account_ban_email_guard()', 'public.account_ban_licence_guard()',
                           'public.signup_identity_held(text, text)',
                           'public.account_ban_and_claim(uuid, uuid, text)',
                           'public.account_ban_lift(uuid, uuid, text, text)'] loop
    if not exists (select 1 from pg_proc where oid = to_regprocedure(f) and prosecdef and proconfig @> array['search_path=""']) then
      missing := missing || format(' %s is not SECURITY DEFINER with an empty search_path;', f);
    end if;
    foreach r in array array['anon', 'authenticated'] loop
      if has_function_privilege(r, f, 'EXECUTE') then
        missing := missing || format(' %s may execute %s;', r, f);
      end if;
    end loop;
  end loop;
  foreach r in array array['anon', 'authenticated'] loop
    if has_table_privilege(r, 'public.account_bans', 'SELECT, INSERT, UPDATE, DELETE') then
      missing := missing || format(' %s holds a privilege on account_bans;', r);
    end if;
  end loop;
  if has_table_privilege('service_role', 'public.account_bans', 'INSERT, UPDATE, DELETE') then
    missing := missing || ' service_role may write account_bans directly (only the two audited functions may);';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.account_bans'::regclass)
     or exists (select 1 from pg_policy where polrelid = 'public.account_bans'::regclass) then
    missing := missing || ' account_bans must have RLS on and no policy;';
  end if;
  if not exists (select 1 from pg_trigger t where t.tgrelid = 'auth.users'::regclass
                   and t.tgname = 'trg_auth_users_account_ban' and t.tgenabled <> 'D'
                   and t.tgfoid = to_regprocedure('public.account_ban_email_guard()')) then
    missing := missing || ' the e-mail guard is not on auth.users;';
  end if;
  if not exists (select 1 from pg_trigger t where t.tgrelid = 'public.lawyer_profiles'::regclass
                   and t.tgname = 'trg_lawyer_profiles_licence_ban' and t.tgenabled <> 'D'
                   and t.tgfoid = to_regprocedure('public.account_ban_licence_guard()')) then
    missing := missing || ' the licence guard is not on lawyer_profiles;';
  end if;
  if public.account_ban_phone_key('+966 50 000 0001') is distinct from '966500000001'
     or public.account_ban_phone_key('٠٥٠٠٠٠٠٠٠١') is distinct from '966500000001'
     or public.account_ban_phone_key('00966500000001') is distinct from '966500000001'
     or public.account_ban_phone_key('') is not null
     or public.account_ban_email_key('  A@Example.TEST ') is distinct from 'a@example.test' then
    missing := missing || ' the keys do not normalise;';
  end if;
  -- The sign-up path asks account_banned from inside confirmed_phone_taken and
  -- the two guards, as THEIR owners: an owner who may not execute it would
  -- refuse every sign-up, so it stops the file here instead.
  for f, r in
    select p.oid::regprocedure::text, pg_get_userbyid(p.proowner) from pg_proc p
     where p.oid in (to_regprocedure('public.confirmed_phone_taken(uuid, text)'),
                     to_regprocedure('public.account_ban_email_guard()'),
                     to_regprocedure('public.account_ban_licence_guard()'))
  loop
    if not has_function_privilege(r, 'public.account_banned(uuid, text, text)', 'EXECUTE') then
      missing := missing || format(' %s (owner %s) may not execute account_banned;', f, r);
    end if;
  end loop;
  if public.signup_phone_unavailable(null, '') or public.account_banned(null, 'email', '')
     or public.account_banned(null, 'licence', '') or public.account_banned(null, 'phone', '') then
    missing := missing || ' an empty identifier reads as banned;';
  end if;
  perform public.signup_phone_unavailable(null, '+966500000001');
  if missing <> '' then
    raise exception 'delete_and_ban verify FAILED:%', missing;
  end if;
  raise notice 'delete_and_ban verify: OK — account_bans is server-only and written by account_ban_and_claim / account_ban_lift alone (super_admin, reason, audited); a banned mobile, e-mail or licence number is refused on any other account; an ordinary permanent delete writes no ban';
end
$verify$;

notify pgrst, 'reload schema';

commit;

select '20270117_50 delete and ban' as migration, true as ok;
