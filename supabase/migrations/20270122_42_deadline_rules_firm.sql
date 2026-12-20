-- =============================================================================
-- Migration: 20270122_42_deadline_rules_firm.sql   (verify id: deadline_rules_firm)
-- =============================================================================
-- PURPOSE (owner v10, 19 Dec 2026, R30 Q17): a row is in the office's space only
-- when its writer is in that office. Tasks, hearings, dates, stages, maps and
-- boards already have the policy «firm_id is the writer's firm»; this file gives
-- the same one to public.deadline_rules, for adding and for editing:
-- public.can_write_firm_row(firm_id), or the platform's staff (is_admin()), who
-- confirm the rules. A rule with no firm, and who reads or deletes a rule, are
-- as before. No route of the app adds a rule.
--
-- RUN ORDER: any time after 20261122_31 (can_write_firm_row). Idempotent.
--
-- ROLLBACK:
--   drop policy if exists "firm_id is the writer's firm (insert)" on public.deadline_rules;
--   drop policy if exists "firm_id is the writer's firm (update)" on public.deadline_rules;
-- =============================================================================

set lock_timeout = '5s';

begin;

drop policy if exists "firm_id is the writer's firm (insert)" on public.deadline_rules;
create policy "firm_id is the writer's firm (insert)" on public.deadline_rules
  as restrictive for insert to authenticated
  with check (public.can_write_firm_row(firm_id) or public.is_admin());

drop policy if exists "firm_id is the writer's firm (update)" on public.deadline_rules;
create policy "firm_id is the writer's firm (update)" on public.deadline_rules
  as restrictive for update to authenticated
  using (true)
  with check (public.can_write_firm_row(firm_id) or public.is_admin());

commit;
