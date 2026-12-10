/**
 * A-34 (profile audit 2026-12-10): no English server sentence reaches the
 * lawyer's invoice screens. A-42: the issuer card's failed read has a retry.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { financeErrorAr } from "./financeErrorAr.ts";

const SRC = join(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(join(SRC, p), "utf8");

test("known English refusals are translated", () => {
  for (const raw of ["Invoice not found", "Forbidden", "Failed to create invoice", "Failed to void invoice", "Internal server error", "paymentId required"]) {
    const out = financeErrorAr(raw, "بديل");
    assert.notEqual(out, raw);
    assert.match(out, /[؀-ۿ]/);
  }
});

test("an Arabic sentence is kept; unknown English and empty give the fallback", () => {
  assert.equal(financeErrorAr("تعذّرت قراءة بيان الأتعاب", "بديل"), "تعذّرت قراءة بيان الأتعاب");
  assert.equal(financeErrorAr("Some new failure", "بديل"), "بديل");
  assert.equal(financeErrorAr("", "بديل"), "بديل");
  assert.equal(financeErrorAr(undefined, "بديل"), "بديل");
});

test("the invoice row actions, the issuer card and the statement conversion use it", () => {
  const tools = read("app/dashboard/lawyer/finance/_components/invoiceTools.tsx");
  assert.match(tools, /financeErrorAr\(e instanceof Error \? e\.message : "", "تعذّر إرسال البيان"\)/);
  assert.match(tools, /financeErrorAr\(e instanceof Error \? e\.message : "", "تعذّر إلغاء البيان"\)/);
  assert.doesNotMatch(tools, /setError\(e instanceof Error \? e\.message :/);
  const svc = read("lib/services/financeLedgerService.ts");
  assert.match(svc, /throw new Error\(financeErrorAr\(err instanceof Error \? err\.message : "", "تعذّر إصدار بيان الأتعاب\."\)\);/);
});

test("A-42: the issuer card's failed read offers a retry", () => {
  const tools = read("app/dashboard/lawyer/finance/_components/invoiceTools.tsx");
  assert.match(tools, /issuer\.status === "error" && \(/);
  assert.match(tools, /onClick=\{onSaved\}[^>]*>\s*إعادة المحاولة/);
});
