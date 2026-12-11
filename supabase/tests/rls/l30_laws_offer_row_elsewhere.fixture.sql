-- l30_laws_offer_row_elsewhere.fixture.sql — the LAWYER30 row does NOT end at
-- today's 2026-12-20 00:00+03 when 20270107_30 runs (an admin moved it by
-- hand): the guarded UPDATE must leave it alone, the migration must WARN and
-- still install its functions, and _verify l30 must read f. Docker only.
update public.verified_library_trial_campaign set ends_at = '2026-12-25 00:00:00+03' where slug = 'library_30d_launch_v3';
