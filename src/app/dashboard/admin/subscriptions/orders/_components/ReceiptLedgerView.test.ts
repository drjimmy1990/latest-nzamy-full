/**
 * The orders page's «كل الإيصالات بالتسلسل» tab (owner 2026-12-07 §١ item 8):
 * the free-activation receipts beside the paid ones, in number order, with a
 * «تفعيل مجاني بكوبون» filter. Client components: this reads their sources.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const VIEW = readFileSync(join(import.meta.dirname, "ReceiptLedgerView.tsx"), "utf8");
const PAGE = readFileSync(join(import.meta.dirname, "..", "page.tsx"), "utf8");

test("the orders page has two tabs and the second shows the receipts list", () => {
  assert.ok(PAGE.includes("عمليات الدفع"));
  assert.ok(PAGE.includes("كل الإيصالات بالتسلسل"));
  assert.match(PAGE, /<ReceiptLedgerView \/>/);
  assert.match(PAGE, /role="tablist"/);
});

test("the list reads the receipts route and filters by source, «تفعيل مجاني بكوبون» included", () => {
  assert.match(VIEW, /fetch\("\/api\/v1\/admin\/payments\/receipts"/);
  assert.match(VIEW, /filterLedger\(ledger, source\)/);
  assert.match(VIEW, /RECEIPT_SOURCES\.map/);
  assert.match(VIEW, /RECEIPT_SOURCE_AR\[/);
  assert.match(VIEW, /receiptRowView\(/);
  assert.match(VIEW, /gapLabelAr\(/);
});

test("it says older receipts MAY exist beyond the list (a full page can end exactly at the first receipt)", () => {
  assert.match(VIEW, /ledger\.truncated \?/);
  assert.match(VIEW, /وقد توجد إيصالات أقدم/);
});
