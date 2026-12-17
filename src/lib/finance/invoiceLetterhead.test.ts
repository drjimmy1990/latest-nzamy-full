/**
 * W-11: the fee statement on the uploaded PDF letterhead carries every figure
 * and line of the printed one (InvoiceSheetBody), and nothing more.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { invoiceLetterheadBlocks, type StatementOnPaper } from "./invoiceLetterhead.ts";
import { formatSar, VAT_LEGACY_AR, VAT_LINE_AR, VAT_NOT_SUBJECT_AR } from "./invoiceVat.ts";
import { FEE_STATEMENT_LABEL_AR, PAY_DIRECTLY_AR, statementReference } from "./invoiceMessage.ts";

const inv: StatementOnPaper = {
  id: "0b6f1f0e-1111-4222-8333-444455556666", client: "شركة المثال", caseTitle: "قضية عمالية", contractTitle: "عقد أتعاب",
  desc: "أتعاب الترافع", totalFee: 1150, paidAmount: 150, status: "pending", date: "2026-12-01",
  vat: { subtotalHalalas: 100000, vatHalalas: 15000, totalHalalas: 115000, rateBp: 1500, vatNumber: "300000000000003", issuerName: "م" } as never,
};
const text = (i: StatementOnPaper) => JSON.stringify(invoiceLetterheadBlocks(i));

test("every fact of the printed statement is there", () => {
  const t = text(inv);
  for (const fact of ["بيان أتعاب", FEE_STATEMENT_LABEL_AR, statementReference(inv.id), inv.date, inv.client, inv.caseTitle, "عقد أتعاب", "300000000000003", inv.desc,
    VAT_LINE_AR, formatSar(100000), formatSar(15000), formatSar(115000), formatSar(100000), PAY_DIRECTLY_AR, "المحصّل", "المتبقي"]) {
    assert.ok(t.includes(JSON.stringify(fact).slice(1, -1)), fact);
  }
  assert.doesNotMatch(t, /ملغى|QR|صادر عبر/);
});

test("no VAT registration, a statement from before VAT, and an unpaid one are said as on the printed sheet", () => {
  assert.ok(text({ ...inv, vat: { ...inv.vat!, rateBp: 0, vatHalalas: 0, vatNumber: null } as never }).includes(VAT_NOT_SUBJECT_AR));
  const legacy = text({ ...inv, vat: null });
  assert.ok(legacy.includes(VAT_LEGACY_AR) && !legacy.includes("300000000000003"));
  assert.ok(!text({ ...inv, paidAmount: 0 }).includes("المحصّل"));
  assert.ok(!text({ ...inv, caseTitle: "—" }).includes("القضية"));
});

test("a voided statement says so at its head, with the reason, and asks for nothing", () => {
  const t = text({ ...inv, status: "void", voidReason: "خطأ في المبلغ", voidedDate: "2026-12-05" });
  assert.match(t, /بيان أتعاب — ملغى/);
  assert.ok(t.includes("خطأ في المبلغ") && t.includes("2026-12-05"));
  for (const gone of [PAY_DIRECTLY_AR, "المتبقي", "المحصّل"]) assert.ok(!t.includes(gone), gone);
});

test("the statement's print tries the uploaded letterhead first and falls back to the header print", () => {
  const tools = readFileSync(new URL("../../app/dashboard/lawyer/finance/_components/invoiceTools.tsx", import.meta.url), "utf8");
  assert.match(tools, /prepareOnUploadedLetterhead\(scope, invoiceLetterheadBlocks\(inv\)/);
  assert.match(tools, /loadIdentity\(scope, inv\.vat\?\.issuerName \|\| issuerName\)/);
});
