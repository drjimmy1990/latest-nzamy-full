-- =============================================================================
-- Migration: 20261220_11_l21_lawyer30_open.sql   (verify id: l21_lawyer30_open)
-- =============================================================================
-- PURPOSE (owner package v4.5, 1 Dec 2026 — P-02 / TC-02; batch l21 «points»)
--
--   Opens the LAWYER30 campaign seeded CLOSED by 20261215_10, with the owner's
--   window: 30 days from the day it is shown on the site, Riyadh time —
--     starts_at = 2026-12-01 00:00:00+03
--     ends_at   = 2026-12-31 23:59:59+03
--   on the row slug = 'library_30d_launch_v3' only (is_active = true). The
--   countdown on /laws-offer reads ends_at; redeem_verified_lawyer_trial_coupon
--   accepts the code only inside [starts_at, ends_at).
--
-- GUARD (never re-opens a campaign someone closed on purpose):
--   * row missing                         → ERROR (run 20261215_10 first);
--   * already active with these dates     → nothing, NOTICE «already open»;
--   * the seed shape (inactive, starts_at = ends_at), or ACTIVE with other
--     dates (e.g. opened by hand with the l20 run sheet's now())
--                                         → set to the owner's window, 1 row;
--   * INACTIVE with a real window (closed by hand after being opened)
--                                         → nothing, NOTICE «closed on purpose,
--     left closed»; to open it anyway run, in the same psql session first:
--       set nzamy.l21_reopen_lawyer30 = 'REOPEN LAWYER30';
-- Prints the row before and after, and the rows changed.
-- The other columns (code, plan lib-m1, 30 days, fallback points, cap) are
-- left as they are.
--
-- HOW TO RUN (server):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261220_11_l21_lawyer30_open.sql 2>&1 | grep -E 'NOTICE|ERROR'
--   Expect: NOTICE  20261220_11: before — active=f starts=… ends=… (the seed: starts = ends)
--           NOTICE  20261220_11: after — active=t starts=2026-11-30 21:00:00+00 ends=2026-12-31 20:59:59+00 — rows changed: 1
--           NOTICE  l21_lawyer30_open verify: OK …
--   A re-run: «already open with the owner's window — rows changed: 0».
--
-- RUN ORDER: AFTER THE DEPLOY of batch l21 (the new code skips the LAWYER30
-- holders in the general library-ending reminder, P-02; the /laws-offer v4
-- page ships with it). 20261215_10 must have run (it did, l20).
--
-- ROLLBACK (closes the campaign; redemptions already made keep their month):
--   update public.verified_library_trial_campaign set is_active = false where slug = 'library_30d_launch_v3';
-- =============================================================================

begin;
set local lock_timeout = '10s';

do $$
declare
  c_start constant timestamptz := '2026-12-01 00:00:00+03';
  c_end   constant timestamptz := '2026-12-31 23:59:59+03';
  v_row   record;
  v_rows  int := 0;
  v_force boolean := coalesce(current_setting('nzamy.l21_reopen_lawyer30', true), '') = 'REOPEN LAWYER30';
begin
  if to_regclass('public.verified_library_trial_campaign') is null then
    raise exception '20261220_11: public.verified_library_trial_campaign is missing — run 20261215_10_verified_library_trial.sql first';
  end if;

  select c.slug, c.is_active, c.starts_at, c.ends_at, c.plan_ref, c.trial_days, c.max_redemptions
    into v_row
    from public.verified_library_trial_campaign c
   where c.slug = 'library_30d_launch_v3'
   for update;
  if not found then
    raise exception '20261220_11: the campaign row library_30d_launch_v3 is missing — run 20261215_10_verified_library_trial.sql first';
  end if;
  raise notice '20261220_11: before — active=% starts=% ends=% plan=% days=% cap=%',
    v_row.is_active, v_row.starts_at, v_row.ends_at, v_row.plan_ref, v_row.trial_days, coalesce(v_row.max_redemptions::text, 'none');

  if v_row.is_active and v_row.starts_at = c_start and v_row.ends_at = c_end then
    raise notice '20261220_11: already open with the owner''s window — rows changed: 0';
    return;
  end if;

  if not v_row.is_active and v_row.starts_at <> v_row.ends_at and not v_force then
    raise notice '20261220_11: the campaign was opened and then CLOSED on purpose (starts % / ends %) — left closed, rows changed: 0. To open it anyway: set nzamy.l21_reopen_lawyer30 = ''REOPEN LAWYER30''; then run this file again in that session.',
      v_row.starts_at, v_row.ends_at;
    return;
  end if;

  update public.verified_library_trial_campaign
     set is_active = true, starts_at = c_start, ends_at = c_end
   where slug = 'library_30d_launch_v3';
  get diagnostics v_rows = row_count;

  select c.is_active, c.starts_at, c.ends_at into v_row
    from public.verified_library_trial_campaign c where c.slug = 'library_30d_launch_v3';
  raise notice '20261220_11: after — active=% starts=% ends=% — rows changed: %', v_row.is_active, v_row.starts_at, v_row.ends_at, v_rows;
end
$$;

commit;

-- ── verify (the stored row only, never now(): it stays OK after 31 Dec) ──────
do $$
begin
  if not coalesce((select c.is_active
                          and c.starts_at = '2026-12-01 00:00:00+03'::timestamptz
                          and c.ends_at = '2026-12-31 23:59:59+03'::timestamptz
                          and c.plan_ref = 'lib-m1'
                     from public.verified_library_trial_campaign c
                    where c.slug = 'library_30d_launch_v3'), false) then
    raise exception 'l21_lawyer30_open verify: library_30d_launch_v3 is not active with 2026-12-01 00:00+03 → 2026-12-31 23:59:59+03 (or it was closed on purpose and left closed — see the NOTICE above)';
  end if;
  raise notice 'l21_lawyer30_open verify: OK — LAWYER30 active 2026-12-01 00:00+03 → 2026-12-31 23:59:59+03, lib-m1';
end
$$;

select '20261220_11 l21 LAWYER30 open 1–31 Dec 2026 (owner P-02)' as migration,
       coalesce((select c.is_active and c.ends_at = '2026-12-31 23:59:59+03'::timestamptz
                   from public.verified_library_trial_campaign c where c.slug = 'library_30d_launch_v3'), false) as ok;
