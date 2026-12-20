#!/usr/bin/env bash
# r33a_receipts_and_reasons.sh — proves 20270122_12 (a receipt's provider share) and
# 20270122_13 (a provider refund's reason is written once) on a throw-away Postgres.
#
# Usage (Git Bash, repo root):  bash supabase/tests/rls/r33a_receipts_and_reasons.sh
# Env: PG_IMAGE (default postgres:15-alpine).
#      NEGATIVE_CONTROL=cap   the share's check is taken out: C1 must FAIL.
#      NEGATIVE_CONTROL=read  the column lock is taken out: 20270122_12 must refuse itself.
#      NEGATIVE_CONTROL=once  20270122_13 is not run: D1 must FAIL.
set -euo pipefail
export MSYS_NO_PATHCONV=1
T="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$T/../../.." && pwd)"; M="$ROOT/supabase/migrations"
NAME="r33a-receipts-$$"; D="$(mktemp -d)"
trap 'docker rm -f "$NAME" >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
NEG="${NEGATIVE_CONTROL:-}"
lf() { tr -d '\r' < "$1"; }
w() { if command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else echo "$1"; fi; }

# the audit table as 20260603 makes it, append-only as 20261019_30 makes it
{ echo 'drop table if exists public.admin_audit_events cascade;'
  lf "$M/20260603_phase1_005_advanced_features.sql" | sed -n '/^create table if not exists public.admin_audit_events/,/^);/p'
  echo 'create table if not exists public.attachments (id bigserial primary key, request_id text);'; } > "$D/pre.sql"
# a receipt and reasons from before this release, two of them for one order
cat > "$D/before.sql" <<'SQL'
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000c0001'), ('00000000-0000-0000-0000-0000000c0002') on conflict do nothing;
insert into public.service_requests (id, requester_user_id, title) values ('R33-1', '00000000-0000-0000-0000-0000000c0001', 'order');
insert into public.receipts (request_id, amount, amount_words, method) values ('R33-1', 1150, 'words', 'cash');
insert into public.admin_audit_events (actor_type, action, target_type, target_id, metadata) values
  ('admin', 'payment_refund_reason_recorded', 'payment_order', 'o-1', '{"reason": "first"}'),
  ('admin', 'payment_refund_reason_recorded', 'payment_order', 'o-1', '{"reason": "second"}'),
  ('admin', 'payment_refund_reason_recorded', 'payment_order', 'o-2', '{"reason": "only"}'),
  ('admin', 'role_changed', 'user', 'o-1', '{}');
SQL

docker run -d --name "$NAME" -e POSTGRES_PASSWORD=pw "${PG_IMAGE:-postgres:15-alpine}" >/dev/null
for _ in $(seq 1 60); do docker exec "$NAME" psql -h 127.0.0.1 -U postgres -qtAc 'select 1' >/dev/null 2>&1 && break; sleep 1; done
run_file() { docker cp "$(w "$1")" "$NAME:/tmp/in.sql" >/dev/null; docker exec -e PGOPTIONS="${2:-}" "$NAME" psql -U postgres -q -v ON_ERROR_STOP=1 -f /tmp/in.sql 2>&1 | sed -E '/does not exist, skipping|already exists, skipping/d'; }
for f in "$T/stubs.sql" "$D/pre.sql" "$M/20260826_receipts.sql" "$T/prelude_prod_search_path.sql"; do run_file "$f" > "$D/log" || { echo "BASE FAILED: $(basename "$f")"; tail -20 "$D/log"; exit 1; }; done
# Supabase's default grants on a table of the public schema
docker exec "$NAME" psql -U postgres -qc 'grant select, insert, update, delete on public.receipts to anon, authenticated, service_role; grant usage on schema public to anon, authenticated, service_role;'
run_file "$D/before.sql"
lf "$M/20261019_30_platform_staff_roles.sql" | sed -n -e '/^create or replace function public.admin_audit_append_only/,/^\$.*\$;/p' -e '/^create trigger trg_admin_audit_append_only/,/;/p' > "$D/guard.sql"
grep -q 'create trigger' "$D/guard.sql" || { echo 'the append-only guard was not read' >&2; exit 2; }
run_file "$D/guard.sql"

M12="$M/20270122_12_receipt_provider_share.sql"; M13="$M/20270122_13_provider_refund_reason_once.sql"
if [ "$NEG" = cap ]; then lf "$M12" | sed 's/ and provider_share <= amount)/)/' > "$D/m12.sql"; M12="$D/m12.sql"; echo "NEGATIVE CONTROL: no cap on the share"; fi
if [ "$NEG" = read ]; then lf "$M12" | sed '/^revoke select on public.receipts/d' > "$D/m12.sql"; M12="$D/m12.sql"; echo "NEGATIVE CONTROL: sessions keep reading every column"; fi
[ "$NEG" = once ] && { echo "select 1;" > "$D/m13.sql"; M13="$D/m13.sql"; echo "NEGATIVE CONTROL: 20270122_13 is not run"; }
for f in "$M12" "$M13"; do for r in 1 2 3; do
  echo "── $(basename "$f"), run $r"; run_file "$f" "$([ $r = 3 ] && echo '-c search_path=' || true)" || exit 3
done; done
for p in 20270122_12_receipt_provider_share 20270122_13_provider_refund_reason_once; do
  run_file "$M/_verify_parts/$p.sql" | tee "$D/verify"
  if grep -q '| f$' "$D/verify"; then [ -n "$NEG" ] || { echo "a verify line is false"; exit 1; }; fi
done
cp "$T/r33a_receipts_and_reasons.test.sql" "$D/t.sql"; docker cp "$(w "$D/t.sql")" "$NAME:/tmp/t.sql" >/dev/null
docker exec "$NAME" psql -U postgres -q -v ON_ERROR_STOP=1 -f /tmp/t.sql 2>&1 | sed -E 's/^psql:[^ ]+ (NOTICE:  )?//' || exit 3
echo "r33a_receipts_and_reasons PASS"
