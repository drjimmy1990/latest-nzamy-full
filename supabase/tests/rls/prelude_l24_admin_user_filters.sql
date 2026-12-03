-- prelude_l24_admin_user_filters.sql — the parts of the live schema that
-- 20261224_50 reads but stubs.sql does not carry: profiles.verified_at
-- (20260603_phase1_001), auth.users.banned_until (GoTrue) and
-- public.subscriptions with the columns the functions read
-- (20260603_phase1_003: tier / status CHECKs, created_at NOT NULL).
alter table public.profiles add column if not exists verified_at timestamptz;
alter table auth.users add column if not exists banned_until timestamptz;

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  tier text not null check (tier in ('free', 'ai', 'pro', 'corp', 'max')),
  status text not null default 'active' check (status in ('active', 'past_due', 'cancelled', 'expired', 'trialing')),
  created_at timestamptz not null default now()
);
grant all on public.subscriptions to app_user, anon, authenticated, service_role;
