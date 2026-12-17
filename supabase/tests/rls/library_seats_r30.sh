#!/usr/bin/env bash
# library_seats_r30.sh — proves 20270119_60 (release 30, track B: named library
# seats) on a throw-away Postgres.
#
# Usage (Git Bash, repo root):  bash supabase/tests/rls/library_seats_r30.sh
# Env: PG_IMAGE (default postgres:15-alpine).
#      NEGATIVE_CONTROL=missing  20270119_60 is NOT run: the assertions must FAIL.
#      NEGATIVE_CONTROL=lock     the entity lock is taken out of library_seat_reserve:
#                                the concurrency part must FAIL.
#      NEGATIVE_CONTROL=old      the 20270119_60 of before the review (commit
#                                2d944ccd) runs instead: the assertions must FAIL.
#      OVER_OLD=1                the 20270119_60 of before the review runs first, then
#                                this one three times (an upgrade of a database
#                                that already ran it): everything must PASS.
#
# 1. the base chain of founder_plans_r30.sh (payments, points, refunds, l14),
#    then the entity tables (20260616 + 20260921_03 + 20260922_02), the library
#    switch (20261128_20 + the pieces of 20261202_50 / 20261231_10 it needs),
#    20270119_50 and 20270119_55, under production's search_path;
# 2. 20270119_60 twice, a third time with an EMPTY search_path;
# 3. r30_library_seats.test.sql (every assertion raises), the _verify_parts file;
# 4. concurrency: two sessions on one company's positions, then 20 at once.
set -euo pipefail
export MSYS_NO_PATHCONV=1
T="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$T/../../.." && pwd)"; M="$ROOT/supabase/migrations"
NAME="r30b_seats_$$"; D="$(mktemp -d)"
trap 'docker rm -f "$NAME" >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
NEG="${NEGATIVE_CONTROL:-}"

# pieces of long migrations this chain needs, cut from the files themselves
lf() { tr -d '\r' < "$1"; }
lf "$M/20260518_client_workflow_backend_ready.sql" | sed -n \
  -e '/^create table if not exists public.admin_pricing_catalog/,/^);/p' \
  -e '/^alter table public.admin_pricing_catalog enable/p' \
  -e '/^create policy "public read enabled individual pricing"/,/;/p' \
  -e '/^insert into public.admin_pricing_catalog/,/updated_at = now();/p' > "$D/catalog.sql"
lf "$M/20260603_phase1_005_advanced_features.sql" | sed -n '/^create table if not exists public.admin_audit_events/,/^);/p' > "$D/audit.sql"
cat >> "$D/audit.sql" <<'SQL'
-- an earlier prelude may have made a smaller table
alter table public.admin_audit_events add column if not exists actor_type text, add column if not exists before_state jsonb,
  add column if not exists after_state jsonb, add column if not exists metadata jsonb;
insert into auth.users (id) values ('00000000-0000-0000-0000-00000000f001');
insert into public.profiles (id, user_type) values ('00000000-0000-0000-0000-00000000f001', 'admin');
insert into public.platform_staff (user_id, staff_role) values ('00000000-0000-0000-0000-00000000f001', 'super_admin');
SQL
lf "$M/20261127_60_community_review_devices_freeze.sql" | sed -n '/^create table if not exists public.account_suspension_freezes/,/^);/p' > "$D/freezes.sql"
{ lf "$M/20261206_70_roles_office_plan.sql" | sed -n '/^create or replace function public.office_plan_ids/,/^\$fn\$;/p'
  lf "$M/20261206_70_roles_office_plan.sql" | sed -n '/^create or replace function public.office_plan_entitled/,/^\$fn\$;/p'
  echo 'create schema if not exists storage; create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), owner_id text, metadata jsonb);'
  echo "create or replace function public.founder_storage_usage() returns table (user_id uuid, used_bytes bigint) language sql stable security definer set search_path = '' as \$body\$"
  lf "$M/20261202_80_l12_firm_roles_log_badge_storage.sql" | sed -n '/^  select fs.user_id,$/,/^    from (select distinct/p' | sed "s/where %s/where o.owner_id = fs.user_id::text/"
  echo '$body$;'
} > "$D/readers.sql"
for f in catalog audit freezes readers; do [ -s "$D/$f.sql" ] || { echo "could not cut $f" >&2; exit 2; }; done

BASE=(
  "$T/prelude_l21_counter.sql" "$T/prelude_lawyer_profiles_live.sql" "$T/prelude_signup_metadata_live.sql"
  "$M/20260921_04_profiles_phone_e164_check.sql" "$M/20261016_10_lawyer_profiles_select_column_lock.sql"
  "$M/20260627_platform_settings.sql" "$M/20261019_10_library_access_grants.sql"
  "$M/20261019_20_lawyer_practice_kind.sql" "$M/20261021_50_founder_campaign.sql"
  "$M/20261026_01_founder_no_signup_grant.sql" "$M/20260603_phase1_003_subscriptions_billing.sql"
  "$M/20261022_10_payments_core.sql" "$T/prelude_points_lots_fixture.sql" "$M/20261022_20_points_lots.sql"
  "$M/20261022_30_claim_payment_order.sql" "$M/20261025_10_grant_plan_atomic.sql"
  "$M/20261027_10_ai_runs.sql" "$M/20261030_65_library_grant_admin.sql"
  "$M/20261101_10_founder_membership.sql" "$M/20261107_60_founder_rejoinder_410.sql"
  "$M/20261122_10_founder_campaign_nov18.sql" "$M/20261124_10_founder_hold_15min_and_library_points.sql"
  "$M/20261017_44_test_accounts_never_listed.sql" "$M/20261125_50_demo_accounts.sql"
  "$M/20261127_10_founder_pay_before_verification.sql" "$M/20261108_41_drafter_daily_limit_excludes_sections.sql"
  "$M/20261108_50_free_daily_question.sql" "$M/20261127_40_points_wallets.sql"
  "$M/20261127_80_test_account_mode.sql" "$T/prelude_account_deletion_requests_stub.sql"
  "$M/20261220_40_library_counter.sql"
  "$T/prelude_founder_l13.sql" "$M/20261203_20_founder_invites.sql" "$M/20261026_10_billing_cycles.sql"
  "$D/audit.sql" "$M/20261022_32_payment_refunds.sql" "$D/catalog.sql"
  "$T/prelude_l14_pricing_before.sql" "$M/20261204_20_l14_pricing.sql"
  "$M/20261215_11_founder_activate_no_independent_output.sql"
  "$D/freezes.sql" "$D/readers.sql" "$T/prelude_prod_search_path.sql"
)

docker run -d --name "$NAME" -e POSTGRES_PASSWORD=pw "${PG_IMAGE:-postgres:15-alpine}" -c max_connections=200 >/dev/null
for _ in $(seq 1 60); do docker exec "$NAME" psql -h 127.0.0.1 -U postgres -qtAc 'select 1' >/dev/null 2>&1 && break; sleep 1; done

w() { if command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else echo "$1"; fi; }
run_file() { # file [psql options via PGOPTIONS]
  docker cp "$(w "$1")" "$NAME:/tmp/in.sql" >/dev/null
  docker exec -e PGOPTIONS="${2:-}" "$NAME" psql -U postgres -q -v ON_ERROR_STOP=1 -f /tmp/in.sql 2>&1 \
    | sed -E '/does not exist, skipping|already exists, skipping/d; /^(INSERT|UPDATE|DELETE|SET|DO|CREATE|ALTER|t|f|[0-9a-f-]{36})( [0-9]+)*$/d'
}
q() { docker exec "$NAME" psql -U postgres -qtAc "$1"; }

run_file "$T/stubs.sql" > "$D/log" || { cat "$D/log"; exit 1; }
for f in "${BASE[@]}"; do run_file "$f" > "$D/log" 2>&1 || { echo "BASE FAILED: $(basename "$f")"; tail -20 "$D/log"; exit 1; }; done
echo "base chain: ${#BASE[@]} files"

# the entities and the library switch
{ lf "$M/20261202_50_l12_rules.sql" | sed -n '/^alter table public.library_access_user_overrides add column if not exists/p'
  lf "$M/20261231_10_marketing_platform_staff.sql" | sed -n '/^create or replace function public.acts_as_platform_staff/,/^grant execute on function public.acts_as_platform_staff/p'
  lf "$M/20261231_10_marketing_platform_staff.sql" | sed -n '/^create or replace function public.library_access_for/,/^\$\$;/p'
  echo "revoke all on function public.library_access_for(uuid) from public, anon, authenticated; grant execute on function public.library_access_for(uuid) to service_role;"
} > "$D/libaccess.sql"
grep -q 'acts_as_platform_staff' "$D/libaccess.sql" && grep -q 'ends_with_subscription' "$D/libaccess.sql" || { echo "could not cut libaccess" >&2; exit 2; }
for f in "$T/prelude_entity_rls_chain.sql" "$M/20260616_entities_setup_and_rls_fix.sql" "$M/20260921_03_entity_rls_recursion_fix.sql" \
         "$M/20260922_02_members_accept_own_invitation.sql" "$M/20261019_30_platform_staff_roles.sql" \
         "$M/20261128_20_library_access_by_account_type.sql" "$D/libaccess.sql" \
         "$M/20270119_50_member_consent_all_entities.sql" "$M/20270119_55_entity_full_answers.sql"; do
  run_file "$f" > "$D/log" 2>&1 || { echo "ENTITY CHAIN FAILED: $(basename "$f")"; tail -20 "$D/log"; exit 1; }
done
echo "entity + library chain: 9 files"

MIG="$M/20270119_60_library_named_seats.sql"
OLD_REV=2d944ccd
if [ "$NEG" = old ] || [ "${OVER_OLD:-}" = 1 ]; then
  git -C "$(w "$ROOT")" show "$OLD_REV:supabase/migrations/20270119_60_library_named_seats.sql" > "$D/old60.sql"
  [ -s "$D/old60.sql" ] || { echo "could not read the old 20270119_60" >&2; exit 2; }
fi
if [ "$NEG" = missing ]; then
  echo "NEGATIVE CONTROL: 20270119_60 is not run"
elif [ "$NEG" = old ]; then
  echo "NEGATIVE CONTROL: the 20270119_60 of $OLD_REV runs instead"; run_file "$D/old60.sql"
else
  if [ "${OVER_OLD:-}" = 1 ]; then echo "── 20270119_60 of $OLD_REV first (upgrade path)"; run_file "$D/old60.sql"; fi
  echo "── 20270119_60, run 1"; run_file "$MIG"
  echo "── 20270119_60, run 2"; run_file "$MIG"
  echo "── 20270119_60, run 3 (empty search_path)"; run_file "$MIG" "-c search_path="
  echo "── _verify_parts/20270119_60"; run_file "$M/_verify_parts/20270119_60_library_named_seats.sql" | tee "$D/verify"
  grep -q '| f$' "$D/verify" && { echo "a verify line is false"; exit 1; } || true
  [ "$(grep -c '| t$' "$D/verify")" = 8 ] || { echo "expected 8 verify lines"; exit 1; }
fi

echo "── assertions"
q "create database r30t template postgres" >/dev/null
if [ "$NEG" = old ]; then
  # every assertion runs (no stop at the first failure); the failing ones are listed
  sed '/ON_ERROR_STOP/d' "$T/r30_library_seats.test.sql" > "$D/t_all.sql"
  docker cp "$(w "$D/t_all.sql")" "$NAME:/tmp/t.sql" >/dev/null
  docker exec "$NAME" psql -U postgres -d r30t -q -v ON_ERROR_STOP=0 -f /tmp/t.sql > "$D/t_out" 2>&1 || true
  grep -oE '(ERROR:  )?[A-I][0-9]+[a-z]? [^:]* FAIL: .*|ERROR:  .*' "$D/t_out" | sed -E 's/^ERROR:  //' | sort -u | tee "$D/t_fail"
  echo "NEGATIVE CONTROL: $(grep -c . "$D/t_fail") failing lines on the old file"
  [ -s "$D/t_fail" ] && exit 3
  echo "NEGATIVE CONTROL DID NOT FAIL"; exit 1
fi
docker cp "$(w "$T/r30_library_seats.test.sql")" "$NAME:/tmp/t.sql" >/dev/null
docker exec "$NAME" psql -U postgres -d r30t -q -v ON_ERROR_STOP=1 -f /tmp/t.sql 2>&1 | sed -E 's/^psql:[^ ]+ NOTICE:  //'

if [ "$NEG" = lock ]; then
  q "do \$\$ declare d text := pg_get_functiondef('public.library_seat_reserve(uuid)'::regprocedure); begin if strpos(d, 'pg_advisory_xact_lock') = 0 then raise exception 'no lock'; end if; execute regexp_replace(d, 'perform pg_catalog\.pg_advisory_xact_lock\([^;]*\);', ''); end \$\$"
  echo "NEGATIVE CONTROL: library_seat_reserve runs WITHOUT the entity lock"
fi

echo "── concurrency"
# one company, N orders priced at position 1 (each reserve call takes its own order)
setup() { q "select public.r30b_setup($1)" >/dev/null; }
q "$(cat <<'SQL'
create or replace function public.r30b_setup(p_n int) returns void language plpgsql set client_min_messages = warning as $f$
declare v_owner uuid := gen_random_uuid(); v_biz uuid;
begin
  delete from public.payment_orders where item_id = 'library-seats' and metadata ? 'r30b';
  drop table if exists public.r30b_results; create table public.r30b_results (r text);
  drop sequence if exists public.r30b_seq; create sequence public.r30b_seq;
  insert into auth.users (id) values (v_owner);
  insert into public.profiles (id, user_type) values (v_owner, 'corporate') on conflict (id) do update set user_type = 'corporate';
  insert into public.business_profiles (owner_user_id, company_name_ar) values (v_owner, 'شركة التزامن') returning id into v_biz;
  insert into public.payment_orders (user_id, kind, item_id, billing, net_halalas, vat_halalas, total_halalas, vat_mode, status, metadata)
    select v_owner, 'seats', 'library-seats', 'yearly', 699000, 104850, 803850, 'exclusive', 'created',
           jsonb_build_object('r30b', i, 'library_seats', jsonb_build_object('entity_kind', 'business', 'entity_id', v_biz, 'count', 1, 'first_position', 1))
      from generate_series(1, p_n) i;
end $f$;
create or replace function public.r30b_attempt(p_hold numeric) returns void language plpgsql as $f$
declare v_order uuid; v_r text; v_n int := nextval('public.r30b_seq');
begin
  select id into v_order from public.payment_orders where metadata ? 'r30b' and (metadata ->> 'r30b')::int = v_n;
  v_r := public.library_seat_reserve(v_order);
  insert into public.r30b_results values (v_r);
  perform pg_sleep(p_hold);
end $f$;
SQL
)" >/dev/null
check() { got="$(q "select string_agg(r || '=' || n, ' ' order by r) from (select r, count(*) n from public.r30b_results group by r) x")"; echo "   $1: $got"; [ "$got" = "$2" ] || { echo "CONCURRENCY FAIL: expected $2"; exit 1; }; }
for i in 1 2 3; do
  setup 2
  docker exec "$NAME" psql -U postgres -qtAc "begin; select public.r30b_attempt(2); commit;" >/dev/null &
  sleep 0.7
  q "select public.r30b_attempt(0)" >/dev/null; wait
  check "two sessions, one company (round $i)" "pending=1 reserved=1"
  setup 20
  echo "select public.r30b_attempt(0.2);" > "$D/b.sql"; docker cp "$(w "$D/b.sql")" "$NAME:/tmp/b.sql" >/dev/null
  docker exec "$NAME" pgbench -U postgres -n -c 20 -j 4 -t 1 -f /tmp/b.sql postgres > "$D/pgbench" 2>&1 || { cat "$D/pgbench"; exit 1; }
  check "20 sessions, one company (round $i)" "pending=19 reserved=1"
done
echo "library_seats_r30 PASS"
