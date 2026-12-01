-- prelude_l21_counter.sql — the live columns 20261220_40 / 20261220_41 read
-- that stubs.sql leaves out: GoTrue's auth.users.banned_until / deleted_at /
-- created_at, and public.profiles.created_at (both on production).
-- Used by l21_library_counter.test.sql.
alter table auth.users
  add column if not exists created_at   timestamptz not null default now(),
  add column if not exists banned_until timestamptz,
  add column if not exists deleted_at   timestamptz;
alter table public.profiles
  add column if not exists created_at timestamptz not null default now();
-- public.platform_staff as 20261019_30 creates it (on production since
-- 2026-10-19); that migration's own chain is long and the counter only reads
-- user_id.
create table if not exists public.platform_staff (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  staff_role text not null
             constraint platform_staff_role_check
             check (staff_role in ('super_admin', 'operations', 'auditor')),
  granted_by uuid,
  granted_at timestamptz not null default now()
);
alter table public.platform_staff enable row level security;
