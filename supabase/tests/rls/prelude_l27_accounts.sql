-- Prelude for l27_accounts.test.sql (20261228_20). Loads AFTER 20261226_20
-- (and its own prelude, prelude_l26_journal_gate.sql: e1–e8, admins a1 / a2)
-- and BEFORE 20261228_20, so the one-time backfill meets typed-in drafts in
-- every state. Synthetic fixtures only (titles «خبر تجريبي …»).
--
--   s1 typed-in draft, Dec, never gated, never returned         → pending
--   s2 typed-in draft, Dec, returned (returned_at stamped)       → untouched
--   s3 typed-in draft, Nov                                       → untouched
--   s4 typed-in approved, Dec                                    → untouched
--   s5 typed-in draft, Dec, an audit row marked returned_to_draft
--      but no stamp (the l26 PATCH before 20261226_20 ran)       → untouched
--   s6 typed-in draft, Dec, an ordinary edit (draft → draft)     → pending
--   s7 typed-in draft, Dec, already held by the gate             → untouched (held)
--   s8 typed-in draft, Dec, «إعادة إلى مسودة» in the audit trail
--      only (journal_entry_unapprove, no stamp)                   → untouched
--   (e7 of the l26 prelude: typed-in draft, Dec, no audit         → pending)
--   e6 of the l26 prelude (the agent's November draft) and every
--   other agent row                                               → untouched
--
-- Also two requesters' service_requests rows, for the index check.

insert into public.journal_entries (id, title, published_on, status, approved_at, approved_by, source_key,
                                    auto_review_state, returned_at, returned_by) values
  ('00000000-0000-0000-0000-0000000000f1', 'خبر تجريبي كتبه الفريق', '2026-12-10', 'draft', null, null, null, null, null, null),
  ('00000000-0000-0000-0000-0000000000f2', 'خبر تجريبي أعاده مشرف', '2026-12-11', 'draft', null, null, null, null,
     '2026-12-12 09:00+00', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000f3', 'خبر تجريبي من نوفمبر كتبه الفريق', '2026-11-25', 'draft', null, null, null, null, null, null),
  ('00000000-0000-0000-0000-0000000000f4', 'خبر تجريبي معتمد كتبه الفريق', '2026-12-12', 'approved', '2026-12-12 10:00+00',
     '00000000-0000-0000-0000-0000000000a1', null, null, null, null),
  ('00000000-0000-0000-0000-0000000000f5', 'خبر تجريبي عُدّل بعد اعتماده', '2026-12-13', 'draft', null, null, null, null, null, null),
  ('00000000-0000-0000-0000-0000000000f6', 'خبر تجريبي عُدّل وهو مسودة', '2026-12-14', 'draft', null, null, null, null, null, null),
  ('00000000-0000-0000-0000-0000000000f7', 'خبر تجريبي محجوز', '2026-12-15', 'draft', null, null, null, 'held', null, null),
  ('00000000-0000-0000-0000-0000000000f8', 'خبر تجريبي أعيد بلا ختم', '2026-12-16', 'draft', null, null, null, null, null, null);

update public.journal_entries set auto_review_reason = 'l1:image_missing' where id = '00000000-0000-0000-0000-0000000000f7';

insert into public.admin_audit_events (actor_id, action, target_type, target_id, before_state, after_state, metadata, created_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'journal_entry_update', 'journal_entry', '00000000-0000-0000-0000-0000000000f5',
     '{"status":"draft"}', '{"status":"draft"}', '{"returned_to_draft":true}', '2026-12-13 09:00+00'),
  ('00000000-0000-0000-0000-0000000000a1', 'journal_entry_update', 'journal_entry', '00000000-0000-0000-0000-0000000000f6',
     '{"status":"draft"}', '{"status":"draft"}', '{}', '2026-12-14 09:00+00'),
  ('00000000-0000-0000-0000-0000000000a1', 'journal_entry_create', 'journal_entry', '00000000-0000-0000-0000-0000000000f6',
     null, '{"status":"draft"}', '{}', '2026-12-14 08:00+00'),
  ('00000000-0000-0000-0000-0000000000a1', 'journal_entry_unapprove', 'journal_entry', '00000000-0000-0000-0000-0000000000f8',
     '{"status":"approved"}', '{"status":"draft"}', '{}', '2026-12-16 09:00+00');

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000c1'), ('00000000-0000-0000-0000-0000000000c2')
on conflict do nothing;
insert into public.service_requests (id, requester_user_id, title, created_at) values
  ('REQ-L27-1', '00000000-0000-0000-0000-0000000000c1', 'طلب تجريبي ١', now() - interval '20 minutes'),
  ('REQ-L27-2', '00000000-0000-0000-0000-0000000000c1', 'طلب تجريبي ٢', now() - interval '5 minutes'),
  ('REQ-L27-3', '00000000-0000-0000-0000-0000000000c2', 'طلب تجريبي ٣', now() - interval '2 minutes');
