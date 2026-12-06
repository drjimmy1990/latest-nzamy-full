-- Chain step (NOT a migration) for l27_business_case_map.test.sql — runs
-- BEFORE 20261228_10, as the superuser (RLS off).
--
-- Before 20261203_95 a company's first save of the old map (CaseGraphView on
-- /dashboard/business/cases/[id]) inserted the case's ONE public.case_graphs
-- row, owned by the company account. Nobody else can read that row, and the
-- lawyer who works on the case can never create his own map (the key is
-- taken). 20261228_10 moves such rows into the company's own table.
--
--   LC  corporate, requester of legacy-biz; his old map is in case_graphs
--   LL  lawyer; his own map of legacy-own stays where it is

insert into auth.users values
  ('00000000-0000-0000-0000-0000000027c0'),
  ('00000000-0000-0000-0000-0000000027c1');
insert into public.profiles (id, user_type, display_name, email) values
  ('00000000-0000-0000-0000-0000000027c0', 'corporate', 'LC', 'lc@l27.test'),
  ('00000000-0000-0000-0000-0000000027c1', 'lawyer',    'LL', 'll@l27.test');

insert into public.service_requests (id, requester_user_id, assigned_to, title) values
  ('legacy-biz', '00000000-0000-0000-0000-0000000027c0', '00000000-0000-0000-0000-0000000027c1', 'قضية شركة قديمة'),
  ('legacy-own', '00000000-0000-0000-0000-0000000027c1', '00000000-0000-0000-0000-0000000027c1', 'قضية المحامي');

insert into public.case_graphs (case_request_id, owner_user_id, firm_id, nodes, edges, viewport, updated_by) values
  ('legacy-biz', '00000000-0000-0000-0000-0000000027c0', null,
   '[{"id":"n1","title":"بطاقة الشركة"}]'::jsonb, '[]'::jsonb, '[]'::jsonb,
   '00000000-0000-0000-0000-0000000027c0'),
  ('legacy-own', '00000000-0000-0000-0000-0000000027c1', null,
   '[{"id":"n1","title":"بطاقة المحامي"}]'::jsonb, '[]'::jsonb, '{"zoom":1}'::jsonb,
   '00000000-0000-0000-0000-0000000027c1');
