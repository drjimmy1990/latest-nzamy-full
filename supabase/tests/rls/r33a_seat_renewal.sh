#!/usr/bin/env bash
# r33a_seat_renewal.sh — proves 20270122_11 (release 33, track A: an extra library
# seat is renewed at its price, for its holder) on a throw-away Postgres.
#
# Usage (Git Bash, repo root):  bash supabase/tests/rls/r33a_seat_renewal.sh
# Env: PG_IMAGE (default postgres:15-alpine).
#      NEGATIVE_CONTROL=once    fulfilment forgets to ask whether the seat was renewed
#                               (and the unique index goes): the test must FAIL.
#      NEGATIVE_CONTROL=due     checkout forgets to ask whether the seat is due: must FAIL.
#
# 1. the chain of library_seats_r30.sh (read from that file, so the two never differ);
# 2. 20270119_60, then 20270122_11 twice and a third time with an EMPTY search_path;
# 3. both _verify_parts files; r30_library_seats.test.sql (everything release 30 proved
#    still holds on the new functions); r33a_seat_renewal.test.sql (every check raises).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
CHAIN="$(tr -d '\r' < "$HERE/library_seats_r30.sh" | sed -e '/^MIG=/,$d' -e 's/^NAME="r30b_seats_\$\$"/NAME="r33a-seats-$$"/')"
case "$CHAIN" in *'NAME="r33a-seats-$$"'*) ;; *) echo "the chain of library_seats_r30.sh was not read" >&2; exit 2;; esac
eval "$CHAIN"

echo "── 20270119_60"; run_file "$M/20270119_60_library_named_seats.sql"
MIG="$M/20270122_11_library_seat_renewal.sql"
if [ "$NEG" = once ]; then
  lf "$MIG" | sed -e "s/^      return 'renewed';/      null;/" -e '/^create unique index if not exists library_seats_renews_key/s/unique //' > "$D/mig.sql"; MIG="$D/mig.sql"
  echo "NEGATIVE CONTROL: a seat may be renewed twice"
fi
if [ "$NEG" = due ]; then
  lf "$MIG" | sed "s/^       or public.library_seat_renewal_of(v_renews) ->> 'state' is distinct from 'due' then/       then/" > "$D/mig.sql"; MIG="$D/mig.sql"
  echo "NEGATIVE CONTROL: checkout does not ask whether the seat is due"
fi
echo "── 20270122_11, run 1"; run_file "$MIG"
echo "── 20270122_11, run 2"; run_file "$MIG"
echo "── 20270122_11, run 3 (empty search_path)"; run_file "$MIG" "-c search_path="
for p in 20270119_60_library_named_seats 20270122_11_library_seat_renewal; do
  echo "── _verify_parts/$p"; run_file "$M/_verify_parts/$p.sql" | tee "$D/verify"
  if grep -q '| f$' "$D/verify"; then [ -n "$NEG" ] || { echo "a verify line is false"; exit 1; }; fi
done
for t in r30_library_seats r33a_seat_renewal; do
  echo "── $t.test.sql"; q "create database t_$t template postgres" >/dev/null
  docker cp "$(w "$T/$t.test.sql")" "$NAME:/tmp/t.sql" >/dev/null
  docker exec "$NAME" psql -U postgres -d "t_$t" -q -v ON_ERROR_STOP=1 -f /tmp/t.sql > "$D/out" 2>&1 || { sed -E 's/^psql:[^ ]+ //' "$D/out" | tail -5; exit 3; }
  echo "   $(grep -c ' PASS$' "$D/out") checks PASS"
done
echo "r33a_seat_renewal PASS"
