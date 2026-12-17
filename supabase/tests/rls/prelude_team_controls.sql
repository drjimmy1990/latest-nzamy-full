-- prelude_team_controls.sql — the tables and columns 20270115_40 and 20270116_10
-- compile against, where stubs.sql does not already carry them.
alter table auth.users add column if not exists email text;
alter table auth.users add column if not exists email_confirmed_at timestamptz;
alter table auth.users add column if not exists email_change text default '';
alter table auth.users add column if not exists confirmation_token text default '';
alter table auth.users add column if not exists deleted_at timestamptz;
alter table auth.users add column if not exists banned_until timestamptz;
alter table auth.users add column if not exists updated_at timestamptz;
create table if not exists auth.mfa_factors (user_id uuid, factor_type text, status text);
alter table public.platform_staff drop constraint if exists platform_staff_role_check;
alter table public.platform_staff drop constraint if exists platform_staff_staff_role_check;
alter table public.profiles add column if not exists verified_at timestamptz;
alter table public.admin_audit_events add column if not exists actor_type text;
alter table public.admin_audit_events add column if not exists before_state jsonb;
alter table public.admin_audit_events add column if not exists after_state jsonb;
alter table public.admin_audit_events add column if not exists metadata jsonb;
-- Production (20261019_30): the service role alone writes platform_staff.
revoke insert, update, delete, truncate on public.platform_staff from public, anon, authenticated;
