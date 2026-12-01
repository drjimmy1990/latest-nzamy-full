-- prelude_l22_storage_buckets.sql — Supabase Storage's buckets table as the
-- l22 migration (20261222_10) writes it: plain Postgres in Docker has no
-- storage schema. Live column names (storage-api migrations).
create schema if not exists storage;
create table if not exists storage.buckets (
  id                 text primary key,
  name               text not null,
  owner              uuid,
  public             boolean default false,
  file_size_limit    bigint,
  allowed_mime_types text[],
  created_at         timestamptz default now(),
  updated_at         timestamptz default now()
);
