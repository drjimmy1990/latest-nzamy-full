-- =============================================================================
-- Migration: 20261224_10_l24_offer_lawyer30_jan31.sql   (verify id: l24_offer)
-- =============================================================================
-- PURPOSE (owner replies of 1–2 Dec 2026, file 01 item ١١ place ٨ — «وفق قرار
-- المالك س٢»; batch l24 «offer»)
--
--   The LAWYER30 library campaign (slug library_30d_launch_v3) is extended to
--   the founder window's last day, Riyadh time:
--     ends_at 2026-12-31 23:59:59+03  →  2027-01-31 23:59:59+03
--   Same convention as 20261220_11: redeem_verified_lawyer_trial_coupon
--   accepts the code while now() < ends_at, so the last second accepted is
--   31 Jan 23:59:58 (the founder sale closes at 1 Feb 00:00, one second
--   later — founder_campaign_active() counts Riyadh days).
--   Nothing else moves: is_active, starts_at (2026-12-01 00:00+03), the code,
--   lib-m1, 30 days, the 25 fallback points and the cap stay as they are.
--
--   Everything that shows the end READS this row (no typed date in the code):
--   the countdown «ينتهي العرض بتوقيت الرياض (٣١ يناير ٢٠٢٧)» (GET
--   /api/v1/campaigns/library-trial → CampaignCountdown), /laws-offer-terms
--   (its dates), the /laws-offer Product JSON-LD priceValidUntil, the guest
--   popup and the /laws counter link (live or not). NOT tied to the campaign
--   end, so nothing else to move: a redeemed month is trial_days from the
--   redemption (library_grant_access), the free-memo credit is now() + 30
--   days from the redemption (20261220_20), the follow-ups follow the
--   redemption's own dates.
--
--   Guard (a narrow predicate): ONLY the slug row, only while it is ACTIVE,
--   only with the owner's 1 Dec start (2026-12-01 00:00+03, 20261220_11), and
--   only when its end is BEFORE 2027-01-31 23:59:59+03. So:
--     * closed on purpose (is_active = false)  → left closed, rows changed 0;
--     * a later end (a newer decision)         → never shortened, rows 0;
--     * another start (opened by hand)         → left as is, rows 0, and the
--       verify below raises (an active campaign must end on 31 Jan) — run
--       20261220_11 first, then this file.
--   Prints the row before and after, and the rows changed.
--
-- RUN: right AFTER the deploy of batch l24 (the deploy carries the widened
--   `verify:l21_lawyer30_open` block of _verify.sql, which otherwise reads `f`
--   once ends_at moves) — and in any case BEFORE 2026-12-31 23:59:59 Riyadh,
--   when the old window closes the code. No application code depends on the
--   new date; the old code shows it correctly too.
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261224_10_l24_offer_lawyer30_jan31.sql
-- Expected:
--   NOTICE  20261224_10 before: active=t starts=2026-11-30 21:00:00+00 ends=2026-12-31 20:59:59+00 …
--   NOTICE  20261224_10 after:  active=t starts=2026-11-30 21:00:00+00 ends=2027-01-31 20:59:59+00 — rows changed: 1
--     (a re-run: «rows changed: 0 (already 31 Jan 2027 or later, closed, or not the 1 Dec campaign — left as is)»)
--   NOTICE  l24_offer 20261224_10 verify: OK — …
--   then one row (migration, ok = t).
--
-- RE-RUN HAZARD: re-running 20261220_11_l21_lawyer30_open.sql AFTER this file
--   puts ends_at back to 2026-12-31 23:59:59+03 (its guard resets an active
--   row with other dates to its own window) — run this file again after it.
--
-- Docker proof: supabase/tests/rls/l24_offer_lawyer30.test.sql (chain in its
-- header; positive ×2, closed-on-purpose and later-end variants, and a
-- negative control that must FAIL).
--
-- ROLLBACK (manual, only on the owner's word — back to 31 Dec):
--   update public.verified_library_trial_campaign set ends_at = '2026-12-31 23:59:59+03'
--    where slug = 'library_30d_launch_v3' and ends_at = '2027-01-31 23:59:59+03';
-- =============================================================================

set lock_timeout = '10s';

begin;

-- ── 0. preconditions ─────────────────────────────────────────────────────────
do $pre$
begin
  if to_regclass('public.verified_library_trial_campaign') is null then
    raise exception '20261224_10: public.verified_library_trial_campaign is missing — run 20261215_10_verified_library_trial.sql first';
  end if;
  if to_regprocedure('public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text)') is null then
    raise exception '20261224_10: public.redeem_verified_lawyer_trial_coupon is missing — run 20261215_10_verified_library_trial.sql first';
  end if;
  if not exists (select 1 from public.verified_library_trial_campaign where slug = 'library_30d_launch_v3') then
    raise exception '20261224_10: the campaign row library_30d_launch_v3 is missing — run 20261215_10 and 20261220_11 first';
  end if;
end
$pre$;

create temp table _l24_offer_before on commit drop as
  select c.* from public.verified_library_trial_campaign c where c.slug = 'library_30d_launch_v3';

-- ── 1. ends_at → 2027-01-31 23:59:59+03 (the open 1 Dec campaign only; never shortened) ──
do $move$
declare
  v_new  constant timestamptz := '2027-01-31 23:59:59+03';
  v_row  record;
  n      integer;
begin
  select c.is_active, c.starts_at, c.ends_at, c.coupon_code, c.plan_ref, c.trial_days, c.max_redemptions
    into v_row from _l24_offer_before c;
  raise notice '20261224_10 before: active=% starts=% ends=% code=% plan=% days=% cap=%',
    v_row.is_active, v_row.starts_at, v_row.ends_at, v_row.coupon_code, v_row.plan_ref, v_row.trial_days,
    coalesce(v_row.max_redemptions::text, 'none');

  update public.verified_library_trial_campaign c
     set ends_at = v_new
   where c.slug = 'library_30d_launch_v3'
     and c.is_active
     and c.starts_at = '2026-12-01 00:00:00+03'::timestamptz
     and c.ends_at < v_new;
  get diagnostics n = row_count;

  select c.is_active, c.starts_at, c.ends_at into v_row
    from public.verified_library_trial_campaign c where c.slug = 'library_30d_launch_v3';
  raise notice '20261224_10 after:  active=% starts=% ends=% — rows changed: %', v_row.is_active, v_row.starts_at, v_row.ends_at,
    n::text || case when n = 0 then ' (already 31 Jan 2027 or later, closed, or not the 1 Dec campaign — left as is)' else '' end;
end
$move$;

-- ── 2. self-check ────────────────────────────────────────────────────────────
do $verify$
declare
  b        record;
  c        record;
  missing  text := '';
  open_at  boolean;
  t        timestamptz;
begin
  set local search_path = '';
  select * into b from pg_temp._l24_offer_before;
  select * into c from public.verified_library_trial_campaign where slug = 'library_30d_launch_v3';

  -- every column but ends_at kept as it was
  if c.is_active is distinct from b.is_active or c.starts_at is distinct from b.starts_at
     or c.coupon_code is distinct from b.coupon_code or c.plan_ref is distinct from b.plan_ref
     or c.trial_days is distinct from b.trial_days or c.fallback_ai_points is distinct from b.fallback_ai_points
     or c.max_redemptions is distinct from b.max_redemptions or c.id is distinct from b.id then
    missing := missing || ' a column other than ends_at changed;';
  end if;
  -- never shortened
  if c.ends_at < b.ends_at then
    missing := missing || format(' ends_at was shortened (%s → %s);', b.ends_at, c.ends_at);
  end if;

  if c.is_active then
    -- an active campaign ends on 31 Jan 2027 23:59:59 Riyadh (or later), from the owner's 1 Dec start
    if c.ends_at < '2027-01-31 23:59:59+03'::timestamptz then
      missing := missing || format(' the campaign is active but ends %s, not 2027-01-31 23:59:59+03 (start %s — run 20261220_11 first);', c.ends_at, c.starts_at);
    end if;
    if c.ends_at = '2027-01-31 23:59:59+03'::timestamptz then
      -- the redeem function's own window test (20261215_10 / 20261220_20), at five instants
      foreach t in array array['2026-12-31 23:59:59+03', '2027-01-15 12:00:00+03', '2027-01-31 23:59:58+03']::timestamptz[] loop
        open_at := not (not c.is_active or t < c.starts_at or t >= c.ends_at);
        if not open_at then missing := missing || format(' closed at %s;', t); end if;
      end loop;
      foreach t in array array['2027-01-31 23:59:59+03', '2027-02-01 00:00:00+03']::timestamptz[] loop
        open_at := not (not c.is_active or t < c.starts_at or t >= c.ends_at);
        if open_at then missing := missing || format(' still open at %s;', t); end if;
      end loop;
    end if;
    if pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text)'::pg_catalog.regprocedure),
         'if not v_camp.is_active or now() < v_camp.starts_at or now() >= v_camp.ends_at then') = 0 then
      missing := missing || ' the redeem function no longer tests the window as [starts_at, ends_at) — re-check this file;';
    end if;
  end if;

  if missing <> '' then
    raise exception 'l24_offer 20261224_10 verify:%', missing;
  end if;
  if c.is_active then
    raise notice 'l24_offer 20261224_10 verify: OK — LAWYER30 active % → %, other columns kept%',
      c.starts_at, c.ends_at,
      case when c.ends_at = '2027-01-31 23:59:59+03'::timestamptz
           then ' (Riyadh: open through 31 Jan 2027 23:59:58, closed from 23:59:59)'
           else ' (a later end, kept — never shortened)' end;
  else
    raise notice 'l24_offer 20261224_10 verify: OK — LAWYER30 is CLOSED (closed on purpose: left closed, ends %), nothing extended', c.ends_at;
  end if;
end
$verify$;

commit;

select '20261224_10 l24 LAWYER30 extended to 31 Jan 2027 23:59:59 Riyadh (owner 1 Dec item ١١ / س٢)' as migration,
       coalesce((select not c.is_active or c.ends_at >= '2027-01-31 23:59:59+03'::timestamptz
                   from public.verified_library_trial_campaign c where c.slug = 'library_30d_launch_v3'), false) as ok;
