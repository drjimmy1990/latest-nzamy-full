-- brief_check_live.fixture.sql — the state 20270108_10 meets on production (owner
-- package v3, memo review): points_enforcement on (20261220_10); ai_tools as an
-- admin left it — brief-check off with a daily limit of 3 and one more key,
-- quick-answer live, the assistant for staff with a limit of 12. 20270108_10 must
-- change brief-check's mode and nothing else.
insert into public.platform_settings (key, value, description) values
  ('points_enforcement', 'true'::jsonb, 'fixture'),
  ('ai_tools', '{"brief-check": {"mode": "off", "daily_limit": 3, "note": "kept"}, "quick-answer": {"mode": "live"}, "assistant": {"mode": "staff", "daily_limit": 12}}'::jsonb, 'fixture')
on conflict (key) do update set value = excluded.value;
