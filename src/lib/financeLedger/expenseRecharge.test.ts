/**
 * Owner v9 (16 Dec 2026), rule ح٢: «فصل مصروفات المورد المعاد تحميلها عن
 * المدفوع باسم العميل، بمراجعة محاسب لكل مستند غير مصنّف». The tax is never
 * guessed: an expense nobody classified blocks the statement, and 15% is
 * counted on the fees and the supplier expenses only.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildFeeStatement, parseExpenseCreate, parseExpensePatch, statementIssueBlock, toExpenseDto, withoutExpenses,
  EXPENSES_NOT_CLASSIFIED_AR, EXPENSES_SPLIT_NOT_ACTIVE_AR, type ExpenseRow,
} from "./financeLedgerRules.ts";
import { statementConvertPreview } from "../finance/statementVatPreview.ts";
import { readInvoiceVat } from "../finance/invoiceVat.ts";
import { buildInvoiceMessage } from "../finance/invoiceMessage.ts";
import { createInvoiceWith, STALE_STATEMENT_AR } from "../finance/invoiceFinanceCore.ts";
import { statementIdempotencyKey, statementInvoiceDescription } from "./financeLedgerRules.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const NAMES = { caseTitle: null, clientName: null, writerName: null };
const row = (id: string, amount: number, extra: Partial<ExpenseRow> = {}): ExpenseRow => ({
  id, created_by: "me", firm_id: null, case_request_id: null, lawyer_client_id: "c1", description: id,
  voided_at: null, voided_by: null, void_reason: null, created_at: "2026-12-01T00:00:00Z",
  spent_on: "2026-12-01", category: "court_fees", amount_halalas: amount, billable: true, receipt_path: null,
  billed_payment_id: null, billed_at: null, recharge_kind: null, expense_can_classify: true, ...extra,
});
const dto = (r: ExpenseRow) => toExpenseDto(r, "me", NAMES);

test("the classification is read from the row; an unknown or missing value is «not classified»", () => {
  assert.equal(dto(row("a", 1, { recharge_kind: "paid_on_behalf" })).rechargeKind, "paid_on_behalf");
  assert.equal(dto(row("a", 1)).rechargeKind, null);
  assert.equal(dto(row("a", 1, { recharge_kind: "tax_free" })).rechargeKind, null);
  assert.equal(dto(row("a", 1)).canClassify, true);
  const old = row("a", 1);
  delete old.recharge_kind; delete old.expense_can_classify;
  assert.deepEqual([dto(old).rechargeKind, dto(old).canClassify], [undefined, false], "the column is not there yet");
});

test("recording: the writer may state the kind, and may leave it to the accountant", () => {
  const body = { lawyerClientId: "00000000-0000-4000-8000-000000000001", category: "court_fees", description: "رسوم", amountHalalas: 100 };
  const left = parseExpenseCreate(body, "2026-12-17");
  assert.ok(left.ok && left.value.rechargeKind === null);
  const said = parseExpenseCreate({ ...body, rechargeKind: "supplier_recharge" }, "2026-12-17");
  assert.ok(said.ok && said.value.rechargeKind === "supplier_recharge");
  assert.equal(parseExpenseCreate({ ...body, rechargeKind: "none" }, "2026-12-17").ok, false);
  const patch = parseExpensePatch({ rechargeKind: "paid_on_behalf" }, "2026-12-17");
  assert.ok(patch.ok && patch.value.kind === "edit" && patch.value.row.recharge_kind === "paid_on_behalf");
  assert.equal(parseExpensePatch({ rechargeKind: null }, "2026-12-17").ok, false, "a classification is changed, not removed");
});

test("the statement adds each part apart and counts what waits for the accountant", () => {
  const s = buildFeeStatement([], [
    dto(row("a", 10_000, { recharge_kind: "paid_on_behalf" })), dto(row("b", 20_000, { recharge_kind: "supplier_recharge" })), dto(row("c", 500)),
  ], null, null);
  assert.deepEqual([s.onBehalfTotalHalalas, s.rechargedTotalHalalas, s.unclassifiedCount, s.expenseTotalHalalas], [10_000, 20_000, 1, 30_500]);
  assert.equal(statementIssueBlock(s), EXPENSES_NOT_CLASSIFIED_AR);
  assert.equal(statementIssueBlock(withoutExpenses(s)), null, "the hours alone may still be issued");
  assert.deepEqual([withoutExpenses(s).totalHalalas, withoutExpenses(s).expenseLines.length, withoutExpenses(s).unclassifiedCount], [0, 0, 0]);
  const done = buildFeeStatement([], [dto(row("a", 10_000, { recharge_kind: "paid_on_behalf" }))], null, null);
  assert.equal(statementIssueBlock(done), null);
  const old = row("a", 1); delete old.recharge_kind;
  assert.equal(statementIssueBlock(buildFeeStatement([], [dto(old)], null, null)), EXPENSES_SPLIT_NOT_ACTIVE_AR);
});

test("the confirm box: 15% on the fees and the supplier expenses, not on what was paid in the client's name", () => {
  const p = statementConvertPreview(130_000, { status: "ready", state: "registered" }, 10_000);
  assert.deepEqual(p, { kind: "ready", registered: true, subtotalHalalas: 120_000, vatHalalas: 18_000, totalHalalas: 148_000 });
});

test("the issued statement says the same parts wherever it is read", () => {
  const meta = { vat: { rate_bp: 1500, subtotal_halalas: 120_000, recharged_halalas: 20_000, paid_on_behalf_halalas: 10_000, vat_halalas: 18_000, total_halalas: 148_000, vat_number: null, scope: "lawyer", issuer_name: "م" } };
  const v = readInvoiceVat(meta)!;
  assert.deepEqual([v.subtotalHalalas, v.paidOnBehalfHalalas, v.rechargedHalalas, v.totalHalalas], [120_000, 10_000, 20_000, 148_000]);
  assert.equal(readInvoiceVat({ vat: { ...meta.vat, total_halalas: 138_000 } }), null, "parts that do not add up are not shown");
  const older = readInvoiceVat({ vat: { rate_bp: 0, subtotal_halalas: 5, vat_halalas: 0, total_halalas: 5 } })!;
  assert.deepEqual([older.paidOnBehalfHalalas, older.rechargedHalalas], [0, 0]);
  const msg = buildInvoiceMessage({ issuerName: "م", clientName: "ع", description: "د", reference: "1", date: "", totalHalalas: 148_000, paidHalalas: 0, vat: v });
  assert.ok(msg.details.some(([k]) => k === "مدفوعات باسم الموكّل (خارج الضريبة)"));
});

test("the server refuses, not only the screen", () => {
  const core = read("../finance/invoiceFinanceCore.ts");
  assert.match(core, /create_lawyer_invoice_v4/);
  assert.match(core, /case "expenses_unclassified":/);
  const service = read("../services/financeLedgerService.ts");
  assert.match(service, /const block = statementIssueBlock\(s\);\n  if \(block\) throw new Error\(block\);/);
  assert.match(service, /expenseIds: s\.expenseLines\.length \? s\.expenseLines\.map\(\(l\) => l\.id\) : undefined/);
  const view = read("../../components/dashboard/financeLedger/FeeStatementView.tsx");
  assert.match(view, /const block = statementIssueBlock\(whole\);/);
  const panel = read("../../components/dashboard/financeLedger/ExpensesPanel.tsx");
  assert.match(panel, /r\.canClassify/);
  assert.match(panel, /يحتاج تصنيف المحاسب/);
});

// After review (release 30), M1: a fee-statement page loaded before the deploy
// sends no expense ids, so the invoice would go to v3 with tax on every expense,
// and its lines would then not be stamped. It is refused before anything is issued.
const fakeAdmin = () => {
  const calls: string[] = [];
  const admin = { rpc: async (fn: string) => { calls.push(fn); return { data: { code: "ok", replay: false, payment: { id: "p1" } }, error: null }; } };
  return { admin: admin as never, calls };
};
const oldPageBody = (withExpense: boolean) => {
  const s = buildFeeStatement(
    [{ id: "t1", workDate: "2026-12-01", createdAt: "2026-12-01", description: "جلسة", durationMin: 60, hourlyRateHalalas: 100_000, amountHalalas: 100_000, billable: true, billed: false, voided: false } as never],
    withExpense ? [dto(row("e1", 10_000, { recharge_kind: "paid_on_behalf" }))] : [], null, null);
  // What the page of 5bedcbda sent: the key and description of the statement, no expenseIds.
  return {
    idempotencyKey: statementIdempotencyKey([...s.timeLines, ...s.expenseLines]),
    amountHalalas: s.totalHalalas,
    clientId: "00000000-0000-4000-8000-000000000001",
    description: statementInvoiceDescription(s, "قضية"),
    feeType: "full",
  };
};

test("an old page's statement with expenses is refused before anything is issued", async () => {
  const { admin, calls } = fakeAdmin();
  const reply = await createInvoiceWith({ admin }, { userId: "me", body: oldPageBody(true) });
  assert.equal(reply.status, 409);
  assert.deepEqual("body" in reply && reply.body, { error: STALE_STATEMENT_AR });
  assert.deepEqual(calls, [], "no invoice function was called");
});

test("an old page's statement of hours only still issues as before", async () => {
  const { admin, calls } = fakeAdmin();
  const reply = await createInvoiceWith({ admin }, { userId: "me", body: oldPageBody(false) });
  assert.equal(reply.status, 200);
  assert.deepEqual(calls, ["create_lawyer_invoice_v3"]);
});

test("the new page's statement with expenses goes to v4, not refused", async () => {
  const { admin, calls } = fakeAdmin();
  const body = { ...oldPageBody(true), expenseIds: ["00000000-0000-4000-8000-0000000000e1"] };
  const reply = await createInvoiceWith({ admin }, { userId: "me", body });
  assert.equal(reply.status, 200);
  assert.deepEqual(calls, ["create_lawyer_invoice_v4"]);
});

test("a stamp request with expenses stamps the hours first, then names the statement to void", () => {
  const billed = read("../../app/api/v1/lawyer/fee-statement/billed/route.ts");
  const stampTime = billed.indexOf('.from("time_entries")');
  const refuse = billed.indexOf("staleStatementBilledAr(statementReference(paymentId))");
  assert.ok(stampTime > 0 && refuse > stampTime, "hours are stamped before the refusal");
  assert.ok(billed.indexOf("owner_user_id !== user.id") < stampTime, "only the issuer's own statement");
});
