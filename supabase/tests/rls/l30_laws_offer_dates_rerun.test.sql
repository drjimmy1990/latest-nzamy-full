-- l30_laws_offer_dates_rerun.test.sql — 20270107_30 re-run AFTER an admin set
-- the paid300 start (l30_laws_offer_paid300.fixture.sql) keeps the admin's
-- dates: the keys are written only when absent, the row moved only from
-- 2026-12-20 00:00+03. Chain: … 20270107_30 l30_laws_offer_paid300.fixture.sql
-- 20270107_30 <verify blocks> this file. Every assertion RAISES.
\set ON_ERROR_STOP on
do $$
begin
  if (select ps.value from public.platform_settings ps where ps.key = 'laws_offer_stage3_starts_at') is distinct from '"2027-01-31T21:00:00.000000Z"'::jsonb
     or (select ps.value from public.platform_settings ps where ps.key = 'laws_offer_stage2_starts_at') is distinct from '"2026-12-31T21:00:00.000000Z"'::jsonb then
    raise exception 'R1 FAIL: the re-run overwrote the admin''s dates: % / %',
      (select ps.value from public.platform_settings ps where ps.key = 'laws_offer_stage2_starts_at'),
      (select ps.value from public.platform_settings ps where ps.key = 'laws_offer_stage3_starts_at');
  end if;
  if (select vc.ends_at from public.verified_library_trial_campaign vc where vc.slug = 'library_30d_launch_v3') <> '2027-01-01 00:00:00+03'::timestamptz
     or public.laws_offer_stage('2027-02-02 00:00:00+03') <> 'paid300' or public.laws_offer_stage('2027-01-05 00:00:00+03') <> 'paid150' then
    raise exception 'R1 FAIL: after the re-run the row / the stages are wrong';
  end if;
  raise notice 'R1 PASS: a re-run keeps the admin''s paid300 start (2027-02-02 paid300) and the row at 2027-01-01 00:00+03';
  raise notice 'l30_laws_offer_dates_rerun: ALL PASS';
end $$;
