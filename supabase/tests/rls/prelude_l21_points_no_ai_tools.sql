-- prelude_l21_points_no_ai_tools.sql — the variant chain of l21_points.test.sql:
-- no ai_tools row at all (no admin ever saved one), so 20261220_12 inserts
-- {"quick-answer": {"mode": "live"}}.
delete from public.platform_settings where key = 'ai_tools';
