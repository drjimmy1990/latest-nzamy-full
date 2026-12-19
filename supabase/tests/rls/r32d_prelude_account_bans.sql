-- r32d_prelude_account_bans.sql — public.account_bans as 20270117_50 creates it (the
-- columns 20270121_41 reads) and the grant 20270116_10 expects on it.
create table if not exists public.account_bans (
  id          uuid primary key default gen_random_uuid(),
  account_id  uuid not null,
  phone_key   text,
  reason      text not null,
  banned_by   uuid not null,
  banned_at   timestamptz not null default now(),
  lifted_at   timestamptz
);
alter table public.account_bans enable row level security;
