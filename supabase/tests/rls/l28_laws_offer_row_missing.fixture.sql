-- l28_laws_offer_row_missing.fixture.sql — fix round 1 (review M9): after the
-- switch the LAWYER30 row disappears (renamed here; Docker only), so the
-- _verify l28 block must print f: the key is set but its row is gone.
update public.verified_library_trial_campaign set slug = 'library_30d_launch_v3_gone' where slug = 'library_30d_launch_v3';
