-- thinking_spaces_no_guard.fixture.sql — NEGATIVE CONTROL for
-- thinking_spaces.test.sql: the share guard is gone, so deleting a firm whose
-- member still shares a space with it is REFUSED (the foreign key sets firm_id
-- null, thinking_spaces_shared_has_firm refuses the row) — and with it the
-- deletion of the firm owner's account → the test must FAIL at S10 with
-- «violates check constraint "thinking_spaces_shared_has_firm"».
-- (S9's lock-out no longer shows here: since CP2, leaving the firm unshares
--  the space at once — trg_thinking_spaces_unshare_on_leave.)
drop trigger if exists trg_thinking_spaces_share_guard on public.thinking_spaces;
