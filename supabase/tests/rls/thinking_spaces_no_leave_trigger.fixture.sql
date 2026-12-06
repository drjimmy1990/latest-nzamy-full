-- thinking_spaces_no_leave_trigger.fixture.sql — NEGATIVE CONTROL for
-- thinking_spaces.test.sql: without the firm_members trigger, a member who
-- leaves keeps his space shared until his next save, and rejoining shows it
-- to the firm again by itself. Expected: S13 FAILS
-- («a suspended member's space is still shared with the firm»).
drop trigger if exists trg_thinking_spaces_unshare_on_leave on public.firm_members;
