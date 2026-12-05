-- Prelude for journal_gate_l26.test.sql (20261226_20). Loads AFTER
-- 20261203_70 + 20261220_60 and BEFORE the migration, so the migration's
-- one-time backfill meets rows to work on. Synthetic fixtures only.
--
--   * admin_audit_events' live before_state / after_state (stubs.sql has a
--     reduced shape; prelude_admin_audit_events_live.sql documents the dump).
--   * two admin accounts a1 / a2 (auth.users + profiles).
--   * entries (all titles synthetic):
--       e1 agent draft, Dec — returned twice («إعادة إلى مسودة», a1 then a2):
--          the backfill keeps the LATEST (a2, 2026-12-04)
--       e2 agent draft, Dec — an edit of an approved item (approved → draft),
--          its actor gone (actor_id null): returned_at set, returned_by null
--       e3 agent draft, Dec — an edit of a draft (draft → draft): not returned
--       e4 approved, Dec — returned then approved again by an admin: still
--          «ever returned»
--       e5 agent draft, Dec, never gated → pending
--       e6 agent draft, Nov → untouched (November is the operator's)
--       e7 typed-in draft, Dec (no source_key) → untouched
--       e8 approved agent item, Dec → untouched
--   * audit noise that must not break or widen the backfill: a journal_month
--     row (target_id '2026-12'), a journal_entry row whose target_id is not a
--     uuid, and an unapprove row of ANOTHER target type.

alter table public.admin_audit_events
  add column if not exists before_state jsonb,
  add column if not exists after_state jsonb;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2')
on conflict do nothing;
insert into public.profiles (id, user_type, display_name) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin', 'مشرف تجريبي ١'),
  ('00000000-0000-0000-0000-0000000000a2', 'admin', 'مشرف تجريبي ٢')
on conflict do nothing;

insert into public.journal_entries (id, title, published_on, status, approved_at, approved_by, source_key) values
  ('00000000-0000-0000-0000-0000000000e1', 'خبر تجريبي أعيد إلى مسودة', '2026-12-03', 'draft', null, null, 'agent-2026-12-001'),
  ('00000000-0000-0000-0000-0000000000e2', 'خبر تجريبي عُدّل بعد اعتماده', '2026-12-04', 'draft', null, null, 'agent-2026-12-002'),
  ('00000000-0000-0000-0000-0000000000e3', 'خبر تجريبي عُدّل مسودةً', '2026-12-05', 'draft', null, null, 'agent-2026-12-003'),
  ('00000000-0000-0000-0000-0000000000e4', 'خبر تجريبي أعيد ثم اعتُمد', '2026-12-06', 'approved', '2026-12-07 10:00+00', '00000000-0000-0000-0000-0000000000a1', 'agent-2026-12-004'),
  ('00000000-0000-0000-0000-0000000000e5', 'خبر تجريبي لم يُفحص', '2026-12-07', 'draft', null, null, 'agent-2026-12-005'),
  ('00000000-0000-0000-0000-0000000000e6', 'خبر تجريبي من نوفمبر', '2026-11-20', 'draft', null, null, 'agent-2026-11-006'),
  ('00000000-0000-0000-0000-0000000000e7', 'خبر تجريبي أُدخل يدوياً', '2026-12-08', 'draft', null, null, null),
  ('00000000-0000-0000-0000-0000000000e8', 'خبر تجريبي معتمد', '2026-12-09', 'approved', '2026-12-09 10:00+00', '00000000-0000-0000-0000-0000000000a1', 'agent-2026-12-008');

insert into public.admin_audit_events (actor_id, action, target_type, target_id, before_state, after_state, created_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'journal_entry_unapprove', 'journal_entry', '00000000-0000-0000-0000-0000000000e1',
     '{"status":"approved"}', '{"status":"draft"}', '2026-12-03 09:00+00'),
  ('00000000-0000-0000-0000-0000000000a2', 'journal_entry_unapprove', 'journal_entry', '00000000-0000-0000-0000-0000000000e1',
     '{"status":"approved"}', '{"status":"draft"}', '2026-12-04 09:00+00'),
  ('00000000-0000-0000-0000-0000000000a1', 'journal_entry_update', 'journal_entry', '00000000-0000-0000-0000-0000000000e1',
     '{"status":"draft"}', '{"status":"draft"}', '2026-12-05 09:00+00'),
  (null, 'journal_entry_update', 'journal_entry', '00000000-0000-0000-0000-0000000000e2',
     '{"status":"approved"}', '{"status":"draft"}', '2026-12-05 10:00+00'),
  ('00000000-0000-0000-0000-0000000000a1', 'journal_entry_update', 'journal_entry', '00000000-0000-0000-0000-0000000000e3',
     '{"status":"draft"}', '{"status":"draft"}', '2026-12-05 11:00+00'),
  ('00000000-0000-0000-0000-0000000000a1', 'journal_entry_unapprove', 'journal_entry', '00000000-0000-0000-0000-0000000000e4',
     '{"status":"approved"}', '{"status":"draft"}', '2026-12-06 12:00+00'),
  ('00000000-0000-0000-0000-0000000000a1', 'journal_entry_approve', 'journal_entry', '00000000-0000-0000-0000-0000000000e4',
     '{"status":"draft"}', '{"status":"approved"}', '2026-12-07 10:00+00'),
  (null, 'journal_agent_upload', 'journal_month', '2026-12', null, null, '2026-12-05 12:00+00'),
  ('00000000-0000-0000-0000-0000000000a1', 'journal_entry_unapprove', 'journal_entry', 'not-a-uuid', null, null, '2026-12-05 13:00+00'),
  ('00000000-0000-0000-0000-0000000000a1', 'journal_entry_unapprove', 'journal_issue', '00000000-0000-0000-0000-0000000000e3',
     '{"status":"approved"}', '{"status":"draft"}', '2026-12-05 14:00+00');
