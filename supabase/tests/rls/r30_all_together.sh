#!/usr/bin/env bash
# r30_all_together.sh — release 30: the 18 files 20270119_* applied TOGETHER, in the
# planned production order, on ONE throw-away Postgres; then the r30 tests that can share
# that database, then every r30 `-- >>> verify:` block of _verify.sql (every row must be t).
#
# Usage (Git Bash, repo root):  bash supabase/tests/rls/r30_all_together.sh
# Env: PG_IMAGE (default postgres:15-alpine).
# Exit: 0 all good; 1 a migration (or the harness) failed, the run stopped there;
#       3 everything applied but a test failed or a verify row is not t.
#
# THE BASE (why it is not stubs.sql + the tracks' preludes)
#   Tracks C and G proved their files on "the full migration chain": a Supabase-like boot
#   (roles, auth, storage) and then EVERY supabase/migrations/2*.sql in name order, a file
#   that fails being logged, not fatal. That chain is the union of every track's chain: each
#   migration named in A's founder_plans_r30.sh, B's library_seats_r30.sh, D's and E's run.sh
#   headers and G's test headers is one of its files. It cannot be loaded on stubs.sql: the
#   stub tables collide with the real ones (20260518 stops at once: policy "clients read
#   their own service requests" already exists). So this script loads:
#     1. the boot of track G's full chain (below, verbatim), with one change taken from
#        track C's boot: auth.uid() also honours `test.uid`, which the stubs-style tests set;
#     2. the "-- Roles." section of stubs.sql (app_user, a member of authenticated);
#     3. every 2*.sql before 20270119, in C-locale name order, each with ON_ERROR_STOP. The
#        files that fail on postgres:15-alpine are pinned below (pgvector is missing, and a
#        few early files predate the tables they touch); any OTHER failure stops the run;
#     4. prelude_prod_search_path.sql (production's search_path for every later session), so
#        the r30 files, the tests and the verify blocks all run under it. It comes AFTER the
#        base, as in founder_plans_r30.sh: loaded before it, it makes one more base file fail
#        (20261016_11, whose own check expects the policy text auth.uid() and production's
#        path prints uid(); the trap that later files guard against).
#   The tracks' preludes and cut pieces are not loaded: each stands in for a migration that
#   is now in the chain, or for a GoTrue column the boot already has, or is a test fixture,
#   and three of them drop real tables (prelude_entity_rls_chain, prelude_lawyer_profiles_live,
#   prelude_l15_phone_otp).
#
# THE ORDER (step 2) — the planned production order; stops at the first error:
#   _10 _20 _21 _22 _23 _24 _25 _30 _31 _40 _50 _51 _52 _53 _54 _55 _60, then the same list
#   a second time (re-runnable), then _11 once (optional, waits for the owner).
#   After the base and after every file, a fingerprint of the catalog is taken (policies,
#   RLS flags, table / column / function grants, triggers, function bodies and settings,
#   constraints, indexes, columns). The report lists every object two r30 files changed in
#   the first pass, every table whose policies / triggers / grants two r30 files changed,
#   and every change a file made when it ran the second time.
#
# THE TESTS (step 3) — each on a fresh copy of the combined database (template copy).
#   Not run here, because they bring a fixture or a script step the combined order cannot
#   hold; run each with its own track script:
#     founder_plans_r30.test.sql      bash supabase/tests/rls/founder_plans_r30.sh
#                                     (reads public.r30_before, taken before _10, and the
#                                     capacity its script sets between the runs of _10)
#     r30_library_seats.test.sql      bash supabase/tests/rls/library_seats_r30.sh
#                                     (its firm of 11 members is refused by the firm seat
#                                     limit of 20261126_50, which its own chain never loads)
#     targeted_offers.test.sql        the run.sh chain in its header
#                                     (inserts profiles itself; on the full chain the
#                                     auth.users trigger already made them: profiles_pkey)
#     letterhead_pdf_margins.test.sql the run.sh chain in its header
#                                     (its fixture must exist before 20270119_40 and its
#                                     midway file between the two runs)
set -euo pipefail
export MSYS_NO_PATHCONV=1
T="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$T/../../.." && pwd)"; M="$ROOT/supabase/migrations"
NAME="r30all_$$"
trap 'docker rm -f "$NAME" >/dev/null 2>&1 || true' EXIT

ORDER=(10 20 21 22 23 24 25 30 31 40 50 51 52 53 54 55 60)
OPTIONAL=11
# base files that fail on postgres:15-alpine: the set of track G's full chain, whose boot
# this is and which also stops each file at its first error (track C, without the
# supabase_realtime publication and without ON_ERROR_STOP, logged 20260603_phase1_004 too)
EXPECTED_BASE_FAILS=(
  20260603_phase1_002_entities.sql 20260615_fix_rls_policies.sql 20260706_articles_seed.sql
  20260823_fts_number_search.sql 20261110_10_library_graph_rag.sql 20261113_10_library_graph_explorer.sql
  20261114_10_library_graph_rag_fixes.sql 20261115_10_library_graph_depth.sql 20261116_10_library_graph_links.sql
  20261117_10_library_graph_seeds.sql 20261118_10_library_owner_links.sql 20261119_10_library_graph_explorer_parity.sql
  20261120_10_library_graph_title_search_index.sql 20261121_10_library_graph_call_log.sql
  20261126_10_library_reader_links.sql 20261128_60_library_reader_link_types.sql 20261130_40_library_owner_edges.sql
  20261202_30_library_links.sql 20261204_40_library_link_coverage.sql 20261220_70_l21_owner_refers_to_article.sql
  20261220_71_l21_basis_alerts.sql 20261226_40_graph_sync_statement_timeouts.sql
  20261226_50_basis_alerts_resolve_where_true.sql 20270114_10_graph_dirty_candidates.sql
)
# tests that share the combined database: "fixture test" or "test"
TESTS=(
  "r30c_people.fixture.sql r30c_consultations_private.test.sql"
  "r30c_people.fixture.sql r30c_firm_activity_by_role.test.sql"
  "r30c_people.fixture.sql r30c_trainee_restricted_documents.test.sql"
  "r30c_people.fixture.sql r30c_firm_deadlines_and_court_roles.test.sql"
  "r30c_people.fixture.sql r30c_licence_change_review.test.sql"
  "r30c_people.fixture.sql r30c_expense_recharge_kind.test.sql"
  "r30_member_consent.test.sql"
  "r30_authenticator_reset.test.sql"
  "r30_admin_direct_writes.test.sql"
  "r30_staff_permissions_role.test.sql"
  "r30_entity_full_answers.test.sql"
  "activity_signals.test.sql"
)

# ── the files exist, and the r30 set is exactly the planned one
fname() { local hits; hits=( "$M"/20270119_"$1"_*.sql ); [ "${#hits[@]}" = 1 ] && [ -f "${hits[0]}" ] || { echo "no single file 20270119_$1_*.sql" >&2; exit 2; }; basename "${hits[0]}"; }
declare -A FILE
for n in "${ORDER[@]}" "$OPTIONAL"; do FILE[$n]="$(fname "$n")"; done
[ "$(ls "$M" | grep -c '^20270119_.*\.sql$')" = $(( ${#ORDER[@]} + 1 )) ] || { echo "20270119_*.sql is not the planned set of 18 files" >&2; ls "$M" | grep '^20270119_' >&2; exit 2; }
for t in "${TESTS[@]}"; do for f in $t; do [ -f "$T/$f" ] || { echo "missing test file $f" >&2; exit 2; }; done; done

w() { if command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else echo "$1"; fi; }
x() { docker exec "$NAME" sh -c "$1"; }
put() { docker exec -i "$NAME" sh -c "cat > $1"; }   # put <path in container>  < content

echo "== container $NAME (${PG_IMAGE:-postgres:15-alpine})"
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=pw "${PG_IMAGE:-postgres:15-alpine}" >/dev/null
for _ in $(seq 1 60); do docker exec "$NAME" psql -h 127.0.0.1 -U postgres -qtAc 'select 1' >/dev/null 2>&1 && break; sleep 1; done
docker exec "$NAME" psql -h 127.0.0.1 -U postgres -qtAc 'select 1' >/dev/null || { echo "the container did not start" >&2; exit 1; }

# the repo's migrations and rls folder, line ends stripped inside the container
x 'mkdir -p /w/fp /w/v'
docker cp "$(w "$M")" "$NAME:/w/m" >/dev/null
docker cp "$(w "$T")" "$NAME:/w/t" >/dev/null
x 'for f in /w/m/*.sql /w/m/_verify_parts/*.sql /w/t/*.sql; do tr -d "\r" < "$f" > "$f.lf" && mv "$f.lf" "$f"; done'

# ── step 1: boot (track G's, verbatim but for auth.uid), stubs.sql's roles, production's search_path
put /w/boot.sql <<'SQL'
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname='authenticator') then create role authenticator login noinherit; end if;
  if not exists (select 1 from pg_roles where rolname='supabase_auth_admin') then create role supabase_auth_admin; end if;
  if not exists (select 1 from pg_roles where rolname='supabase_storage_admin') then create role supabase_storage_admin; end if;
  if not exists (select 1 from pg_roles where rolname='dashboard_user') then create role dashboard_user; end if;
  if not exists (select 1 from pg_roles where rolname='supabase_admin') then create role supabase_admin superuser; end if;
end $$;
grant anon, authenticated, service_role to authenticator;
create schema if not exists extensions; create schema if not exists auth; create schema if not exists storage;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;
grant usage on schema extensions, auth, storage, public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
alter database postgres set search_path = public, extensions;
create type auth.factor_type as enum ('totp','webauthn','phone');
create type auth.factor_status as enum ('unverified','verified');
create type auth.aal_level as enum ('aal1','aal2','aal3');
create table auth.users (
  instance_id uuid, id uuid primary key, aud varchar(255), role varchar(255), email varchar(255), encrypted_password varchar(255),
  email_confirmed_at timestamptz, invited_at timestamptz, confirmation_token varchar(255) default '', confirmation_sent_at timestamptz,
  recovery_token varchar(255) default '', recovery_sent_at timestamptz, email_change_token_new varchar(255) default '', email_change varchar(255) default '',
  email_change_sent_at timestamptz, last_sign_in_at timestamptz, raw_app_meta_data jsonb, raw_user_meta_data jsonb, is_super_admin boolean,
  created_at timestamptz default now(), updated_at timestamptz default now(), phone text unique, phone_confirmed_at timestamptz, phone_change text default '',
  phone_change_token varchar(255) default '', phone_change_sent_at timestamptz, confirmed_at timestamptz, email_change_token_current varchar(255) default '',
  email_change_confirm_status smallint default 0, banned_until timestamptz, reauthentication_token varchar(255) default '', reauthentication_sent_at timestamptz,
  is_sso_user boolean not null default false, deleted_at timestamptz, is_anonymous boolean not null default false);
create table auth.identities (provider_id text, user_id uuid references auth.users(id) on delete cascade, identity_data jsonb, provider text, last_sign_in_at timestamptz, created_at timestamptz, updated_at timestamptz, email text, id uuid primary key default gen_random_uuid());
create table auth.sessions (id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz default now(), updated_at timestamptz, factor_id uuid, aal auth.aal_level, not_after timestamptz, refreshed_at timestamp, user_agent text, ip inet, tag text);
create table auth.refresh_tokens (id bigserial primary key, instance_id uuid, token varchar(255), user_id varchar(255), revoked boolean, created_at timestamptz default now(), updated_at timestamptz, parent varchar(255), session_id uuid references auth.sessions(id) on delete cascade);
create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, friendly_name text, factor_type auth.factor_type not null default 'totp', status auth.factor_status not null default 'unverified', created_at timestamptz default now(), updated_at timestamptz default now(), secret text, phone text, last_challenged_at timestamptz);
create table auth.mfa_challenges (id uuid primary key default gen_random_uuid(), factor_id uuid not null references auth.mfa_factors(id) on delete cascade, created_at timestamptz default now(), verified_at timestamptz, ip_address inet);
create table auth.mfa_amr_claims (session_id uuid not null references auth.sessions(id) on delete cascade, created_at timestamptz default now(), updated_at timestamptz default now(), authentication_method text not null, id uuid primary key default gen_random_uuid());
create table auth.one_time_tokens (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete cascade, token_type text, token_hash text, relates_to text, created_at timestamp default now(), updated_at timestamp default now());
-- the one change: test.uid first (track C's boot and stubs.sql), then the JWT as in track G's boot
create or replace function auth.uid() returns uuid language sql stable as $$ select coalesce(nullif(current_setting('test.uid', true), ''), nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
create or replace function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'))::text $$;
create or replace function auth.email() returns text language sql stable as $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email')::text $$;
create or replace function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim', true), ''), nullif(current_setting('request.jwt.claims', true), ''))::jsonb $$;
grant execute on all functions in schema auth to public;
create table storage.buckets (id text primary key, name text not null unique, owner uuid, created_at timestamptz default now(), updated_at timestamptz default now(), public boolean default false, avif_autodetection boolean default false, file_size_limit bigint, allowed_mime_types text[], owner_id text);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, owner uuid, created_at timestamptz default now(), updated_at timestamptz default now(), last_accessed_at timestamptz default now(), metadata jsonb, path_tokens text[] generated always as (string_to_array(name, '/')) stored, version text, owner_id text, user_metadata jsonb, unique(bucket_id,name));
alter table storage.objects enable row level security; alter table storage.buckets enable row level security;
grant all on storage.objects, storage.buckets to anon, authenticated, service_role;
create or replace function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1] $$;
create or replace function storage.filename(name text) returns text language sql immutable as $$ select (string_to_array(name,'/'))[array_length(string_to_array(name,'/'),1)] $$;
create or replace function storage.extension(name text) returns text language sql immutable as $$ select reverse(split_part(reverse(name),'.',1)) $$;
create publication supabase_realtime;
SQL
x "sed -n '/^-- Roles\./,\$p' /w/t/stubs.sql > /w/stubs_roles.sql; grep -q 'create role app_user' /w/stubs_roles.sql"
for f in /w/boot.sql /w/stubs_roles.sql; do
  x "psql -U postgres -d postgres -q -v ON_ERROR_STOP=1 -f $f > /w/out.txt 2>&1" || { echo "BOOT FAILED: $f"; x 'cat /w/out.txt'; exit 1; }
done
echo "== step 1: boot (track G) and the roles section of stubs.sql: OK"

# the base chain, inside the container (one psql per file, ON_ERROR_STOP per file)
put /w/base.sh <<'SH'
cd /w/m
: > /w/base_chain.txt; : > /w/base_fail.txt
for f in $(ls 2*.sql | LC_ALL=C sort); do
  case "$f" in 20270119_*) continue;; esac
  echo "$f" >> /w/base_chain.txt
  if ! psql -U postgres -d postgres -q -v ON_ERROR_STOP=1 -f "$f" > /w/out.txt 2>&1; then
    printf '%s\t%s\n' "$f" "$(grep -m1 -E 'ERROR|FATAL' /w/out.txt | sed 's/^psql:[^ ]* //' | cut -c1-200)" >> /w/base_fail.txt
  fi
done
SH
x 'sh /w/base.sh'
nbase="$(x 'wc -l < /w/base_chain.txt' | tr -d ' ')"
echo "   base chain: $nbase files, $(x 'head -1 /w/base_chain.txt') … $(x 'tail -1 /w/base_chain.txt')"
unexpected=0
while IFS=$'\t' read -r f err; do
  [ -n "$f" ] || continue
  if printf '%s\n' "${EXPECTED_BASE_FAILS[@]}" | grep -qxF "$f"; then echo "   expected base failure: $f — $err"
  else echo "   UNEXPECTED base failure: $f — $err"; unexpected=1; fi
done < <(x 'cat /w/base_fail.txt')
failed_now="$(x 'cut -f1 /w/base_fail.txt')"
for f in "${EXPECTED_BASE_FAILS[@]}"; do printf '%s\n' "$failed_now" | grep -qxF "$f" || echo "   (did not fail this time: $f)"; done
[ "$unexpected" = 0 ] || { echo "BASE FAILED: a file outside the pinned list failed"; exit 1; }
echo "== step 1: base chain loaded ($nbase files, $(x 'wc -l < /w/base_fail.txt' | tr -d ' ') pinned failures)"
x "psql -U postgres -d postgres -q -v ON_ERROR_STOP=1 -f /w/t/prelude_prod_search_path.sql > /w/out.txt 2>&1" || { echo "PRELUDE FAILED"; x 'cat /w/out.txt'; exit 1; }
echo "== step 1: prelude_prod_search_path.sql: OK (search_path of every later session: $(x "psql -U postgres -d postgres -qtAc 'show search_path'"))"

# ── catalog fingerprints
put /w/fp.sql <<'SQL'
with s as (
  select oid, nspname from pg_catalog.pg_namespace
   where nspname not in ('pg_catalog', 'information_schema', 'pg_toast') and nspname !~ '^pg_(temp|toast_temp)_'
)
select k, obj, nm, regexp_replace(v, '\s+', ' ', 'g') from (
  select 'policy' k, p.schemaname || '.' || p.tablename obj, p.policyname::text nm,
         p.permissive || ' ' || p.cmd || ' to ' || (select string_agg(r::text, ',' order by r::text) from unnest(p.roles) r)
         || ' using ' || coalesce(p.qual, '-') || ' check ' || coalesce(p.with_check, '-') v
    from pg_catalog.pg_policies p
  union all
  select 'rls', n.nspname || '.' || c.relname, '-', c.relrowsecurity::text || ' force ' || c.relforcerowsecurity::text
    from pg_catalog.pg_class c join s n on n.oid = c.relnamespace where c.relkind in ('r', 'p')
  union all
  select 'grant', n.nspname || '.' || c.relname, c.relkind::text,
         coalesce((select string_agg(a::text, ',' order by a::text) from unnest(c.relacl) a), '-')
    from pg_catalog.pg_class c join s n on n.oid = c.relnamespace where c.relkind in ('r', 'p', 'v', 'm', 'S', 'f')
  union all
  select 'colgrant', n.nspname || '.' || c.relname, a.attname::text,
         (select string_agg(g::text, ',' order by g::text) from unnest(a.attacl) g)
    from pg_catalog.pg_attribute a join pg_catalog.pg_class c on c.oid = a.attrelid join s n on n.oid = c.relnamespace
   where a.attacl is not null and a.attnum > 0 and not a.attisdropped
  union all
  select 'trigger', n.nspname || '.' || c.relname, t.tgname::text, t.tgenabled::text || ' ' || pg_catalog.pg_get_triggerdef(t.oid)
    from pg_catalog.pg_trigger t join pg_catalog.pg_class c on c.oid = t.tgrelid join s n on n.oid = c.relnamespace
   where not t.tgisinternal
  union all
  select 'function', n.nspname || '.' || p.proname || '(' || pg_catalog.pg_get_function_identity_arguments(p.oid) || ')', '-',
         'body ' || md5(p.prosrc) || ' secdef ' || p.prosecdef::text || ' vol ' || p.provolatile::text
         || ' cfg ' || coalesce(array_to_string(p.proconfig, ','), '-')
         || ' acl ' || coalesce((select string_agg(a::text, ',' order by a::text) from unnest(p.proacl) a), '-')
    from pg_catalog.pg_proc p join s n on n.oid = p.pronamespace
  union all
  select 'constraint', n.nspname || '.' || c.relname, co.conname::text, pg_catalog.pg_get_constraintdef(co.oid)
    from pg_catalog.pg_constraint co join pg_catalog.pg_class c on c.oid = co.conrelid join s n on n.oid = c.relnamespace
  union all
  select 'index', i.schemaname || '.' || i.tablename, i.indexname::text, i.indexdef
    from pg_catalog.pg_indexes i where i.schemaname in (select nspname from s)
  union all
  select 'column', n.nspname || '.' || c.relname, a.attname::text,
         pg_catalog.format_type(a.atttypid, a.atttypmod) || ' notnull ' || a.attnotnull::text
         || ' default ' || coalesce(pg_catalog.pg_get_expr(d.adbin, d.adrelid), '-')
    from pg_catalog.pg_attribute a join pg_catalog.pg_class c on c.oid = a.attrelid join s n on n.oid = c.relnamespace
    left join pg_catalog.pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
   where c.relkind in ('r', 'p') and a.attnum > 0 and not a.attisdropped
) x order by 1, 2, 3, 4;
SQL
put /w/snap.sh <<'SH'
psql -U postgres -d postgres -qAt -F "$(printf '\t')" -v ON_ERROR_STOP=1 -f /w/fp.sql > "/w/fp/$1.tsv"
SH
x 'sh /w/snap.sh 00_base'

# ── step 2: the r30 files in the planned order, twice, then _11
step=0
apply() { # label file
  local lab="$1" f="$2" rc=0
  x "psql -U postgres -d postgres -q -v ON_ERROR_STOP=1 -f /w/m/$f > /w/out.txt 2>&1" || rc=$?
  if [ "$rc" != 0 ]; then
    echo "   FAIL $lab $f (psql exit $rc) — the run stops here:"
    x "grep -E 'ERROR|DETAIL|HINT|CONTEXT|WHERE' /w/out.txt | head -20"
    exit 1
  fi
  step=$((step + 1))
  x "sh /w/snap.sh $(printf '%02d' "$step")_$lab"
  echo "   OK   $lab $f$(x "grep -h -o -E 'NOTICE:  .*(OK|verify)[^\"]*' /w/out.txt | head -1 | cut -c10-150 | sed 's/^/  · /'")"
}
echo "== step 2: pass 1 (${ORDER[*]})"
for n in "${ORDER[@]}"; do apply "p1_$n" "${FILE[$n]}"; done
echo "== step 2: pass 2 (the same list again)"
for n in "${ORDER[@]}"; do apply "p2_$n" "${FILE[$n]}"; done
echo "== step 2: optional $OPTIONAL"
apply "x_$OPTIONAL" "${FILE[$OPTIONAL]}"
echo "== step 2: PASS (17 files twice, then 20270119_$OPTIONAL)"

# ── what each file changed, and what two files changed
put /w/analyse.sh <<'SH'
cd /w/fp
prev=""; : > /w/changes.tsv
for f in $(ls *.tsv | LC_ALL=C sort); do
  if [ -n "$prev" ]; then
    lab="${f#*_}"; lab="${lab%.tsv}"
    awk -F'\t' -v OFS='\t' -v lab="$lab" '
      NR == FNR { a[$0] = 1; next }
      { b[$0] = 1; if (!($0 in a)) print lab, "+", $1, $2, $3, $4 }
      END { for (k in a) if (!(k in b)) { split(k, y, "\t"); print lab, "-", y[1], y[2], y[3], y[4] } }' "$prev" "$f" >> /w/changes.tsv
  fi
  prev="$f"
done
echo "-- objects each r30 file changed in pass 1 (kind: count)"
awk -F'\t' '$1 ~ /^p1_/ { k = $1 SUBSEP $3 SUBSEP $4 SUBSEP $5; if (!(k in s)) { s[k] = 1; c[$1 "\t" $3]++ } }
            END { for (k in c) print k "\t" c[k] }' /w/changes.tsv | LC_ALL=C sort | awk -F'\t' '
  { if ($1 != last) { if (last != "") print line; line = "   " substr($1, 4) ":"; last = $1 } line = line " " $2 "=" $3 }
  END { if (last != "") print line }'
echo "-- OBJECTS changed by more than one r30 file in pass 1 (kind, object, name: files in order)"
awk -F'\t' '$1 ~ /^p1_/ { k = $3 "\t" $4 "\t" $5; if (!((k SUBSEP $1) in s)) { s[k SUBSEP $1] = 1; n[k]++; fl[k] = fl[k] " " substr($1, 4) } }
            END { for (k in n) if (n[k] > 1) print "   " k "\t:" fl[k] }' /w/changes.tsv | LC_ALL=C sort
echo "-- TABLES whose policies / RLS / grants / column grants / triggers more than one r30 file changed in pass 1"
awk -F'\t' '$1 ~ /^p1_/ && $3 ~ /^(policy|rls|grant|colgrant|trigger)$/ {
              t = $4; f = substr($1, 4)
              if (!((t SUBSEP f) in s)) { s[t SUBSEP f] = 1; n[t]++; order[t] = order[t] " " f }
              if (!((t SUBSEP f SUBSEP $3 SUBSEP $5) in s2)) { s2[t SUBSEP f SUBSEP $3 SUBSEP $5] = 1; d[t SUBSEP f] = d[t SUBSEP f] "; " $3 ":" $5 } }
            END { for (t in n) if (n[t] > 1) { m = split(order[t], fs, " "); for (i = 1; i <= m; i++) print "   " t "\t" fs[i] "\t" d[t SUBSEP fs[i]] } }' /w/changes.tsv | LC_ALL=C sort
echo "-- changes made by a file's SECOND run, or by the optional file (an empty list = re-runnable, undoes nothing)"
awk -F'\t' -v OFS='\t' '$1 !~ /^p1_/ { print "   " $1, $2, $3, $4, $5, substr($6, 1, 160) }' /w/changes.tsv | LC_ALL=C sort
SH
echo "== catalog changes (fingerprints after the base and after every file)"
x 'sh /w/analyse.sh'

# ── step 3: the tests that share the combined database, each on a fresh copy of it
put /w/test.sh <<'SH'
db="$1"; shift
psql -U postgres -d template1 -qc "drop database if exists $db" -c "create database $db template postgres" > /dev/null 2>&1 || { echo "   could not copy the database"; exit 9; }
rc=0
for f in "$@"; do
  psql -U postgres -d "$db" -q -v ON_ERROR_STOP=1 -f "/w/t/$f" > /w/test_out.txt 2>&1 || { rc=$?; echo "   FAIL in $f:"; grep -E 'ERROR|FAIL' /w/test_out.txt | head -6 | sed 's/^/     /'; break; }
done
[ "$rc" = 0 ] && echo "   PASS — $(grep -c -E 'NOTICE: .*(PASS|ok )' /w/test_out.txt) PASS/ok notices; last: $(grep -E 'NOTICE: ' /w/test_out.txt | tail -1 | sed 's/^.*NOTICE: *//' | cut -c1-140)"
psql -U postgres -d template1 -qc "drop database if exists $db" > /dev/null 2>&1
exit "$rc"
SH
echo "== step 3: tests on the combined database"
failed_tests=()
for t in "${TESTS[@]}"; do
  echo "-- $t"
  x "sh /w/test.sh r30t $t" || failed_tests+=("$t")
done
echo "-- not run here (they need a fixture or a script step of their own): founder_plans_r30.test.sql,"
echo "   r30_library_seats.test.sql, targeted_offers.test.sql, letterhead_pdf_margins.test.sql — see the header."

# ── step 4: every r30 verify block of _verify.sql
put /w/verify.sh <<'SH'
sed -n '/^-- ===== Release 30/,$p' /w/m/_verify.sql > /w/v30.sql
awk '/^-- >>> verify:/ { name = $3; sub(/^verify:/, "", name); i++; f = sprintf("/w/v/%02d_%s.sql", i, name) }
     f != "" { print > f }
     /^-- <<< verify:/ { close(f); f = "" }' /w/v30.sql
for f in $(ls /w/v/*.sql | LC_ALL=C sort); do
  b="$(basename "$f" .sql)"; b="${b#*_}"
  psql -U postgres -d postgres -qAt -F ' | ' -v ON_ERROR_STOP=1 -f "$f" > /w/v_out.txt 2>&1 || { echo "ERROR | $b | $(grep -m1 ERROR /w/v_out.txt)"; continue; }
  sed "s/^/$b | /" /w/v_out.txt
done
SH
echo "== step 4: release 30 verify blocks (block | check | ok)"
vout="$(x 'sh /w/verify.sh')"
printf '%s\n' "$vout" | sed 's/^/   /'
nblocks="$(x 'ls /w/v | wc -l' | tr -d ' ')"
nrows="$(printf '%s\n' "$vout" | grep -c . || true)"
bad="$(printf '%s\n' "$vout" | grep -v -E ' \| t$' || true)"
echo "   blocks: $nblocks (expected $(( ${#ORDER[@]} + 1 ))), rows: $nrows, rows not t: $(printf '%s' "$bad" | grep -c . || true)"
[ -z "$bad" ] || { echo "   NOT t:"; printf '%s\n' "$bad" | sed 's/^/     /'; }

status=0
[ "$nblocks" = $(( ${#ORDER[@]} + 1 )) ] || { echo "VERIFY: not every block ran"; status=3; }
[ -z "$bad" ] || status=3
[ "${#failed_tests[@]}" = 0 ] || { echo "TESTS FAILED: ${failed_tests[*]}"; status=3; }
[ "$status" = 0 ] && echo "r30_all_together PASS" || echo "r30_all_together FAIL"
exit "$status"
