/**
 * A-04 (part; profile audit 2026-12-10): before «تحويل إلى فاتورة» the
 * confirm box shows the fees before VAT, the VAT and the total the client
 * owes — the amounts the invoice will carry. The VAT rule itself is
 * unchanged (computeInvoiceVat, the issuer's registration).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { statementConvertPreview } from "./statementVatPreview.ts";

const SRC = join(import.meta.dirname, "../..");

test("registered issuer: subtotal + 15% VAT = total", () => {
  const p = statementConvertPreview(100_000, { status: "ready", state: "registered" });
  assert.deepEqual(p, { kind: "ready", registered: true, subtotalHalalas: 100_000, vatHalalas: 15_000, totalHalalas: 115_000 });
});

test("not registered: no VAT, the total is the subtotal", () => {
  const p = statementConvertPreview(100_000, { status: "ready", state: "not_registered" });
  assert.deepEqual(p, { kind: "ready", registered: false, subtotalHalalas: 100_000, vatHalalas: 0, totalHalalas: 100_000 });
});

test("an invalid number, an unread or unavailable issuer: no figure, no issue", () => {
  const invalid = statementConvertPreview(100_000, { status: "ready", state: "invalid" });
  assert.equal(invalid.kind, "blocked");
  assert.match(invalid.kind === "blocked" ? invalid.message : "", /الرقم الضريبي المسجّل لجهة الإصدار غير صحيح/);
  assert.equal(statementConvertPreview(100_000, { status: "loading" }).kind, "wait");
  const err = statementConvertPreview(100_000, { status: "error", message: "x" });
  assert.equal(err.kind, "blocked");
  const unavailable = statementConvertPreview(100_000, { status: "unavailable", message: "" });
  assert.equal(unavailable.kind, "blocked");
  assert.ok(unavailable.kind === "blocked" && unavailable.message.length > 0, "an empty reason is replaced");
});

test("the confirm box draws the three amounts and waits for the issuer", () => {
  const src = readFileSync(join(SRC, "components/dashboard/financeLedger/FeeStatementView.tsx"), "utf8");
  // owner v9, rule ح٢: what was paid in the client's name stays outside the taxable amount
  assert.match(src, /statementConvertPreview\(s\.totalHalalas, issuer, s\.onBehalfTotalHalalas\)/);
  assert.match(src, /الأتعاب قبل الضريبة/);
  assert.match(src, /الإجمالي المستحق على الموكّل/);
  assert.match(src, /disabled=\{converting \|\| !read\.invoiceClientId \|\| preview\.kind !== "ready"\}/);
});
