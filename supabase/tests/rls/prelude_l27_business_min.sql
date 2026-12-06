-- Chain step (NOT a migration) for l27_business_case_map.test.sql.
--
-- The case chain (case_graph_insert_scope.test.sql) has no company tables, so
-- 20261129_10 skips its company section and public.business_case_reader is
-- never created. This adds the two company tables with the production columns
-- that the chain reads (20260603_phase1_002_entities.sql: business_profiles,
-- business_members) and service_requests.business_id, so 20260903_phase2,
-- 20260914 and 20261129_10 install the real company helpers and policies.
-- Runs right after prelude_case_tables_real.sql.

create table if not exists public.business_profiles (
  id                  uuid primary key default gen_random_uuid(),
  owner_user_id       uuid not null references public.profiles(id) on delete cascade,
  company_name_ar     text not null,
  plan_id             text,
  verification_status text not null default 'pending',
  metadata            jsonb not null default '{}'::jsonb,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create table if not exists public.business_members (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.business_profiles(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  role        text not null
    check (role in ('owner', 'legal_manager', 'legal_staff', 'compliance_officer',
                    'seconded', 'department_head', 'hr_manager', 'finance_manager', 'employee')),
  status      text not null default 'active'
    check (status in ('invited', 'active', 'suspended', 'removed')),
  invited_at  timestamptz not null default now(),
  accepted_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (business_id, user_id)
);

alter table public.business_profiles enable row level security;
alter table public.business_members  enable row level security;

alter table public.service_requests
  add column if not exists business_id uuid references public.business_profiles(id) on delete set null;
