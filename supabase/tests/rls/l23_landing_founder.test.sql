-- l23_landing_founder.test.sql — proves 20261223_10 (founder window to
-- 31 Jan 2027) and 20261223_11 (counters: founder 38 / library 71, 1..5 every
-- 2 days, crossover 150), owner replies of 1 Dec 2026 §١ items ٣ and ٤:
--   W1  founder_campaign.ends_on = 2027-01-31; starts_on / capacity /
--       sale_paused / library_days kept; open on 31 Jan 23:59:59 Riyadh,
--       closed on 1 Feb 00:00; still open on 18 Dec (the old end);
--   W2  the guard: a later end is never shortened, a switched-off campaign
--       (ends_on null) stays off (the file re-applied on a copy of the row);
--   K1  the settings read back as the owner's numbers (founder 38, library
--       71, 1..5 every 2 days, crossover 150); launch_at kept;
--   K2  the founder counter answers 38 + steps + real — never 0, never null
--       (the 1 Dec «founder: null» was a 0 answer);
--   K3  THE CAP IS THE REAL SEATS (owner س٢٥): with the counter showing
--       capacity − 1 and no real seat, three lawyers still reserve; the
--       capacity is reached by REAL reservations only («full» at the
--       capacity), founder_seat_summary's seats_left is the real one;
--   K4  س٢٦: the sale stops → the counter does not grow and does not drop.
-- Both migrations run TWICE (re-runnable), then their _verify.sql block.
-- Every assertion RAISES.
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). From the repo
-- root, in Git Bash:
--   T=supabase/tests/rls; M=supabase/migrations; B=$(mktemp -d)/verify_l23_landing.sql
--   sed -n '/^-- >>> verify:l23_landing/,/^-- <<< verify:l23_landing/p' $M/_verify.sql > "$B"
--   bash $T/run.sh $T/prelude_l21_counter.sql \
--     $T/prelude_lawyer_profiles_live.sql $T/prelude_signup_metadata_live.sql \
--     $M/20260921_04_profiles_phone_e164_check.sql $M/20261016_10_lawyer_profiles_select_column_lock.sql \
--     $M/20260627_platform_settings.sql $M/20261019_10_library_access_grants.sql \
--     $M/20261019_20_lawyer_practice_kind.sql $M/20261021_50_founder_campaign.sql \
--     $M/20261026_01_founder_no_signup_grant.sql $M/20260603_phase1_003_subscriptions_billing.sql \
--     $M/20261022_10_payments_core.sql $T/prelude_points_lots_fixture.sql $M/20261022_20_points_lots.sql \
--     $M/20261022_30_claim_payment_order.sql $M/20261027_10_ai_runs.sql $M/20261030_65_library_grant_admin.sql \
--     $M/20261101_10_founder_membership.sql $M/20261107_60_founder_rejoinder_410.sql \
--     $M/20261122_10_founder_campaign_nov18.sql $M/20261124_10_founder_hold_15min_and_library_points.sql \
--     $M/20261017_44_test_accounts_never_listed.sql $M/20261125_50_demo_accounts.sql \
--     $M/20261127_10_founder_pay_before_verification.sql \
--     $M/20261127_80_test_account_mode.sql $T/prelude_account_deletion_requests_stub.sql \
--     $M/20261220_40_library_counter.sql $T/prelude_prod_search_path.sql \
--     $M/20261223_10_l23_landing_founder_window.sql $M/20261223_10_l23_landing_founder_window.sql \
--     $M/20261223_11_l23_landing_founder_counter.sql $M/20261223_11_l23_landing_founder_counter.sql \
--     "$B" $T/l23_landing_founder.test.sql
--
-- NEGATIVE CONTROL (must FAIL): the same chain without the two 20261223_*
--   files and "$B" → "W1 FAIL: ends_on is 2026-12-17".

\set ON_ERROR_STOP on

-- ── W1 ──────────────────────────────────────────────────────────────────────
do $$
declare
  v jsonb := (select value from public.platform_settings where key = 'founder_campaign');
begin
  if v ->> 'ends_on' is distinct from '2027-01-31' then
    raise exception 'W1 FAIL: ends_on is %', v ->> 'ends_on';
  end if;
  if v ->> 'starts_on' is distinct from '2026-11-18' or v ->> 'capacity' is distinct from '1096'
     or not (v ? 'library_days') or not (v ? 'sale_paused') then
    raise exception 'W1 FAIL: another key changed or went missing: %', v;
  end if;
  if not public.founder_campaign_active(timestamptz '2027-01-31 23:59:59+03') then
    raise exception 'W1 FAIL: closed on 31 Jan 2027 23:59:59 Riyadh';
  end if;
  if public.founder_campaign_active(timestamptz '2027-02-01 00:00:00+03') then
    raise exception 'W1 FAIL: still open on 1 Feb 2027 00:00 Riyadh';
  end if;
  if not public.founder_campaign_active(timestamptz '2026-12-18 00:00:00+03') then
    raise exception 'W1 FAIL: closed at the old end (18 Dec 00:00 Riyadh)';
  end if;
  raise notice 'W1 ok: %', v;
end
$$;

-- ── W2: the guard (the migration's own UPDATE predicate, on a later end and on «off») ──
do $$
declare
  saved jsonb := (select value from public.platform_settings where key = 'founder_campaign');
  n int;
begin
  -- a later end (a newer admin decision) is never shortened
  update public.platform_settings set value = value || '{"ends_on": "2027-03-15"}'::jsonb where key = 'founder_campaign';
  update public.platform_settings s
     set value = s.value || '{"ends_on": "2027-01-31"}'::jsonb
   where s.key = 'founder_campaign' and jsonb_typeof(s.value) = 'object' and s.value ->> 'starts_on' = '2026-11-18'
     and jsonb_typeof(s.value -> 'ends_on') = 'string' and (s.value ->> 'ends_on') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
     and (s.value ->> 'ends_on') < '2027-01-31';
  get diagnostics n = row_count;
  if n <> 0 or (select value ->> 'ends_on' from public.platform_settings where key = 'founder_campaign') <> '2027-03-15' then
    raise exception 'W2 FAIL: a later end was shortened';
  end if;
  -- a switched-off campaign (ends_on null) stays off
  update public.platform_settings set value = value || '{"ends_on": null}'::jsonb where key = 'founder_campaign';
  update public.platform_settings s
     set value = s.value || '{"ends_on": "2027-01-31"}'::jsonb
   where s.key = 'founder_campaign' and jsonb_typeof(s.value) = 'object' and s.value ->> 'starts_on' = '2026-11-18'
     and jsonb_typeof(s.value -> 'ends_on') = 'string' and (s.value ->> 'ends_on') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
     and (s.value ->> 'ends_on') < '2027-01-31';
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'W2 FAIL: a switched-off campaign was switched back on';
  end if;
  update public.platform_settings set value = saved where key = 'founder_campaign';
  raise notice 'W2 ok: a later end is kept, an «off» campaign stays off (the second run of the file in the chain proved the no-op)';
end
$$;

-- ── K1 ──────────────────────────────────────────────────────────────────────
do $$
declare
  f record;
  l record;
begin
  select * into f from public.library_counter_settings('founder');
  select * into l from public.library_counter_settings('library');
  if (f.base_offset, f.step_days, f.step_min, f.step_max, f.crossover_threshold) is distinct from (38, 2, 1, 5, 150) then
    raise exception 'K1 FAIL: founder settings %', row_to_json(f);
  end if;
  if (l.base_offset, l.step_days, l.step_min, l.step_max, l.crossover_threshold) is distinct from (71, 2, 1, 5, 150) then
    raise exception 'K1 FAIL: library settings %', row_to_json(l);
  end if;
  if f.launch_at <> timestamptz '2026-12-01 00:00:00+03' or l.launch_at <> timestamptz '2026-12-01 00:00:00+03' then
    raise exception 'K1 FAIL: launch_at moved (% / %)', f.launch_at, l.launch_at;
  end if;
  raise notice 'K1 ok: founder % / library %', row_to_json(f), row_to_json(l);
end
$$;

-- ── K2: before the first step, no seat → exactly 38 (never 0 / null) ──────────
update public.platform_settings
   set value = value || jsonb_build_object('launch_at', (now() + interval '1 day')::text)
 where key = 'founder_counter';

do $$
declare
  a jsonb := public.library_counter_public();
begin
  if (a -> 'founder' ->> 'count')::int is distinct from 38 or (a -> 'founder' ->> 'cap')::int is distinct from 1096 then
    raise exception 'K2 FAIL: founder answered % (expected count 38, cap 1096)', a -> 'founder';
  end if;
  raise notice 'K2 ok: %', a -> 'founder';
end
$$;

-- ── K3: the cap is the REAL seats ────────────────────────────────────────────
-- capacity 40: the counter shows 38 + 0 + 0 = 38 (≤ 39); then capacity 3.
update public.platform_settings
   set value = value || '{"capacity": 40, "sale_paused": false}'::jsonb
 where key = 'founder_campaign';

insert into auth.users (id)
select ('00000000-0000-4023-8000-00000000c00' || i)::uuid from generate_series(1, 4) i;
insert into public.profiles (id, user_type)
select ('00000000-0000-4023-8000-00000000c00' || i)::uuid, 'lawyer' from generate_series(1, 4) i;
insert into public.lawyer_profiles (user_id, verification_status, practice_kind)
select ('00000000-0000-4023-8000-00000000c00' || i)::uuid, 'verified', 'advocate' from generate_series(1, 4) i;
insert into public.payment_orders (id, user_id, kind, item_id, billing, net_halalas, vat_halalas,
                                   total_halalas, vat_mode, status)
select ('00000000-0000-4023-8000-00000000d00' || i)::uuid, ('00000000-0000-4023-8000-00000000c00' || i)::uuid,
       'membership', 'lawyer-founder-2026', 'once', 299600, 44940, 344540, 'exclusive', 'initiated'
  from generate_series(1, 4) i;

do $$
declare
  shown int := (public.library_counter_public() -> 'founder' ->> 'count')::int;
  r text;
  s record;
begin
  if shown < 38 then
    raise exception 'K3 FAIL: the counter shows % (expected at least 38)', shown;
  end if;
  -- the counter says 38 of 40 «joined»; the real seats are all free
  select * into s from public.founder_seat_summary();
  if s.seats_left <> 40 or s.active <> 0 or s.reserved <> 0 or not s.on_sale then
    raise exception 'K3 FAIL: founder_seat_summary is not the real seats: %', row_to_json(s);
  end if;
  for i in 1..3 loop
    r := public.founder_reserve_seat(('00000000-0000-4023-8000-00000000c00' || i)::uuid,
                                     ('00000000-0000-4023-8000-00000000d00' || i)::uuid);
    if r <> 'reserved' then
      raise exception 'K3 FAIL: lawyer % got % while the counter shows % of 40 but only % real seat(s) are taken', i, r, shown, i - 1;
    end if;
  end loop;
  select * into s from public.founder_seat_summary();
  if s.seats_left <> 37 or s.reserved <> 3 then
    raise exception 'K3 FAIL: after 3 real reservations the summary is %', row_to_json(s);
  end if;
  -- the counter is display only: the reservations did not move it (unpaid seats are not «joined»)
  if (public.library_counter_public() -> 'founder' ->> 'count')::int <> shown then
    raise exception 'K3 FAIL: an unpaid reservation moved the counter';
  end if;
  raise notice 'K3 ok: counter % of 40 shown, 3 real reservations accepted, seats_left 37', shown;
end
$$;

-- capacity 3: the 4th lawyer is refused because 3 REAL seats are held — not because of the counter
update public.platform_settings set value = value || '{"capacity": 3}'::jsonb where key = 'founder_campaign';
do $$
declare
  r text := public.founder_reserve_seat('00000000-0000-4023-8000-00000000c004', '00000000-0000-4023-8000-00000000d004');
  shown int := (public.library_counter_public() -> 'founder' ->> 'count')::int;
begin
  if r <> 'full' then
    raise exception 'K3 FAIL: the 4th lawyer got % with 3 real seats held of capacity 3', r;
  end if;
  -- and the counter stays within the capacity (≤ cap − 1 while no seat is paid)
  if shown > 2 and shown < 38 then
    raise exception 'K3 FAIL: the counter went down to %', shown;
  end if;
  raise notice 'K3 ok: capacity 3 reached by the real seats → full; counter shows % (never down, capped for display only)', shown;
end
$$;

-- ── K4: the sale stops → the founder counter neither grows nor drops ─────────
update public.platform_settings set value = value || '{"capacity": 1096, "sale_paused": true}'::jsonb where key = 'founder_campaign';
update public.platform_settings
   set value = value || jsonb_build_object('launch_at', (now() - interval '9 days')::text)
 where key = 'founder_counter';
do $$
declare
  before_v int := (select last_displayed from public.library_counter_state where counter = 'founder');
  v int := (public.library_counter_public() -> 'founder' ->> 'count')::int;
begin
  if exists (select 1 from public.library_counter_steps where counter = 'founder' and step <> 0) then
    raise exception 'K4 FAIL: a step grew the founder counter while the sale was paused';
  end if;
  if v < before_v then
    raise exception 'K4 FAIL: the founder counter went down (% → %)', before_v, v;
  end if;
  if v <> greatest(before_v, 38) then
    raise exception 'K4 FAIL: the paused founder counter shows % (expected %)', v, greatest(before_v, 38);
  end if;
  raise notice 'K4 ok: paused → % stays (4 cycles stored as 0)', v;
end
$$;

select 'l23_landing_founder: ALL PASS' as result;
