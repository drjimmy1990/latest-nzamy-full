-- =============================================================================
-- Migration: 20261220_40_library_counter.sql   (verify id: l21_library_counter)
-- =============================================================================
-- PURPOSE (owner package v4.5, 1 Dec 2026 — file 04 §1 and file 00 §4;
-- batch l21 «counter»)
--
--   The public counter of /laws-offer, /laws and /founder:
--   GET /api/v1/public/library-counter → { library: { count },
--   founder: { count, cap } }. Built as the owner's file 04 §1 specifies.
--
--   real_count (library) =
--       distinct users with a running library grant (window covers now), an
--       active founder seat, or a running paid subscription (active /
--       trialing, tier not free) — counted at once;
--     + registered lawyers and offices (user_type lawyer / firm) that are
--       not in that set, counted once profiles.created_at <= now() - 1 hour;
--     excluding staff (user_type admin or a platform_staff row), test and demo
--     accounts (is_test_account), banned accounts (auth.users.banned_until in
--     the future), deleted accounts (auth.users.deleted_at) and accounts with
--     an open deletion request (requested / purging / blocked).
--   real_count (founder) = active founder seats of those same non-excluded
--     users.
--
--   displayed, per counter:
--     before the crossover (real_count < crossover_threshold):
--         base_offset + the stored 48-hour steps up to the current cycle + real_count
--     once real_count reaches the threshold (crossed_at is set, for good):
--         real_count
--     and then always MAX(that, last_displayed) — the number never goes down.
--     The founder number is also kept within the seat capacity
--     (founder_campaign_limits(), 1096 by default): at most capacity - 1 while
--     a seat is still free, capacity only when every seat is really taken.
--
--   The steps: one row per (counter, cycle) in public.library_counter_steps,
--   cycle n = the n-th whole step_days period since launch_at, each a random
--   whole number step_min..step_max drawn ONCE and stored.
--   Every missed cycle
--   is filled (generate_series 1..current, on conflict do nothing), so every
--   visitor, every refresh and every server sees the same sum — no flicker,
--   no salt. Founder: a cycle filled while the founder sale is not on sale
--   (founder_seat_summary().on_sale false: closed, paused or sold out) is
--   stored as 0, so the founder number does not climb under «انتهى العرض».
--
-- WHAT THIS FILE ADDS (idempotent; one transaction)
--   1. platform_settings 'library_counter' and 'founder_counter', each
--        {"base_offset", "step_days", "step_min", "step_max",
--         "crossover_threshold", "launch_at"}
--      library: 71 / 2 / 1 / 5 / 150 / 2026-12-01T00:00:00+03:00;
--      founder: 0 / 2 / 1 / 5 / 150 / 2026-12-01T00:00:00+03:00.
--      The defaults go on the LEFT of `||`: a re-run never overwrites a value
--      the super admin saved. A missing or malformed field reads as the same
--      default (library_counter_settings).
--   2. public.library_counter_state (counter, last_displayed, crossed_at) and
--      public.library_counter_steps (counter, cycle_index, step). RLS on, no
--      policy, no privilege for anon / authenticated: server only.
--   3. Functions (SECURITY DEFINER, search_path '', EXECUTE for service_role
--      only):
--        library_counter_settings(counter)  → the parsed settings (stable)
--        library_counter_real(counter)      → real_count (stable)
--        library_counter_tick(counter)      → the displayed number; fills the
--          missed steps, sets crossed_at, raises last_displayed. Takes
--          pg_advisory_xact_lock per counter, so two requests never draw two
--          different steps for one cycle.
--        library_counter_public()           → {"library": {"count"},
--          "founder": {"count", "cap"}} (both ticks; what the route returns)
--        library_counter_admin()            → the super admin's view: real,
--          displayed, steps sum, cycle, crossed_at and the settings (no tick).
--
-- RUN: BEFORE the deploy (the route answers nulls and the component hides
-- until this has run). Re-runnable.
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261220_40_library_counter.sql
-- Expected: two NOTICEs «20261220_40 platform_settings library_counter /
--   founder_counter: <before> → <after>» (<none> on the first run; a re-run
--   prints the same value on both sides), NOTICE «l21_library_counter verify: OK …», then one row
--   (migration, ok = t, true).
--
-- Docker proof: supabase/tests/rls/l21_library_counter.test.sql (run twice,
-- with a negative control; the chain is in that file's header).
--
-- ROLLBACK (manual):
--   drop function if exists public.library_counter_admin();
--   drop function if exists public.library_counter_public();
--   drop function if exists public.library_counter_tick(text);
--   drop function if exists public.library_counter_real(text);
--   drop function if exists public.library_counter_settings(text);
--   drop table if exists public.library_counter_steps;
--   drop table if exists public.library_counter_state;
--   delete from public.platform_settings where key in ('library_counter', 'founder_counter');
-- =============================================================================

set lock_timeout = '5s';

begin;

-- ── 0. preconditions ─────────────────────────────────────────────────────────
do $pre$
declare
  t text;
begin
  foreach t in array array['public.profiles', 'public.platform_settings', 'public.library_access_grants',
                           'public.founder_seats', 'public.subscriptions', 'public.platform_staff',
                           'public.account_deletion_requests'] loop
    if to_regclass(t) is null then
      raise exception '20261220_40: % is missing', t;
    end if;
  end loop;
  if to_regprocedure('public.is_test_account(uuid)') is null then
    raise exception '20261220_40: public.is_test_account(uuid) is missing (20261127_80)';
  end if;
  if to_regprocedure('public.founder_campaign_limits()') is null or to_regprocedure('public.founder_seat_summary()') is null then
    raise exception '20261220_40: public.founder_campaign_limits() / founder_seat_summary() is missing (20261101_10)';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'auth' and table_name = 'users' and column_name = 'banned_until')
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'auth' and table_name = 'users' and column_name = 'deleted_at') then
    raise exception '20261220_40: auth.users.banned_until / deleted_at are missing';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'profiles' and column_name = 'created_at') then
    raise exception '20261220_40: public.profiles.created_at is missing';
  end if;
end
$pre$;

-- ── 1. the settings (defaults on the left: an admin's saved value wins) ─────
create temp table _l21_counter_before on commit drop as
  select s.key, s.value from public.platform_settings s where s.key in ('library_counter', 'founder_counter');

insert into public.platform_settings (key, value, description)
values
  ('library_counter',
   '{"base_offset": 71, "step_days": 2, "step_min": 1, "step_max": 5, "crossover_threshold": 150, "launch_at": "2026-12-01T00:00:00+03:00"}'::jsonb,
   'l21 (owner file 04 §1): the library counter of /laws-offer and /laws — base_offset, a stored step_min..step_max step every step_days days since launch_at, real count from crossover_threshold on, never down. Super admin only (settings.write).'),
  ('founder_counter',
   '{"base_offset": 0, "step_days": 2, "step_min": 1, "step_max": 5, "crossover_threshold": 150, "launch_at": "2026-12-01T00:00:00+03:00"}'::jsonb,
   'l21 (owner file 04 §1 ب4): the founder counter of /founder — the same rule with its own settings, within the seat capacity. Super admin only (settings.write).')
on conflict (key) do update
  set value = (case excluded.key
                 when 'library_counter' then '{"base_offset": 71, "step_days": 2, "step_min": 1, "step_max": 5, "crossover_threshold": 150, "launch_at": "2026-12-01T00:00:00+03:00"}'::jsonb
                 else '{"base_offset": 0, "step_days": 2, "step_min": 1, "step_max": 5, "crossover_threshold": 150, "launch_at": "2026-12-01T00:00:00+03:00"}'::jsonb
               end)
              || case when jsonb_typeof(public.platform_settings.value) = 'object'
                      then public.platform_settings.value else '{}'::jsonb end;

do $rows$
declare
  r record;
begin
  for r in select s.key, b.value as before_value, s.value as after_value
             from public.platform_settings s
             left join _l21_counter_before b on b.key = s.key
            where s.key in ('library_counter', 'founder_counter') order by s.key loop
    raise notice '20261220_40 platform_settings %: % → %', r.key,
      coalesce(r.before_value::text, '<none>'), r.after_value::text;
  end loop;
end
$rows$;

-- ── 2. server-only state ─────────────────────────────────────────────────────
create table if not exists public.library_counter_state (
  counter        text primary key
                 constraint library_counter_state_counter_check check (counter in ('library', 'founder')),
  last_displayed integer not null default 0
                 constraint library_counter_state_last_check check (last_displayed >= 0),
  crossed_at     timestamptz,
  updated_at     timestamptz not null default now()
);

create table if not exists public.library_counter_steps (
  counter     text not null
              constraint library_counter_steps_counter_check check (counter in ('library', 'founder')),
  cycle_index integer not null
              constraint library_counter_steps_cycle_check check (cycle_index >= 1),
  step        integer not null
              constraint library_counter_steps_step_check check (step between 0 and 100),
  created_at  timestamptz not null default now(),
  primary key (counter, cycle_index)
);

comment on table public.library_counter_state is
  'l21 (owner file 04 §1): per counter, the last number shown (the display never goes below it) and crossed_at (the first moment real_count reached crossover_threshold; the steps stop for good). Server only.';
comment on table public.library_counter_steps is
  'l21 (owner file 04 §1 ب2): one stored step per counter and step_days cycle since launch_at, drawn once (step_min..step_max), so every visitor sees the same number. Server only.';

alter table public.library_counter_state enable row level security;
alter table public.library_counter_steps enable row level security;
revoke all on table public.library_counter_state from public;
revoke all on table public.library_counter_steps from public;
do $grants$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on table public.library_counter_state from anon;
    revoke all on table public.library_counter_steps from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on table public.library_counter_state from authenticated;
    revoke all on table public.library_counter_steps from authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update on table public.library_counter_state to service_role;
    grant select, insert on table public.library_counter_steps to service_role;
  end if;
end
$grants$;

-- ── 3a. the settings, parsed (a malformed field reads as its default) ───────
create or replace function public.library_counter_settings(p_counter text)
returns table (base_offset integer, step_days integer, step_min integer, step_max integer,
               crossover_threshold integer, launch_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v jsonb;
  d_base integer := case when p_counter = 'founder' then 0 else 71 end;
  v_launch timestamptz;
begin
  if p_counter is null or p_counter not in ('library', 'founder') then
    raise exception 'library_counter_settings: unknown counter %', p_counter using errcode = '22023';
  end if;
  select s.value into v from public.platform_settings s
   where s.key = case when p_counter = 'founder' then 'founder_counter' else 'library_counter' end;
  if v is null or jsonb_typeof(v) <> 'object' then
    v := '{}'::jsonb;
  end if;

  base_offset := case when jsonb_typeof(v -> 'base_offset') = 'number' and (v ->> 'base_offset') ~ '^[0-9]{1,6}$'
                      then (v ->> 'base_offset')::integer else d_base end;
  step_days := case when jsonb_typeof(v -> 'step_days') = 'number' and (v ->> 'step_days') ~ '^[0-9]{1,3}$'
                         and (v ->> 'step_days')::integer between 1 and 365
                    then (v ->> 'step_days')::integer else 2 end;
  step_min := case when jsonb_typeof(v -> 'step_min') = 'number' and (v ->> 'step_min') ~ '^[0-9]{1,3}$'
                        and (v ->> 'step_min')::integer between 0 and 100
                   then (v ->> 'step_min')::integer else 1 end;
  step_max := case when jsonb_typeof(v -> 'step_max') = 'number' and (v ->> 'step_max') ~ '^[0-9]{1,3}$'
                        and (v ->> 'step_max')::integer between 0 and 100
                   then (v ->> 'step_max')::integer else 5 end;
  if step_max < step_min then
    step_min := 1;
    step_max := 5;
  end if;
  crossover_threshold := case when jsonb_typeof(v -> 'crossover_threshold') = 'number'
                                   and (v ->> 'crossover_threshold') ~ '^[0-9]{1,7}$'
                              then (v ->> 'crossover_threshold')::integer else 150 end;
  begin
    v_launch := case when jsonb_typeof(v -> 'launch_at') = 'string' then (v ->> 'launch_at')::timestamptz end;
  exception when others then
    v_launch := null;
  end;
  launch_at := coalesce(v_launch, timestamptz '2026-12-01 00:00:00+03');
  return next;
end
$fn$;

-- ── 3b. real_count ───────────────────────────────────────────────────────────
create or replace function public.library_counter_real(p_counter text)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  n integer;
begin
  if p_counter is null or p_counter not in ('library', 'founder') then
    raise exception 'library_counter_real: unknown counter %', p_counter using errcode = '22023';
  end if;

  if p_counter = 'founder' then
    select count(distinct fs.user_id)::integer into n
      from public.founder_seats fs
      join auth.users u on u.id = fs.user_id
      left join public.profiles p on p.id = fs.user_id
     where fs.status = 'active'
       and (fs.ends_at is null or fs.ends_at > now())
       and coalesce(p.user_type, '') <> 'admin'
       and not exists (select 1 from public.platform_staff ps where ps.user_id = fs.user_id)
       and not public.is_test_account(fs.user_id)
       and (u.banned_until is null or u.banned_until <= now())
       and u.deleted_at is null
       and not exists (select 1 from public.account_deletion_requests d
                        where d.user_id = fs.user_id and d.status in ('requested', 'purging', 'blocked'));
    return coalesce(n, 0);
  end if;

  with subscribers as (
    select g.user_id from public.library_access_grants g
     where g.starts_at <= now() and g.ends_at > now()
    union
    select fs.user_id from public.founder_seats fs
     where fs.status = 'active' and (fs.ends_at is null or fs.ends_at > now())
    union
    select s.user_id from public.subscriptions s
     where s.status in ('active', 'trialing') and s.tier <> 'free'
       and (s.current_period_end is null or s.current_period_end > now())
  ),
  registered as (
    select p.id as user_id from public.profiles p
     where p.user_type in ('lawyer', 'firm')
       and p.created_at <= now() - interval '1 hour'
       and not exists (select 1 from subscribers x where x.user_id = p.id)
  ),
  counted as (
    select user_id from subscribers
    union
    select user_id from registered
  )
  select count(*)::integer into n
    from counted c
    join auth.users u on u.id = c.user_id
    left join public.profiles p on p.id = c.user_id
   where coalesce(p.user_type, '') <> 'admin'
     and not exists (select 1 from public.platform_staff ps where ps.user_id = c.user_id)
     and not public.is_test_account(c.user_id)
     and (u.banned_until is null or u.banned_until <= now())
     and u.deleted_at is null
     and not exists (select 1 from public.account_deletion_requests d
                      where d.user_id = c.user_id and d.status in ('requested', 'purging', 'blocked'));
  return coalesce(n, 0);
end
$fn$;

-- ── 3c. the displayed number (fills the steps, crosses over, never down) ────
create or replace function public.library_counter_tick(p_counter text)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
declare
  s record;
  v_real integer;
  v_last integer;
  v_crossed timestamptz;
  v_cycles integer;
  v_accrued integer;
  v_shown integer;
  v_cap integer;
  v_grows boolean := true;
begin
  if p_counter is null or p_counter not in ('library', 'founder') then
    raise exception 'library_counter_tick: unknown counter %', p_counter using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('library_counter:' || p_counter));

  select * into s from public.library_counter_settings(p_counter);
  v_real := public.library_counter_real(p_counter);

  insert into public.library_counter_state (counter) values (p_counter) on conflict (counter) do nothing;
  select st.last_displayed, st.crossed_at into v_last, v_crossed
    from public.library_counter_state st where st.counter = p_counter for update;

  if v_crossed is null and v_real >= s.crossover_threshold then
    v_crossed := now();
  end if;

  if v_crossed is null then
    v_cycles := case when now() <= s.launch_at then 0
                     else floor(extract(epoch from (now() - s.launch_at)) / (s.step_days * 86400.0))::integer end;
    -- founder: a cycle filled while the sale is closed, paused or sold out
    -- (founder_seat_summary().on_sale false) is stored as 0, for good.
    if p_counter = 'founder' then
      select coalesce(fs.on_sale, false) into v_grows from public.founder_seat_summary() fs;
      v_grows := coalesce(v_grows, false);
    end if;
    if v_cycles > 0 then
      insert into public.library_counter_steps (counter, cycle_index, step)
      select p_counter, g, case when v_grows then s.step_min + floor(random() * (s.step_max - s.step_min + 1))::integer else 0 end
        from pg_catalog.generate_series(1, v_cycles) g
      on conflict (counter, cycle_index) do nothing;
    end if;
    select coalesce(sum(t.step), 0)::integer into v_accrued
      from public.library_counter_steps t
     where t.counter = p_counter and t.cycle_index <= v_cycles;
    v_shown := s.base_offset + v_accrued + v_real;
  else
    v_shown := v_real;
  end if;

  v_shown := greatest(v_shown, v_last);

  if p_counter = 'founder' then
    select l.capacity into v_cap from public.founder_campaign_limits() l;
    v_cap := coalesce(v_cap, 1096);
    v_shown := least(v_shown, case when v_real >= v_cap then v_cap else greatest(v_cap - 1, 0) end);
    v_shown := greatest(v_shown, least(v_real, v_cap));
  end if;

  update public.library_counter_state
     set last_displayed = v_shown, crossed_at = v_crossed, updated_at = now()
   where counter = p_counter;
  return v_shown;
end
$fn$;

-- ── 3d. the public answer ────────────────────────────────────────────────────
create or replace function public.library_counter_public()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
declare
  v_cap integer;
begin
  select l.capacity into v_cap from public.founder_campaign_limits() l;
  return jsonb_build_object(
    'library', jsonb_build_object('count', public.library_counter_tick('library')),
    'founder', jsonb_build_object('count', public.library_counter_tick('founder'),
                                  'cap', coalesce(v_cap, 1096)));
end
$fn$;

-- ── 3e. the super admin's view (reads only) ──────────────────────────────────
create or replace function public.library_counter_admin()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  c text;
  s record;
  v_out jsonb := '{}'::jsonb;
  v_cycles integer;
begin
  foreach c in array array['library', 'founder'] loop
    select * into s from public.library_counter_settings(c);
    v_cycles := case when now() <= s.launch_at then 0
                     else floor(extract(epoch from (now() - s.launch_at)) / (s.step_days * 86400.0))::integer end;
    v_out := v_out || jsonb_build_object(c, jsonb_build_object(
      'real', public.library_counter_real(c),
      'displayed', (select st.last_displayed from public.library_counter_state st where st.counter = c),
      'crossedAt', (select st.crossed_at from public.library_counter_state st where st.counter = c),
      'cycle', v_cycles,
      'stepsSum', (select coalesce(sum(t.step), 0) from public.library_counter_steps t
                    where t.counter = c and t.cycle_index <= v_cycles),
      'settings', jsonb_build_object('base_offset', s.base_offset, 'step_days', s.step_days,
                                     'step_min', s.step_min, 'step_max', s.step_max,
                                     'crossover_threshold', s.crossover_threshold,
                                     'launch_at', s.launch_at)));
  end loop;
  return v_out;
end
$fn$;

comment on function public.library_counter_settings(text) is
  'l21 (owner file 04 §1): the counter''s platform_settings row parsed, a missing or malformed field read as its default (library 71 / founder 0, 2 days, 1..5, 150, 2026-12-01 00:00+03). Service role only.';
comment on function public.library_counter_real(text) is
  'l21 (owner file 04 §1 أ): real_count — library: running library grant / active founder seat / running paid subscription at once, plus lawyers and offices registered more than an hour ago; founder: active seats. Staff, test, banned, deleted and deletion-requested accounts excluded. Service role only.';
comment on function public.library_counter_tick(text) is
  'l21 (owner file 04 §1 ب): the displayed number — base_offset + stored steps + real_count until real_count reaches crossover_threshold (then real_count, for good), never below the last number shown; founder within the seat capacity. Service role only.';
comment on function public.library_counter_public() is
  'l21: GET /api/v1/public/library-counter''s body {"library": {"count"}, "founder": {"count", "cap"}}. Service role only.';
comment on function public.library_counter_admin() is
  'l21: the super admin''s view of both counters (real, displayed, cycle, steps sum, crossed_at, settings). Reads only. Service role only.';

do $priv$
declare
  f text;
begin
  foreach f in array array['public.library_counter_settings(text)', 'public.library_counter_real(text)',
                           'public.library_counter_tick(text)', 'public.library_counter_public()',
                           'public.library_counter_admin()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon', f);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on function %s from authenticated', f);
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
end
$priv$;

-- ── 4. self-check ────────────────────────────────────────────────────────────
do $verify$
declare
  missing text := '';
  f text;
  t text;
  def text;
begin
  foreach t in array array['public.library_counter_state', 'public.library_counter_steps'] loop
    if to_regclass(t) is null then
      missing := missing || format(' %s is missing;', t);
    elsif not coalesce((select relrowsecurity from pg_catalog.pg_class where oid = to_regclass(t)), false) then
      missing := missing || format(' %s has RLS off;', t);
    elsif has_table_privilege('anon', t, 'SELECT') or has_table_privilege('authenticated', t, 'SELECT')
       or has_table_privilege('authenticated', t, 'INSERT') or has_table_privilege('authenticated', t, 'UPDATE') then
      missing := missing || format(' %s is open to anon / authenticated;', t);
    end if;
  end loop;
  foreach f in array array['public.library_counter_settings(text)', 'public.library_counter_real(text)',
                           'public.library_counter_tick(text)', 'public.library_counter_public()',
                           'public.library_counter_admin()'] loop
    if to_regprocedure(f) is null then
      missing := missing || format(' %s is missing;', f);
    elsif not coalesce((select prosecdef and proconfig @> array['search_path=""'] from pg_catalog.pg_proc
                         where oid = to_regprocedure(f)), false) then
      missing := missing || format(' %s is not SECURITY DEFINER with search_path = '''';', f);
    elsif has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE') then
      missing := missing || format(' %s is callable by anon / authenticated;', f);
    end if;
  end loop;
  if not coalesce((select (s.value ? 'base_offset') and (s.value ? 'crossover_threshold') and (s.value ? 'launch_at')
                     from public.platform_settings s where s.key = 'library_counter'), false) then
    missing := missing || ' platform_settings library_counter is missing a field;';
  end if;
  if not coalesce((select (s.value ? 'base_offset') and (s.value ? 'crossover_threshold')
                     from public.platform_settings s where s.key = 'founder_counter'), false) then
    missing := missing || ' platform_settings founder_counter is missing a field;';
  end if;
  if to_regprocedure('public.library_counter_tick(text)') is not null then
    def := pg_catalog.pg_get_functiondef(to_regprocedure('public.library_counter_tick(text)'));
    if pg_catalog.strpos(def, 'greatest(v_shown, v_last)') = 0 or pg_catalog.strpos(def, 'pg_advisory_xact_lock') = 0
       or pg_catalog.strpos(def, 'on conflict (counter, cycle_index) do nothing') = 0 then
      missing := missing || ' library_counter_tick lost its never-down rule, its lock or its stored steps;';
    end if;
  end if;
  if to_regprocedure('public.library_counter_real(text)') is not null then
    def := pg_catalog.pg_get_functiondef(to_regprocedure('public.library_counter_real(text)'));
    if pg_catalog.strpos(def, 'interval ''1 hour''') = 0 or pg_catalog.strpos(def, 'is_test_account') = 0 then
      missing := missing || ' library_counter_real lost the one-hour rule or the test-account exclusion;';
    end if;
  end if;
  if missing <> '' then
    raise exception 'l21_library_counter verify:%', missing;
  end if;
  raise notice 'l21_library_counter verify: OK — 2 server-only counter tables, 5 definer functions (service role only), settings library_counter + founder_counter, stored steps, never down';
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20261220_40 library + founder counter (owner file 04 §1)' as migration,
       to_regprocedure('public.library_counter_public()') is not null
       and to_regclass('public.library_counter_steps') is not null
       and not has_function_privilege('anon', 'public.library_counter_public()', 'EXECUTE')
       as ok, true;
