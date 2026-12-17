/**
 * route.test.ts — GET /api/v1/admin/payments/receipts: every NZ receipt number
 * from the three tables that hold them (owner 2026-12-07 §١ item 8). The route
 * imports next/server, so this reads its source; the merge itself is tested in
 * src/lib/payments/receiptLedger.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROUTE = readFileSync(join(import.meta.dirname, "route.ts"), "utf8").replace(/\r\n/g, "\n");

test("staff with payments.read only, the orders page's own gate", () => {
  assert.match(ROUTE, /await requireStaff\("payments\.read"\)/);
  assert.match(ROUTE, /if \(!gate\.ok\) return gate\.response;/);
  assert.doesNotMatch(ROUTE, /export async function (POST|PATCH|PUT|DELETE)/);
});

test("reads all three receipt tables, newest number first, rows with a number only", () => {
  for (const table of ["payment_orders", "coupon_redemptions", "admin_payment_links"]) {
    assert.match(ROUTE, new RegExp(`from\\("${table}"\\)`), table);
  }
  assert.equal((ROUTE.match(/\.not\("receipt_number", "is", null\)/g) ?? []).length, 3);
  assert.equal((ROUTE.match(/\.order\("receipt_number", \{ ascending: false \}\)/g) ?? []).length, 3);
  assert.equal((ROUTE.match(/\.limit\(LEDGER_PAGE\)/g) ?? []).length, 3);
  // a page that hit the limit is marked full, so the ledger knows where it is complete
  assert.equal((ROUTE.match(/\(\w+\.data \?\? \[\]\)\.length >= LEDGER_PAGE/g) ?? []).length, 3);
  assert.match(ROUTE, /buildReceiptLedger\(/);
});

test("no customer name, e-mail or phone leaves the route; one failed read is a 503, never a silently shorter list", () => {
  assert.doesNotMatch(ROUTE, /customer_name|customer_email|customer_phone|email|phone/);
  assert.match(ROUTE, /status: 503/);
  assert.match(ROUTE, /"Cache-Control": "private, no-store"/);
});

test("review I5: payment links are redacted for a role without payment_links.write", () => {
  assert.match(ROUTE, /staffCan\(gate\.access, "payment_links\.write"\)/);
  assert.match(ROUTE, /redactPaymentLinks\(/);
});
