-- l28_laws_offer_switch.fixture.sql — the admin step after the deploy, as the
-- user runs it (twice, to prove the second call is a no-op), so the _verify
-- blocks that follow read the state AFTER the switch. Docker only.
select public.laws_offer_set_stage1_start('2026-12-10 00:00:00+03') as first_call;
select public.laws_offer_set_stage1_start('2026-12-10 00:00:00+03') as second_call;
