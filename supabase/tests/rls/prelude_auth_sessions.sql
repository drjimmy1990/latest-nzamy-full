-- prelude_auth_sessions.sql — GoTrue's session tables and app_metadata, where the
-- stubs do not already carry them (r30_authenticator_reset.test.sql).
create table if not exists auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade);
create table if not exists auth.refresh_tokens (id bigserial primary key, user_id varchar, token varchar);
alter table auth.users add column if not exists raw_app_meta_data jsonb;
