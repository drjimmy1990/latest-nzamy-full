-- l30_laws_offer_paid300.fixture.sql — an admin sets the paid300 start
-- (1 Feb 2027 00:00 Riyadh) after 20270107_30, so a later re-run of the
-- migration can be shown to keep it (l30_laws_offer_dates_rerun.test.sql).
-- p_force => true so the chain runs on any day. Docker only.
select public.laws_offer_set_stage_dates('2027-01-01 00:00:00+03', '2027-02-01 00:00:00+03', p_force => true) as paid300_set;
