-- 20270119_54_staff_permissions_role_check.sql  (release 30, G5 / L3; owner v9 OWN16-02)
--
-- What the team panel stores is the difference between the switches and the member's
-- ROLE. This adds a second form of public.staff_permissions_change() that takes the
-- role the two lists were computed for and answers 'stale' when the member's role is
-- no longer that one; it then does exactly what the first form does (20270118_10,
-- unchanged, and still there for a page opened before the deploy).
--
-- Run after 20270118_10, before or after the deploy. Idempotent.
--
-- ROLLBACK
--   drop function public.staff_permissions_change(uuid, uuid, text, text[], text[], timestamptz, text);

set lock_timeout = '5s';

begin;

create or replace function public.staff_permissions_change(
  p_actor   uuid,
  p_user    uuid,
  p_reason  text,
  p_extra   text[],
  p_revoked text[],
  p_version timestamptz,
  p_role    text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  -- the row stays locked until the first form has written, so the role cannot move in between
  select s.staff_role into v_role from public.platform_staff s where s.user_id = p_user for update;
  if found and v_role is distinct from p_role then return 'stale'; end if;
  return public.staff_permissions_change(p_actor, p_user, p_reason, p_extra, p_revoked, p_version);
end;
$$;

comment on function public.staff_permissions_change(uuid, uuid, text, text[], text[], timestamptz, text) is
  'Release 30 (L3): staff_permissions_change() for a role known to the caller; stale when the member''s role is another. Service role only.';

revoke all on function public.staff_permissions_change(uuid, uuid, text, text[], text[], timestamptz, text) from public, anon, authenticated;
grant execute on function public.staff_permissions_change(uuid, uuid, text, text[], text[], timestamptz, text) to service_role;

commit;

notify pgrst, 'reload schema';
