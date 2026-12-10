/**
 * Profile audit 2026-12-10, Wave 3 (3c) — the lawyer's finance page.
 *   A-54  search finds a statement by the reference the client receives
 *         (statementReference) and by its id, whatever the letter case.
 *   A-23  the totals include VAT and say so; the VAT inside them is shown;
 *         the summary note no longer says VAT and expenses are not recorded.
 *   A-24  a failed read of the clients, contracts or cases behind the issue
 *         form is said, with a retry, instead of an empty picker.
 *   A-43  the page names a statement «بيان أتعاب», as the owner decided.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { invoiceMatchesSearch, vatIncludedRiyals } from "./financePageRules.ts";
import { statementReference } from "./invoiceMessage.ts";

const ID = "3f2a9c1b-77de-4a10-9b2e-0c4d5e6f7a8b";
const inv = { id: ID, client: "شركة الأفق", desc: "أتعاب استشارة", caseTitle: "نزاع تجاري" };

test("A-54: the client's reference finds the statement, in any case", () => {
  const ref = statementReference(ID);
  assert.equal(ref, "3F2A9C1B");
  assert.ok(invoiceMatchesSearch(inv, ref));
  assert.ok(invoiceMatchesSearch(inv, ref.toLowerCase()));
  assert.ok(invoiceMatchesSearch(inv, "3F2A9C1B-77DE"));
  assert.ok(invoiceMatchesSearch(inv, `  ${ref}  `));
});

test("A-54: client, description and case title still match; a miss is a miss", () => {
  assert.ok(invoiceMatchesSearch(inv, "الأفق"));
  assert.ok(invoiceMatchesSearch(inv, "استشارة"));
  assert.ok(invoiceMatchesSearch(inv, "نزاع"));
  assert.ok(invoiceMatchesSearch(inv, ""));
  assert.ok(!invoiceMatchesSearch(inv, "ZZZ"));
  assert.ok(!invoiceMatchesSearch({ ...inv, caseTitle: undefined }, "نزاع"));
});

test("A-23: the VAT inside the totals is summed from each statement's snapshot, in riyals", () => {
  assert.equal(vatIncludedRiyals([]), 0);
  assert.equal(
    vatIncludedRiyals([
      { vat: { vatHalalas: 15_000 } },
      { vat: { vatHalalas: 7_550 } },
      { vat: null },
      {},
    ]),
    225.5,
  );
});

const page = readFileSync(join(import.meta.dirname, "../../app/dashboard/lawyer/finance/page.tsx"), "utf8");

test("A-54 page: the filter uses the helper and rows show the client's reference", () => {
  assert.match(page, /invoiceMatchesSearch\(inv, search\)/);
  assert.doesNotMatch(page, /inv\.id\.includes\(search\)/);
  assert.match(page, /<span className="font-mono" title=\{inv\.id\}>\{statementReference\(inv\.id\)\}<\/span>/);
  assert.match(page, /title=\{liveCollectTarget\.id\}>\{statementReference\(liveCollectTarget\.id\)\}<\/span>/);
});

test("A-23 page: totals say they include VAT only when they do, and the VAT line is shown", () => {
  assert.match(page, /const vatIncluded = useMemo\(\(\) => vatIncludedRiyals\(invoices\), \[invoices\]\);/);
  assert.match(page, /label: vatIncluded > 0 \? "إجمالي الأتعاب المفوترة \(شاملة الضريبة\)" : "إجمالي الأتعاب المفوترة"/);
  assert.match(page, /label: vatIncluded > 0 \? "إجمالي الأتعاب المقيدة في بيانات الأتعاب \(شاملة الضريبة\)" : "إجمالي الأتعاب المقيدة في بيانات الأتعاب"/);
  assert.match(page, /\{vatIncluded > 0 \? " شاملة الضريبة" : ""\}/);
  assert.match(page, /\.\.\.\(vatIncluded > 0 \? \[\{ label: "منها ضريبة القيمة المضافة"/);
  assert.doesNotMatch(page, /المنصة لا تسجّل مصروفات المكتب ولا ضريبة القيمة المضافة/);
});

test("A-24 page: a failed picker read keeps null, is said, and can be retried", () => {
  assert.doesNotMatch(page, /setCrmClients\(\[\]\)/);
  assert.match(page, /setPickerFailed\(\(f\) => \(\{ \.\.\.f, clients: true \}\)\)/);
  assert.match(page, /setPickerFailed\(\(f\) => \(\{ \.\.\.f, contracts: true \}\)\)/);
  assert.match(page, /setPickerFailed\(\(f\) => \(\{ \.\.\.f, cases: true \}\)\)/);
  assert.match(page, /onClick=\{retryPickers\}/);
});

test("R5-1 page: a degraded (HTTP 200) cases answer is a failed read, not «no cases»", () => {
  const start = page.indexOf("const loadCases = (clientId: string) => {");
  const fn = page.slice(start, page.indexOf("// A-56: a case past the latest 100", start));
  assert.ok(start > 0 && fn.length > 0);
  assert.match(fn, /apiGet<\{ data\?: CaseRow\[\]; degraded\?: boolean \}>/);
  assert.match(fn, /if \(res\?\.degraded\) \{\s*setClientCases\(\[\]\);\s*setPickerFailed\(\(f\) => \(\{ \.\.\.f, cases: true \}\)\);\s*return;\s*\}/);
  // a slower answer for another client is still dropped first
  const stale = fn.indexOf("if (casesFor.current !== clientId) return;");
  assert.ok(stale > 0 && stale < fn.indexOf("if (res?.degraded)"));
  // a network failure clears the list too — never another client's cases under the notice
  assert.match(fn, /if \(casesFor\.current === clientId\) \{\s*setClientCases\(\[\]\);\s*setPickerFailed\(\(f\) => \(\{ \.\.\.f, cases: true \}\)\);\s*\}/);
});

test("A-43 page: «بيان أتعاب» instead of «فاتورة/فواتير» in the visible labels", () => {
  for (const old of [
    "متبقٍ على فواتير متأخرة",
    "متبقٍ على فواتير مسدّدة جزئياً",
    "متبقٍ على فواتير معلقة",
    "لا توجد فواتير مطابقة لمعايير البحث والتصفية المحددة.",
    "لا توجد فواتير لتلخيصها بعد.",
    "المتبقي على فواتير معلقة وجزئية",
    "المتبقي على فواتير متأخرة",
    "آخر أربعة أرباع فيها فواتير",
    "آخر خمس سنوات فيها فواتير",
  ]) {
    assert.ok(!page.includes(old), old);
  }
  assert.ok(page.includes("متبقٍ على بيانات أتعاب متأخرة"));
  assert.ok(page.includes("لا توجد بيانات أتعاب لتلخيصها بعد."));
});
