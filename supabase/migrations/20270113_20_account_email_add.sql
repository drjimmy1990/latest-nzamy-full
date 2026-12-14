-- =============================================================================
-- Migration: 20270113_20_account_email_add.sql
--            (release 18, the optional lawyer e-mail — the «مؤجل» half;
--             verify id: account_email_add)
-- =============================================================================
-- PURPOSE
--   A lawyer who signed up without an e-mail (GoTrue e-mail = the no-email
--   placeholder <uuid>@no-email.invalid, profiles.email NULL — 20270113_10)
--   adds a real address later from the settings: he types it, receives a
--   six-digit code there, enters it, and the account's login e-mail becomes
--   that address (POST /api/v1/account/email/start and …/verify,
--   src/lib/account/emailAdd.ts). This file holds the codes:
--
--   1. public.email_add_challenges — ONE row per account (user_id is the key):
--      the new address, the HMAC of the code (LAWYER_OTP_PEPPER, purpose
--      "email_add" — never the code), its expiry, the wrong attempts, and the
--      hourly send window (sent_count since window_start). code_hash NULL =
--      no open code (used). Server-only: RLS on, no policies, no privilege
--      for anon / authenticated.
--   2. public.email_add_issue(p_user, p_email, p_code_hash) → jsonb
--      {ok, reason?, expires_at?, retry_after_sec?}. Only for an account whose
--      auth.users e-mail is the placeholder (public.is_no_email); the address
--      is stored trimmed and lower-cased and may not be the placeholder; at
--      most 3 sends an hour; the code lives 10 minutes; a new code replaces
--      the open one and starts at 0 attempts. Reasons: not_email_less,
--      bad_email, rate_limited.
--   3. public.email_add_verify(p_user, p_code_hash) → jsonb {ok, email?,
--      reason?, attempts_left?}. Re-checks that the account is still
--      e-mail-less; at most 5 attempts (a wrong code costs one, the fifth
--      kills the code); one use (a hit clears code_hash). The row is kept, so
--      the hourly window survives an update the app then refuses. Reasons:
--      not_email_less, no_code, expired, too_many, wrong.
--   4. public.email_add_taken(p_email) → boolean: an auth.users row already
--      holds this address (lower(btrim()) on both sides). GoTrue answers a
--      duplicate with HTTP 500 / Postgres 23505, not a clean code, so the app
--      asks this BEFORE the update, and again after a failed one.
--   5. Verify block — RAISES unless all of the above holds.
--   All three functions: SECURITY DEFINER, empty search_path, service_role
--   only. Nothing here sends mail or touches auth.users / profiles — the app
--   updates GoTrue (auth.admin.updateUserById) and then profiles.email.
--
-- ORDER: after 20270113_10 (public.is_no_email). BEFORE the deploy of release
--   18: until it runs, the settings card's «أرسل الرمز» answers «تعذّر إرسال
--   الرمز الآن، حاول لاحقاً.» (the function is missing) and nothing is stored.
-- HOW TO RUN (on the server, from the project folder):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20270113_20_account_email_add.sql
--   Expect: NOTICE  account_email_add verify: OK …   and a final row with `t`.
--   Then _verify.sql, block account_email_add.
-- DATA: none. No existing row is read for change, changed or deleted.
-- SAFE TO RE-RUN: yes (create table if not exists / create or replace).
-- ROLLBACK:
--   drop function if exists public.email_add_issue(uuid, text, text);
--   drop function if exists public.email_add_verify(uuid, text);
--   drop function if exists public.email_add_taken(text);
--   drop table if exists public.email_add_challenges;
-- TESTED: supabase/tests/rls/account_email_add.test.sql (Docker, postgres:16,
--   this file run twice; negative control in its header).
-- =============================================================================

begin;
set local lock_timeout = '10s';

-- ── 0. preconditions ────────────────────────────────────────────────────────
do $pre$
begin
  if to_regclass('auth.users') is null then
    raise exception '20270113_20: auth.users is missing';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'auth' and table_name = 'users' and column_name = 'email') then
    raise exception '20270113_20: auth.users.email is missing';
  end if;
  if to_regprocedure('public.is_no_email(text)') is null then
    raise exception '20270113_20: public.is_no_email(text) is missing (run 20270113_10_lawyer_no_email_signup.sql first)';
  end if;
end
$pre$;

-- ── 1. the codes (server-only) ──────────────────────────────────────────────
create table if not exists public.email_add_challenges (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  email        text not null,
  code_hash    text,
  expires_at   timestamptz not null,
  attempts     integer not null default 0,
  sent_count   integer not null default 0,
  window_start timestamptz not null default now(),
  constraint eac_hash check (code_hash is null or code_hash ~ '^[0-9a-f]{64}$'),
  constraint eac_attempts check (attempts between 0 and 5),
  constraint eac_sent check (sent_count between 0 and 3),
  constraint eac_email check (pg_catalog.length(email) between 3 and 254)
);

comment on table public.email_add_challenges is
  '20270113_20 (release 18): the code an e-mail-less account (auth.users e-mail = the no-email placeholder) gets for a new address — one row per account, HMAC of the code only (code_hash NULL = used), 10-minute expiry, 5 attempts, 3 sends an hour (sent_count since window_start). Server-only: RLS on, no policies, no privilege for anon/authenticated.';

alter table public.email_add_challenges enable row level security;
revoke all on public.email_add_challenges from public, anon, authenticated;
grant all on public.email_add_challenges to service_role;

-- ── 2. issue a code ─────────────────────────────────────────────────────────
create or replace function public.email_add_issue(p_user uuid, p_email text, p_code_hash text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
declare
  v_email text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_email, '')));
  v_row   public.email_add_challenges%rowtype;
  v_exp   timestamptz := pg_catalog.now() + interval '10 minutes';
begin
  if p_user is null or p_email is null or p_code_hash is null or p_code_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'email_add_issue: bad arguments' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('email_add:' || p_user::text, 0));

  -- only an account whose GoTrue e-mail is the no-email placeholder
  if not coalesce((select public.is_no_email(u.email) from auth.users u where u.id = p_user), false) then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'not_email_less');
  end if;

  -- one plain address (the app checks it fully first); never the placeholder
  if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     or pg_catalog.length(v_email) > 254
     or public.is_no_email(v_email) then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'bad_email');
  end if;

  select * into v_row from public.email_add_challenges c where c.user_id = p_user for update;

  if not found then
    insert into public.email_add_challenges (user_id, email, code_hash, expires_at, attempts, sent_count, window_start)
    values (p_user, v_email, p_code_hash, v_exp, 0, 1, pg_catalog.now());
  elsif v_row.window_start > pg_catalog.now() - interval '1 hour' then
    if v_row.sent_count >= 3 then
      return pg_catalog.jsonb_build_object('ok', false, 'reason', 'rate_limited',
        'retry_after_sec', greatest(1, pg_catalog.ceil(extract(epoch from (v_row.window_start + interval '1 hour' - pg_catalog.now())))::integer));
    end if;
    update public.email_add_challenges c
       set email = v_email, code_hash = p_code_hash, expires_at = v_exp, attempts = 0,
           sent_count = c.sent_count + 1
     where c.user_id = p_user;
  else
    update public.email_add_challenges c
       set email = v_email, code_hash = p_code_hash, expires_at = v_exp, attempts = 0,
           sent_count = 1, window_start = pg_catalog.now()
     where c.user_id = p_user;
  end if;

  return pg_catalog.jsonb_build_object('ok', true, 'expires_at', v_exp);
end
$fn$;

comment on function public.email_add_issue(uuid, text, text) is
  '20270113_20 (release 18): store the code (HMAC only) for a new address of an e-mail-less account (auth.users e-mail is_no_email) — 3 sends an hour, 10-minute expiry, a new code replaces the open one with 0 attempts. {ok} or {ok:false, reason: not_email_less | bad_email | rate_limited (+ retry_after_sec)}. service_role only.';

-- ── 3. verify a code (atomic, one use) ──────────────────────────────────────
create or replace function public.email_add_verify(p_user uuid, p_code_hash text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
declare
  v_row public.email_add_challenges%rowtype;
begin
  if p_user is null or p_code_hash is null then
    raise exception 'email_add_verify: bad arguments' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('email_add:' || p_user::text, 0));

  -- the account may have got an e-mail since the code was sent
  if not coalesce((select public.is_no_email(u.email) from auth.users u where u.id = p_user), false) then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'not_email_less');
  end if;

  select * into v_row from public.email_add_challenges c where c.user_id = p_user for update;
  if not found or v_row.code_hash is null then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'no_code');
  end if;
  if v_row.expires_at <= pg_catalog.now() then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  if v_row.attempts >= 5 then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'too_many');
  end if;

  if v_row.code_hash = p_code_hash then
    update public.email_add_challenges c set code_hash = null where c.user_id = p_user;
    return pg_catalog.jsonb_build_object('ok', true, 'email', v_row.email);
  end if;

  update public.email_add_challenges c set attempts = c.attempts + 1 where c.user_id = p_user;
  return pg_catalog.jsonb_build_object('ok', false, 'reason', 'wrong', 'attempts_left', 5 - (v_row.attempts + 1));
end
$fn$;

comment on function public.email_add_verify(uuid, text) is
  '20270113_20 (release 18): check the code of an e-mail-less account under its lock — {ok:true, email} once (the hit clears code_hash; the row stays for the hourly window); otherwise {ok:false, reason: not_email_less | no_code | expired | too_many | wrong (+ attempts_left)}. A wrong code costs one of 5 attempts. service_role only.';

-- ── 4. is the address already on an account? ────────────────────────────────
create or replace function public.email_add_taken(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select coalesce(pg_catalog.btrim(p_email), '') <> ''
     and exists (select 1 from auth.users u
                  where pg_catalog.lower(pg_catalog.btrim(u.email)) = pg_catalog.lower(pg_catalog.btrim(p_email)))
$fn$;

comment on function public.email_add_taken(text) is
  '20270113_20 (release 18): true when an auth.users row already holds this address (trimmed, any case). Asked before auth.admin.updateUserById — GoTrue answers a duplicate with HTTP 500 / Postgres 23505 — and again after a failed update. NULL / empty → false. service_role only.';

-- ── grants ──────────────────────────────────────────────────────────────────
do $grants$
declare
  f text;
begin
  foreach f in array array[
    'public.email_add_issue(uuid, text, text)',
    'public.email_add_verify(uuid, text)',
    'public.email_add_taken(text)'] loop
    execute pg_catalog.format('revoke all on function %s from public, anon, authenticated', f);
    execute pg_catalog.format('grant execute on function %s to service_role', f);
  end loop;
end
$grants$;

-- ── 5. verify — raises, so a half-applied file cannot look successful ───────
do $verify$
declare
  missing text := '';
  r text;
  c text;
  f text;
begin
  if to_regclass('public.email_add_challenges') is null then
    raise exception 'account_email_add verify FAILED: email_add_challenges is missing';
  end if;
  if not (select relrowsecurity from pg_catalog.pg_class where oid = 'public.email_add_challenges'::regclass) then
    missing := missing || ' RLS is off on email_add_challenges;';
  end if;
  if exists (select 1 from pg_catalog.pg_policy where polrelid = 'public.email_add_challenges'::regclass) then
    missing := missing || ' email_add_challenges has a policy;';
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    foreach c in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
      if has_table_privilege(r, 'public.email_add_challenges', c)
         or (c <> 'DELETE' and has_any_column_privilege(r, 'public.email_add_challenges', c)) then
        missing := missing || pg_catalog.format(' %s holds %s on email_add_challenges;', r, c);
      end if;
    end loop;
  end loop;

  foreach f in array array[
    'public.email_add_issue(uuid, text, text)',
    'public.email_add_verify(uuid, text)',
    'public.email_add_taken(text)'] loop
    if to_regprocedure(f) is null then
      raise exception 'account_email_add verify FAILED: % is missing', f;
    end if;
    if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE') then
      missing := missing || pg_catalog.format(' a session may execute %s;', f);
    end if;
    if not has_function_privilege('service_role', f, 'EXECUTE') then
      missing := missing || pg_catalog.format(' service_role cannot execute %s;', f);
    end if;
    if not exists (select 1 from pg_catalog.pg_proc
                    where oid = to_regprocedure(f) and prosecdef and proconfig @> array['search_path=""']) then
      missing := missing || pg_catalog.format(' %s is not SECURITY DEFINER with an empty search_path;', f);
    end if;
  end loop;

  -- the rules, read from the bodies
  if position('public.is_no_email(' in pg_catalog.pg_get_functiondef('public.email_add_issue(uuid, text, text)'::regprocedure)) = 0
     or position('public.is_no_email(' in pg_catalog.pg_get_functiondef('public.email_add_verify(uuid, text)'::regprocedure)) = 0 then
    missing := missing || ' issue / verify do not check that the account is e-mail-less;';
  end if;
  if position('sent_count >= 3' in pg_catalog.pg_get_functiondef('public.email_add_issue(uuid, text, text)'::regprocedure)) = 0
     or position('''10 minutes''' in pg_catalog.pg_get_functiondef('public.email_add_issue(uuid, text, text)'::regprocedure)) = 0 then
    missing := missing || ' email_add_issue lost the 3-an-hour limit or the 10-minute expiry;';
  end if;
  if position('attempts >= 5' in pg_catalog.pg_get_functiondef('public.email_add_verify(uuid, text)'::regprocedure)) = 0
     or position('code_hash = null' in pg_catalog.pg_get_functiondef('public.email_add_verify(uuid, text)'::regprocedure)) = 0 then
    missing := missing || ' email_add_verify lost the 5-attempt limit or the one use;';
  end if;
  if not (coalesce(public.email_add_taken(null), true) = false and public.email_add_taken('') = false) then
    missing := missing || ' email_add_taken does not answer false for an empty address;';
  end if;

  if missing <> '' then
    raise exception 'account_email_add verify FAILED:%', missing;
  end if;
  raise notice 'account_email_add verify: OK — email_add_challenges is server-only; email_add_issue / email_add_verify serve only an e-mail-less account (3 sends an hour, 10 minutes, 5 attempts, one use); email_add_taken matches any case; all service_role only';
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20270113_20 account_email_add' as migration, true as ok;
