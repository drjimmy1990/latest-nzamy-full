-- l28_laws_offer_switch.fixture.sql — the admin step after the deploy, as the
-- user runs it (twice, to prove the second call is a no-op), so the _verify
-- blocks that follow read the state AFTER the switch. Docker only.
-- Fix round 1 (review M1/M8): the first call passes p_force => true so the
-- chain runs after 2026-12-20 too (that date's free stage is then over); the
-- second, unforced, is the identical re-assertion, never refused.
select public.laws_offer_set_stage1_start('2026-12-10 00:00:00+03', p_force => true) as first_call;
select public.laws_offer_set_stage1_start('2026-12-10 00:00:00+03') as second_call;
