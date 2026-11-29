-- sabotage_l20_paylinks_session_read.sql — NEGATIVE CONTROL for
-- l20_admin_payment_links.test.sql: hands sessions the table and the apply
-- function. Run it after 20261215_20 and before the test; T5 must FAIL.
grant select on public.admin_payment_links to authenticated;
grant execute on function public.admin_payment_link_apply(uuid, text, text, timestamptz, integer, text, text, uuid) to authenticated;
