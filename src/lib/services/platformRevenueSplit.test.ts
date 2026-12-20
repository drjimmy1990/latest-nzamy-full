/**
 * Owner v9 (16 Dec 2026), rule ح٢٠: «يقتصر إيراد المنصة على رسومها وعمولاتها
 * الفعلية لا تحصيل المحامي لحسابه، مع فصل المحاسبة عن الإقرار التلقائي».
 * The revenue screen sums the platform's own money only; what lawyers and
 * offices collected (public.payments) is a separate figure, and the screen
 * says it is not a tax return. Source checks: the route imports Next.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const route = read("../../app/api/v1/admin/revenue/route.ts");
const page = read("../../app/dashboard/admin/revenue/page.tsx");

test("the platform's revenue: its orders, its payment links and its own receipts, never a lawyer's collection", () => {
  const ledger = route.slice(route.indexOf("const ledgerRows: LedgerRow[] = ["), route.indexOf("];", route.indexOf("const ledgerRows: LedgerRow[] = [")));
  assert.match(ledger, /ordersRes\.data/);
  assert.match(ledger, /linksRes/);
  // owner v10 (19 Dec 2026, R30 Q19): a receipt counts for the platform's part only
  assert.match(ledger, /receipts\.platform/);
  assert.doesNotMatch(ledger, /receiptsRes/, "never a whole receipt");
  assert.doesNotMatch(ledger, /paymentsRes/, "public.payments is the lawyers' and offices' money");
  assert.doesNotMatch(route, /refundsRes\.data \?\? \[\]\)\.reduce/, "a refund of a lawyer's collection is not the platform's refund");
});

test("a receipt's provider share joins the collections; the unclassified ones are said apart", () => {
  assert.match(route, /receiptSharesTotal:/);
  assert.match(route, /unclassifiedReceipts/);
  assert.match(page, /حصص مقدمي الخدمة من سندات القبض/);
  assert.match(page, /لا تدخل في إيراد المنصة حتى تُصنَّف/);
});

test("the lawyers' collections are a figure of their own, read in full", () => {
  assert.match(route, /collectionsTotal,/);
  assert.match(route, /collectionsCount:/);
  assert.match(page, /تحصيلات المحامين والمكاتب/);
  assert.match(page, /ليست إيراداً للمنصة/);
});

test("the screen is bookkeeping, not a tax return", () => {
  assert.match(page, /ليست إقراراً ضريبياً/);
  assert.doesNotMatch(page, /الإقرار الضريبي الآلي|إقرار تلقائي/);
});
