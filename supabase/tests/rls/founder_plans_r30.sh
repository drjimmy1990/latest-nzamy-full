#!/usr/bin/env bash
# founder_plans_r30.sh — proves 20270119_10 and 20270119_11 (release 30, track A:
# the client and company founder plans) on a throw-away Postgres.
#
# Usage (Git Bash, repo root):  bash supabase/tests/rls/founder_plans_r30.sh
# Env: PG_IMAGE (default postgres:15-alpine).
#      NEGATIVE_CONTROL=lock    the advisory lock is taken out of the two new seat
#                               functions: the concurrency part must FAIL.
#      NEGATIVE_CONTROL=filter  the three readers are left unpatched: the
#                               «lawyer count unchanged» part must FAIL.
#      NEGATIVE_CONTROL=paid    founder_sync_continuity counts a year nobody
#                               paid for (review M1): T7 must FAIL.
#
# 1. the live chain (the founder, refund and counter chains of the l14 and l21
#    tests), under production's search_path;
# 2. 20270119_10 twice, a third time with an EMPTY search_path, 20270119_11 twice;
# 3. founder_plans_r30.test.sql (every assertion raises), the _verify_parts files;
# 4. concurrency: 60 companies for 9 seats, then 2 sessions for 1 seat, then 40
#    late payments for 3 free seats — pgbench, one transaction each.
set -euo pipefail
export MSYS_NO_PATHCONV=1
T="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$T/../../.." && pwd)"; M="$ROOT/supabase/migrations"
NAME="r30a_founder_$$"; D="$(mktemp -d)"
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

echo "── before: the lawyer's seats"; q "create table public.r30_before as select * from public.founder_seat_summary()"
MIG="$M/20270119_10_client_business_founder_plans.sql"
if [ "$NEG" = filter ]; then
  lf "$MIG" | sed '/^do \$patch\$/,/^\$patch\$;/d' > "$D/mig.sql"; MIG="$D/mig.sql"
fi
if [ "$NEG" = paid ]; then
  PAID="           and exists (select 1 from public.payment_orders o where o.id::text = sub.metadata ->> 'order_id' and o.status = 'paid');"
  [ "$(lf "$MIG" | grep -cxF "$PAID")" = 1 ] || { echo "the paid clause was not found once"; exit 2; }
  lf "$MIG" | awk -v l="$PAID" '$0 == l { print "           ;"; next } { print }' > "$D/mig.sql"; MIG="$D/mig.sql"
  echo "NEGATIVE CONTROL: founder_sync_continuity counts years nobody paid for"
fi
echo "── 20270119_10, run 1"; run_file "$MIG"
q "update public.platform_settings set value = jsonb_set(value, '{capacity}', '495') where key = 'founder_client_campaign'" >/dev/null
echo "── 20270119_10, run 2"; run_file "$MIG"
echo "── 20270119_10, run 3 (empty search_path)"; run_file "$MIG" "-c search_path="
[ "$(q "select value ->> 'capacity' from public.platform_settings where key = 'founder_client_campaign'")" = 495 ] || { echo "a re-run overwrote an admin's value"; exit 1; }
q "update public.platform_settings set value = jsonb_set(value, '{capacity}', '496') where key = 'founder_client_campaign'" >/dev/null
q "update public.platform_settings set value = jsonb_set(value, '{ends_on}', '\"2027-01-31\"') where key = 'founder_campaign'" >/dev/null
echo "── 20270119_11 twice"; run_file "$M/20270119_11_lawyer_founder_ends_25_jan.sql"; run_file "$M/20270119_11_lawyer_founder_ends_25_jan.sql"
q "update public.platform_settings set value = jsonb_set(value, '{ends_on}', '\"2027-02-03\"') where key = 'founder_campaign'" >/dev/null
run_file "$M/20270119_11_lawyer_founder_ends_25_jan.sql" >/dev/null
[ "$(q "select value ->> 'ends_on' from public.platform_settings where key = 'founder_campaign'")" = 2027-02-03 ] || { echo "20270119_11 overwrote an admin's date"; exit 1; }
for p in 20270119_10_client_business_founder_plans 20270119_11_lawyer_founder_ends_25_jan; do
  echo "── _verify_parts/$p"; run_file "$M/_verify_parts/$p.sql" | tee "$D/verify"
  if grep -q '| f$' "$D/verify"; then [ "$NEG" = paid ] && echo "(a verify line is false, as the control expects)" || { echo "a verify line is false"; exit 1; }; fi
done

echo "── assertions"; run_file "$T/founder_plans_r30.test.sql"

if [ "$NEG" = lock ]; then
  q "do \$\$ declare f text; d text; begin foreach f in array array['public.founder_plan_reserve(uuid, uuid)', 'public.founder_plan_activate(uuid)'] loop d := pg_get_functiondef(f::regprocedure); if strpos(d, 'pg_advisory_xact_lock') = 0 then raise exception 'no lock'; end if; execute replace(d, 'perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(''founder_seats:founder-2026''));', ''); end loop; end \$\$"
  echo "NEGATIVE CONTROL: the two new functions run WITHOUT the seats lock"
fi
burst() { # label sessions capacity function expected
  q "select public.r30_burst_setup($2, $3, '$4')" >/dev/null
  echo "select public.r30_burst_attempt('$4');" > "$D/b.sql"; docker cp "$(w "$D/b.sql")" "$NAME:/tmp/b.sql" >/dev/null
  docker exec "$NAME" pgbench -U postgres -n -c "$2" -j 4 -t 1 -f /tmp/b.sql postgres > "$D/pgbench" 2>&1 || { cat "$D/pgbench"; exit 1; }
  got="$(q "select public.r30_burst_result()")"; echo "   $1: $got"
  [ "$got" = "$5" ] || { echo "CONCURRENCY FAIL: expected $5"; exit 1; }
}
echo "── concurrency"
for i in 1 2 3; do
  burst "60 companies, 9 seats (round $i)" 60 9 reserve "reserved 9, full 51, seats held 9"
  burst "2 sessions, 1 seat left (round $i)" 2 1 reserve "reserved 1, full 1, seats held 1"
  burst "40 late payments, 3 free seats (round $i)" 40 3 activate "activated 3, full 37, seats held 3"
done
echo "founder_plans_r30 PASS"
