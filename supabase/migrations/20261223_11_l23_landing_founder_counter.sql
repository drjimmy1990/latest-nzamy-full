-- =============================================================================
-- Migration: 20261223_11_l23_landing_founder_counter.sql   (verify id: l23_landing)
-- =============================================================================
-- PURPOSE (owner replies of 1 Dec 2026, file 01 §١ item ٤: س١، س٢٣، س٢٤،
-- س٢٥، س٢٦; batch l23 «landing»)
--
--   The two public counters of 20261220_40 get the owner's numbers:
--     founder_counter: base_offset 0 → 38 (س٢٣), step 1–5 every 2 days,
--                      crossover_threshold 150 (س٢٤);
--     library_counter: base_offset 71 (س١, unchanged), step 1–5 every 2
--                      days, crossover_threshold 150 (س٢٤).
--   Only these five fields are written; launch_at and anything else stay.
--   Nothing else changes: the rule (base + stored steps + real paid seats
--   until real reaches 150, then real; never down; the founder number frozen
--   while the sale is closed — س٢٦) is 20261220_40's, as is the seat
--   capacity bound (at most capacity − 1 while a seat is free).
--
--   Why the founder counter answered `"founder": null` on 1 Dec: with
--   base_offset 0, no 2-day step yet (launch_at 1 Dec 00:00) and no paid seat,
--   library_counter_public() answered count 0, and the route's parser accepts
--   1..10,000,000 only (parseLibraryCounter: a 0 hides the band). The first
--   step (3 Dec 00:00) made it 1. With base 38 it is never 0.
--
--   /founder (same deploy) shows «المنضمون» = this number and «المقاعد
--   المتبقية» = capacity − this number (owner س٢٥). DISPLAY ONLY: seat
--   reservation and the sale cap are founder_reserve_seat() /
--   founder_seat_summary() on the REAL seats, which this file does not touch.
--
-- RUN: WITH the deploy of batch l23 (right after it). Before the deploy the old
--   /founder would show the new joined number (≈ 39) in its lower band next
--   to the real «المتبقي ١٬٠٩٦ من ١٬٠٩٦» in the hero.
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261223_11_l23_landing_founder_counter.sql
-- Expected:
--   NOTICE  20261223_11 platform_settings founder_counter: {…"base_offset": 0…} → {…"base_offset": 38…}
--   NOTICE  20261223_11 platform_settings library_counter: <before> → <after> (the same when it was already 71/2/1/5/150)
--   NOTICE  20261223_11 founder now: real <r>, steps <s> over <c> cycle(s), last shown <l> → next answer about <38 + s + r>
--   NOTICE  l23_landing 20261223_11 verify: OK — …
--   then one row (migration, ok = t). Re-runnable (a second run prints the same
--   value on both sides).
--
-- Docker proof: supabase/tests/rls/l23_landing_founder.test.sql.
--
-- ROLLBACK (manual): set founder_counter base_offset back to 0 in the admin
--   counter card — the number shown never goes down (20261220_40), so a
--   rollback only stops it from growing faster.
-- =============================================================================

set lock_timeout = '5s';

begin;

-- ── 0. preconditions ─────────────────────────────────────────────────────────
do $pre$
begin
  if to_regprocedure('public.library_counter_public()') is null
     or to_regprocedure('public.library_counter_admin()') is null
     or to_regprocedure('public.library_counter_settings(text)') is null then
    raise exception '20261223_11: run 20261220_40_library_counter.sql first';
  end if;
  if not exists (select 1 from public.platform_settings where key = 'founder_counter')
     or not exists (select 1 from public.platform_settings where key = 'library_counter') then
    raise exception '20261223_11: platform_settings founder_counter / library_counter is missing (run 20261220_40 first)';
  end if;
end
$pre$;

create temp table _l23_counter_before on commit drop as
  select s.key, s.value from public.platform_settings s where s.key in ('library_counter', 'founder_counter');

-- ── 1. the owner's numbers (five fields; launch_at and the rest kept) ────────
update public.platform_settings s
   set value = (case when jsonb_typeof(s.value) = 'object' then s.value else '{}'::jsonb end)
               || case s.key
                    when 'founder_counter' then '{"base_offset": 38, "step_days": 2, "step_min": 1, "step_max": 5, "crossover_threshold": 150}'::jsonb
                    else '{"base_offset": 71, "step_days": 2, "step_min": 1, "step_max": 5, "crossover_threshold": 150}'::jsonb
                  end
 where s.key in ('library_counter', 'founder_counter');

do $rows$
declare
  r record;
  a jsonb;
begin
  for r in select s.key, b.value as before_value, s.value as after_value
             from public.platform_settings s
             join _l23_counter_before b on b.key = s.key
            order by s.key desc loop
    raise notice '20261223_11 platform_settings %: % → %', r.key, r.before_value::text, r.after_value::text;
  end loop;
  -- read only (no tick): what the next public answer will be built from
  a := public.library_counter_admin() -> 'founder';
  raise notice '20261223_11 founder now: real %, steps % over % cycle(s), last shown %, crossed %  → next answer about % (never below the last shown)',
    a ->> 'real', a ->> 'stepsSum', a ->> 'cycle', coalesce(a ->> 'displayed', 'none'), coalesce(a ->> 'crossedAt', 'no'),
    case when a ->> 'crossedAt' is null
         then 38 + coalesce((a ->> 'stepsSum')::integer, 0) + coalesce((a ->> 'real')::integer, 0)
         else coalesce((a ->> 'real')::integer, 0) end;
end
$rows$;

-- ── 2. self-check ────────────────────────────────────────────────────────────
do $verify$
declare
  missing text := '';
  f record;
  l record;
  def text;
begin
  select * into f from public.library_counter_settings('founder');
  select * into l from public.library_counter_settings('library');
  if f.base_offset is distinct from 38 or f.step_days is distinct from 2 or f.step_min is distinct from 1
     or f.step_max is distinct from 5 or f.crossover_threshold is distinct from 150 then
    missing := missing || format(' founder settings read as base %s, every %s day(s), %s..%s, crossover %s;',
                                 f.base_offset, f.step_days, f.step_min, f.step_max, f.crossover_threshold);
  end if;
  if l.base_offset is distinct from 71 or l.step_days is distinct from 2 or l.step_min is distinct from 1
     or l.step_max is distinct from 5 or l.crossover_threshold is distinct from 150 then
    missing := missing || format(' library settings read as base %s, every %s day(s), %s..%s, crossover %s;',
                                 l.base_offset, l.step_days, l.step_min, l.step_max, l.crossover_threshold);
  end if;
  -- launch_at kept
  if exists (select 1 from public.platform_settings s join _l23_counter_before b on b.key = s.key
              where (s.value -> 'launch_at') is distinct from (b.value -> 'launch_at')) then
    missing := missing || ' a launch_at changed;';
  end if;
  -- the display rule of 20261220_40 is still there (never down, stored steps, the capacity bound)
  set local search_path = '';
  def := pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure('public.library_counter_tick(text)'));
  if pg_catalog.strpos(def, 'greatest(v_shown, v_last)') = 0
     or pg_catalog.strpos(def, 'on conflict (counter, cycle_index) do nothing') = 0
     or pg_catalog.strpos(def, 'founder_campaign_limits()') = 0 then
    missing := missing || ' library_counter_tick lost its never-down rule, its stored steps or the seat capacity bound;';
  end if;
  if missing <> '' then
    raise exception 'l23_landing 20261223_11 verify:%', missing;
  end if;
  raise notice 'l23_landing 20261223_11 verify: OK — founder 38 / library 71, 1..5 every 2 days, crossover 150 for both, launch_at kept, the 20261220_40 rule (never down, capacity bound) intact';
end
$verify$;

commit;

select '20261223_11 founder counter base 38, crossover 150 (owner 1 Dec §١ item ٤)' as migration,
       coalesce((select (value ->> 'base_offset') = '38' and (value ->> 'crossover_threshold') = '150'
                   from public.platform_settings where key = 'founder_counter'), false)
       and coalesce((select (value ->> 'base_offset') = '71' and (value ->> 'crossover_threshold') = '150'
                       from public.platform_settings where key = 'library_counter'), false) as ok;
