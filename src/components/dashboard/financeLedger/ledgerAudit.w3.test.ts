/**
 * Profile audit 2026-12-10, Wave 3 (3c) — the time / expenses / trust /
 * fee-statement screens.
 *   A-25  the fee statement filters live, billable, unbilled rows IN the
 *         query and counts the rest exactly; a cut statement cannot be issued.
 *   A-55  the "list cut" note names a way that exists.
 *   A-56  a cut case or client picker is said; a failed one has a retry.
 *   A-24  the trust screen shows a failed client list beside its filter.
 *   A-43  converting a statement says «بيان أتعاب», not «فاتورة».
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pickerTruncationNotice } from "../../../lib/finance/ledgerPickerNotice.ts";

const SRC = join(import.meta.dirname, "../../..");
const read = (p: string) => readFileSync(join(SRC, p), "utf8");
const n = (x: number) => x.toLocaleString("ar-SA");

test("A-56: no notice when nothing was cut or a read failed", () => {
  assert.equal(pickerTruncationNotice({ ok: true, truncated: false, shown: 10, total: 10 }, { ok: true, truncated: false, shown: 3, total: 3 }), null);
  assert.equal(pickerTruncationNotice({ ok: false }, { ok: false }), null);
});

test("A-56: a cut case list says how many of how many, and where the rest are", () => {
  const text = pickerTruncationNotice({ ok: true, truncated: true, shown: 200, total: 340 }, { ok: true, truncated: false, shown: 5, total: 5 });
  assert.ok(text?.includes(`${n(200)} من ${n(340)}`), text ?? "");
  assert.ok(text?.includes("صفحة القضية"), text ?? "");
});

test("A-56: a cut client list is said too", () => {
  const text = pickerTruncationNotice({ ok: true, truncated: false, shown: 1, total: 1 }, { ok: true, truncated: true, shown: 500, total: 612 });
  assert.ok(text?.includes(`${n(500)} من ${n(612)}`), text ?? "");
});

test("A-56/A-24: the pickers hook reports a cut list and offers a retry", () => {
  const ui = read("components/dashboard/financeLedger/financeLedgerUi.tsx");
  assert.match(ui, /pickerTruncationNotice\(/);
  assert.match(ui, /const retry = useCallback\(\(\) => setAttempt\(\(a\) => a \+ 1\), \[\]\);/);
  // A-56 Wave 4: pin updated on purpose — the hook also returns the case
  // list's server-side search (`caseSearch`, casesServicePicker.test.ts).
  assert.match(ui, /return \{ cases, clients, error, notice, retry, caseSearch \};/);
  assert.match(ui, /export function PickersNotice\(/);
  for (const f of ["TimeEntriesPanel", "ExpensesPanel", "TrustPanel", "FeeStatementView"]) {
    const src = read(`components/dashboard/financeLedger/${f}.tsx`);
    assert.match(src, /<PickersNotice /, f);
    assert.doesNotMatch(src, /\{pickers\.error && <p/, f);
  }
});

test("A-24: the trust screen's notice sits under its header, beside the client filter", () => {
  const src = read("components/dashboard/financeLedger/TrustPanel.tsx");
  const header = src.indexOf('aria-label="تصفية بالموكل"');
  const notice = src.indexOf("<PickersNotice ");
  const form = src.indexOf("{formOpen && (");
  assert.ok(header > 0 && notice > header && (form < 0 || notice < form), "notice after the filter and before the form");
});

test("A-55: the cut-list note names a way that exists", () => {
  for (const f of ["TimeEntriesPanel", "ExpensesPanel"]) {
    const src = read(`components/dashboard/financeLedger/${f}.tsx`);
    assert.doesNotMatch(src, /ضيّق البحث بقضية أو موكل/, f);
    assert.match(src, /«الوقت والمصروفات» في صفحة القضية/, f);
    assert.match(src, /readOnly/, f);
  }
});

test("A-25: the statement route filters in the query and counts the rest", () => {
  const src = read("app/api/v1/lawyer/fee-statement/route.ts");
  assert.equal((src.match(/\.is\("voided_at", null\)\.eq\("billable", true\)\.is\("billed_payment_id", null\)/g) ?? []).length, 2);
  assert.equal((src.match(/\.not\("voided_at", "is", null\)/g) ?? []).length, 2);
  assert.equal((src.match(/\.is\("voided_at", null\)\.eq\("billable", false\)/g) ?? []).length, 2);
  assert.equal((src.match(/\.not\("billed_payment_id", "is", null\)/g) ?? []).length, 2);
  assert.match(src, /excluded: \{/);
});

test("A-25: a cut statement cannot be issued", () => {
  const src = read("components/dashboard/financeLedger/FeeStatementView.tsx");
  assert.match(src, /disabled=\{empty \|\| s\.totalHalalas <= 0 \|\| converting \|\| read\.truncated\}/);
});

test("A-43: converting a statement issues a «بيان أتعاب»", () => {
  const src = read("components/dashboard/financeLedger/FeeStatementView.tsx");
  for (const old of ["تحويل إلى فاتورة</", "صدرت الفاتورة", "تعذّر التحويل إلى فاتورة.", "إصدار بيان أتعاب (فاتورة)", "لا تُصدر فاتورة ثانية"]) {
    assert.ok(!src.includes(old), old);
  }
  assert.ok(src.includes("<Receipt size={14} /> إصدار بيان أتعاب"));
});
