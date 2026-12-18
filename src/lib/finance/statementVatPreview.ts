/**
 * statementVatPreview.ts — what the «تحويل إلى فاتورة» confirm box says
 * before it issues (A-04 part, profile audit 2026-12-10). Pure (relative
 * imports only), so `node --test` loads it.
 *
 * The statement total is the fee before VAT (the `amountHalalas` the invoice
 * route receives). The amounts come from computeInvoiceVat with the issuer's
 * registration (GET /api/v1/lawyer/finance/issuer — the answer
 * create_lawyer_invoice_v3 acts on), so the box shows what the invoice will
 * carry. The VAT rule itself lives in invoiceVat.ts and is not changed here.
 */

import { computeInvoiceVat, MAX_INVOICE_HALALAS, riyalsToHalalas, toAsciiDigits } from "./invoiceVat.ts";

export type IssuerReadLike =
  | { status: "loading" }
  | { status: "unavailable" | "error"; message: string }
  | { status: "ready"; state: "registered" | "not_registered" | "invalid" };

export type StatementConvertPreview =
  | { kind: "wait" }
  | { kind: "blocked"; message: string }
  | { kind: "ready"; registered: boolean; subtotalHalalas: number; vatHalalas: number; totalHalalas: number };

export const ISSUER_VAT_INVALID_AR = "لن يصدر البيان: الرقم الضريبي المسجّل لجهة الإصدار غير صحيح. صحّحه أولاً.";
export const ISSUER_VAT_UNREAD_AR = "تعذّرت قراءة بيانات الضريبة لجهة الإصدار، فلا يصدر البيان الآن. حاول مرة أخرى بعد قليل.";

/**
 * `onBehalfHalalas` (owner v9, rule ح٢): the part of the total paid in the
 * client's own name; it is owed, and stays outside the taxable amount.
 */
export function statementConvertPreview(totalHalalas: number, issuer: IssuerReadLike, onBehalfHalalas = 0): StatementConvertPreview {
  if (issuer.status === "loading") return { kind: "wait" };
  if (issuer.status !== "ready") {
    return { kind: "blocked", message: issuer.message && issuer.message.trim() ? issuer.message : ISSUER_VAT_UNREAD_AR };
  }
  if (issuer.state === "invalid") return { kind: "blocked", message: ISSUER_VAT_INVALID_AR };
  const registered = issuer.state === "registered";
  const a = computeInvoiceVat(totalHalalas - onBehalfHalalas, registered);
  return { kind: "ready", registered, subtotalHalalas: a.subtotalHalalas, vatHalalas: a.vatHalalas, totalHalalas: a.totalHalalas + onBehalfHalalas };
}

export type ManualStatementAmounts =
  | { ok: true; totalHalalas: number; onBehalfHalalas: number }
  | { ok: false; error: string };

export const STATEMENT_AMOUNT_EMPTY_AR = "أدخل قيمة أتعاب أكبر من صفر.";
export const STATEMENT_AMOUNT_MALFORMED_AR = "اكتب المبلغ أرقاماً فقط، وبخانتين عشريتين على الأكثر.";
export const STATEMENT_AMOUNT_TOO_BIG_AR = "إجمالي البيان أكبر من الحد المسموح به.";

/** A blank field and a typed zero are zero; null: not an amount. */
function typedHalalas(text: string): number | null {
  const t = toAsciiDigits(text).trim().replace(/٫/g, ".").replace(/\.$/, "");
  return t === "" || /^0+(\.0{1,2})?$/.test(t) ? 0 : riyalsToHalalas(t);
}

/**
 * Rule ح٢ on the manual form: the fee before VAT and what was paid in the
 * client's own name, as typed (riyals). The total is what the route receives
 * as `amountHalalas`, the same meaning it has for a fee statement. A statement
 * may carry such payments only.
 */
export function manualStatementAmounts(feeText: string, onBehalfText: string): ManualStatementAmounts {
  const fee = typedHalalas(feeText);
  const onBehalf = typedHalalas(onBehalfText);
  if (fee === null || onBehalf === null) return { ok: false, error: STATEMENT_AMOUNT_MALFORMED_AR };
  const total = fee + onBehalf;
  if (total === 0) return { ok: false, error: STATEMENT_AMOUNT_EMPTY_AR };
  if (total > MAX_INVOICE_HALALAS) return { ok: false, error: STATEMENT_AMOUNT_TOO_BIG_AR };
  return { ok: true, totalHalalas: total, onBehalfHalalas: onBehalf };
}
