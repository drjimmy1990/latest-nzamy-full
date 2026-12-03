-- =============================================================================
-- Migration: 20261223_10_l23_landing_founder_window.sql   (verify id: l23_landing)
-- =============================================================================
-- PURPOSE (owner replies of 1 Dec 2026, file 01 §١ item ٣ / س٢; batch l23
-- «landing»)
--
--   The founder-lawyer campaign window moves from 17 Dec 2026 to 31 Jan 2027
--   (Riyadh), so it covers the whole December LAWYER30 bridge:
--     platform_settings founder_campaign.ends_on: "2026-12-17" → "2027-01-31".
--   founder_campaign_active() reads Riyadh days, both included, so the sale
--   now closes at 1 Feb 2027 00:00 Riyadh (exclusive), and every reader that
--   derives the date from the setting follows: GET /api/v1/campaigns/active
--   (the /founder countdown, the /pricing card's «آخر يوم في الحملة»), the
--   offers system, founder_reserve_seat / founder_seat_summary (on_sale) and
--   the founder counter's growth (it grows only while on sale).
--   Every other key of the setting (starts_on, capacity, sale_paused,
--   library_days, …) is kept as it is.
--
--   Guard (a narrow predicate): only the 18 Nov campaign's row
--   (starts_on = 2026-11-18) whose ends_on is a date BEFORE 2027-01-31 is
--   moved. A later end (a newer admin decision) is never shortened; a null
--   ends_on (the admin switched the campaign off) is left off. Re-runnable: a
--   second run changes nothing and says so.
--
--   The text side (same deploy): /founder-terms item ٢ «المدة» says «… حتى
--   31 يناير 2027 بتوقيت الرياض …» (src/lib/founder/founderTerms.ts).
--
-- RUN: right AFTER the deploy of batch l23 (so /founder-terms and the
--   database say the same date the same day) — and in any case BEFORE
--   17 Dec 2026 23:59 Riyadh, when the old window closes the sale.
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261223_10_l23_landing_founder_window.sql
-- Expected:
--   NOTICE  20261223_10 founder_campaign before: {…"ends_on": "2026-12-17"…}
--   NOTICE  20261223_10 founder_campaign after:  {…"ends_on": "2027-01-31"…} (rows changed: 1)
--     (a re-run: «rows changed: 0 (already 2027-01-31 or later)»)
--   NOTICE  l23_landing 20261223_10 verify: OK — …
--   then one row (migration, ok = t).
--
-- RE-RUN HAZARD: re-running 20261122_10_founder_campaign_nov18.sql puts
--   ends_on back to 2026-12-17 — run this file again after it.
--
-- Docker proof: supabase/tests/rls/l23_landing_founder.test.sql (chain in its
-- header; positive ×2 + a negative control).
--
-- ROLLBACK (manual, only on the owner's word):
--   update public.platform_settings set value = value || '{"ends_on": "2026-12-17"}'::jsonb
--    where key = 'founder_campaign';
-- =============================================================================

set lock_timeout = '5s';

begin;

-- ── 0. preconditions ─────────────────────────────────────────────────────────
do $pre$
begin
  if to_regclass('public.platform_settings') is null then
    raise exception '20261223_10: public.platform_settings is missing';
  end if;
  if to_regprocedure('public.founder_campaign_active(timestamptz)') is null then
    raise exception '20261223_10: public.founder_campaign_active(timestamptz) is missing (20261021_50)';
  end if;
  if not exists (select 1 from public.platform_settings where key = 'founder_campaign') then
    raise exception '20261223_10: platform_settings founder_campaign is missing (20261021_50 / 20261122_10)';
  end if;
end
$pre$;

create temp table _l23_fw_before on commit drop as
  select s.value from public.platform_settings s where s.key = 'founder_campaign';

-- ── 1. ends_on → 2027-01-31 (the 18 Nov campaign only; never shortened) ──────
do $move$
declare
  v_before jsonb := (select b.value from _l23_fw_before b);
  v_after  jsonb;
  n        integer;
begin
  raise notice '20261223_10 founder_campaign before: %', v_before;

  update public.platform_settings s
     set value = s.value || '{"ends_on": "2027-01-31"}'::jsonb
   where s.key = 'founder_campaign'
     and jsonb_typeof(s.value) = 'object'
     and s.value ->> 'starts_on' = '2026-11-18'
     and jsonb_typeof(s.value -> 'ends_on') = 'string'
     and (s.value ->> 'ends_on') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
     and (s.value ->> 'ends_on') < '2027-01-31';
  get diagnostics n = row_count;

  select s.value into v_after from public.platform_settings s where s.key = 'founder_campaign';
  raise notice '20261223_10 founder_campaign after:  % (rows changed: %)%', v_after, n,
    case when n = 0 then ' (already 2027-01-31 or later, switched off, or not the 18 Nov campaign — left as is)' else '' end;
end
$move$;

-- ── 2. self-check ────────────────────────────────────────────────────────────
do $verify$
declare
  v_before jsonb := (select b.value from _l23_fw_before b);
  v        jsonb := (select s.value from public.platform_settings s where s.key = 'founder_campaign');
  missing  text := '';
  k        text;
begin
  if v is null or jsonb_typeof(v) <> 'object' then
    raise exception 'l23_landing 20261223_10 verify: founder_campaign is not an object: %', v;
  end if;
  -- the 18 Nov campaign ends on 31 Jan 2027 or later (a null end = switched off by the admin: left as is)
  if v ->> 'starts_on' = '2026-11-18' and v -> 'ends_on' is not null and jsonb_typeof(v -> 'ends_on') <> 'null'
     and not coalesce((v ->> 'ends_on') >= '2027-01-31', false) then
    missing := missing || format(' ends_on is %s, not 2027-01-31;', v ->> 'ends_on');
  end if;
  -- every other key kept as it was
  for k in select jsonb_object_keys(coalesce(v_before, '{}'::jsonb)) loop
    if k <> 'ends_on' and (v -> k) is distinct from (v_before -> k) then
      missing := missing || format(' %s changed (%s → %s);', k, v_before -> k, v -> k);
    end if;
  end loop;
  -- the Riyadh last day: open on 31 Jan 23:59:59, closed at 1 Feb 00:00
  if v ->> 'ends_on' = '2027-01-31' and v ->> 'starts_on' = '2026-11-18' then
    if not coalesce(public.founder_campaign_active(timestamptz '2027-01-31 23:59:59+03'), false) then
      missing := missing || ' founder_campaign_active is false on 31 Jan 2027 23:59:59 Riyadh;';
    end if;
    if coalesce(public.founder_campaign_active(timestamptz '2027-02-01 00:00:00+03'), true) then
      missing := missing || ' founder_campaign_active is still true on 1 Feb 2027 00:00 Riyadh;';
    end if;
    if not coalesce(public.founder_campaign_active(timestamptz '2026-12-18 12:00:00+03'), false) then
      missing := missing || ' founder_campaign_active is false on 18 Dec 2026 (the old end);';
    end if;
  end if;
  if missing <> '' then
    raise exception 'l23_landing 20261223_10 verify:%', missing;
  end if;
  raise notice 'l23_landing 20261223_10 verify: OK — founder_campaign % → %, other keys kept, open through 31 Jan 2027 (Riyadh), closed from 1 Feb 00:00',
    coalesce(v ->> 'starts_on', 'null'), coalesce(v ->> 'ends_on', 'null');
end
$verify$;

commit;

select '20261223_10 founder window to 31 Jan 2027 (owner 1 Dec §١ item ٣)' as migration,
       coalesce((select (value ->> 'ends_on') >= '2027-01-31' or value ->> 'starts_on' is distinct from '2026-11-18'
                   from public.platform_settings where key = 'founder_campaign'), false) as ok;
