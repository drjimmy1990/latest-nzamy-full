/**
 * _caseFee.ts — «مدفوع» on the client's case file (profile audit 2026-12-10,
 * C-11).
 *
 * Only a payment whose own status is `paid` counts. A completed request is
 * not a paid one: free intake is stored `not_required`, so counting the
 * request's completion printed a sum the client never paid.
 *
 * Pure and free of "@/" imports so `node --test` can load it.
 */
export function paidAmountOf(payment: { amount?: unknown; status?: unknown } | null | undefined): number {
  if (!payment || payment.status !== "paid") return 0;
  const amount = Number(payment.amount ?? 0);
  return Number.isFinite(amount) ? amount : 0;
}
