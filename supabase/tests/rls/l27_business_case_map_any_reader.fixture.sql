-- NEGATIVE-CONTROL fixture for l27_business_case_map.test.sql (NOT a
-- migration). Runs after the two 20261228_10 lines and drops the «company
-- side» half of the rule: anyone who can read the case row opens the company
-- map — which is what a wider policy on the lawyer's own tables would amount
-- to. The test must then FAIL at
--   «B7 FAIL: the assigned lawyer reads the company's own map».
create or replace function public.business_case_side_ok(p_request text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select p_request is not null and auth.uid() is not null;
$fn$;
