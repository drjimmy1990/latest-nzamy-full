/**
 * invoiceSeller.ts — review note S1-d: the seller printed on a platform tax
 * invoice (name, CR, VAT number, address, and the ZATCA QR built from them)
 * is the one it was issued with.
 *
 * 20270106_20 writes payment_orders.metadata.seller_snapshot = {company,
 * taken_at} when claim_payment_order numbers the invoice, and keeps it as
 * written afterwards. The fallback to today's billing_company is keyed on the
 * snapshot being ABSENT (an invoice issued before that file) — never on the
 * snapshot being incomplete: `company: null` or a company without its VAT
 * number is what the invoice was issued with, and a company completed later
 * must not turn that receipt into a tax invoice with a QR.
 *
 * Pure, no imports: `node --test` loads it (invoiceSeller.test.ts).
 */

/** The seller of an invoice: its issue-time snapshot when it has one, else today's settings. */
export function sellerAtIssue(snapshot: unknown, current: unknown): unknown {
  if (snapshot !== null && typeof snapshot === "object" && !Array.isArray(snapshot) && Object.hasOwn(snapshot, "company")) {
    return (snapshot as { company: unknown }).company ?? null;
  }
  return current;
}
