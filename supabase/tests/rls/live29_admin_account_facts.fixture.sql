-- Fixture for live29_admin_account_facts.test.sql (batch l20, LIVE-29-01/02):
-- the columns and tables 20261215_71 reads, in their production shapes.
alter table auth.users add column created_at timestamptz not null default now();
alter table auth.users add column last_sign_in_at timestamptz;
alter table public.profiles add column phone text;
alter table public.profiles add column phone_verified_at timestamptz;

create table public.platform_settings (key text primary key, value jsonb not null);
create table public.library_access_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_ref text not null,
  source text not null default 'admin',
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  revoked_at timestamptz null
);
create table public.points_lots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  points_left int not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create table public.membership_credits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  total int not null,
  remaining int not null,
  ends_at timestamptz not null
);
