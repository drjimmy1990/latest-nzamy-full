/**
 * orderDiscount.ts — a paid order's discount, for its invoice / receipt
 * (L-09, owner package 12-10; his answer in v3 12-11: hide the discount line
 * when there is no discount, without touching a real discount's data).
 *
 * checkoutCore keeps the discount the order was priced with in its
 * metadata: `coupon` {id, code, discount_halalas, list_net_halalas},
 * `founder_discount` {pct, discount_halalas, list_net_halalas} or a yearly
 * subscriber's `annual_discount` {plan_id, pct, discount_halalas,
 * list_net_halalas} (owner v9, 16 Dec 2026) — never two of them.
 * The receipt pages read only those keys (beside the card digits) and
 * this copies only the code and the whole halalas — never the coupon id.
 *
 * Printed only when it adds up: list − discount must be the order's own net
 * (an upgrade credit or anything else that also came off → no discount
 * shown, never a guessed figure). VAT, the total and the ZATCA payload are
 * the order's and receiptView's, untouched.
 *
 * Pure: relative imports only, so `node --test` loads it.
 */
import { normalizeCouponCode } from "./couponRules.ts";
import { ANNUAL_TOPUP_DISCOUNT_LABEL_AR } from "./annualTopupDiscount.ts";
import { FOUNDER_DISCOUNT_LABEL_AR } from "./founderDiscount.ts";

export interface OrderDiscount {
  kind: "coupon" | "founder" | "annual";
  /** The coupon's code as the page prints it; null for a discount without a code or a code it would not print. */
  code: string | null;
  /** The net before the discount (halalas). */
  listNetHalalas: number;
  /** The discount itself (halalas, > 0). */
  discountHalalas: number;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const whole = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null);

/** A discount that adds up to `netHalalas`, or null. */
export function checkedOrderDiscount(d: OrderDiscount | null | undefined, netHalalas: number): OrderDiscount | null {
  if (!d || (d.kind !== "coupon" && d.kind !== "founder" && d.kind !== "annual")) return null;
  const list = whole(d.listNetHalalas);
  const discount = whole(d.discountHalalas);
  const net = whole(netHalalas);
  if (list === null || discount === null || net === null || discount <= 0 || list - discount !== net) return null;
  return d;
}

function read(kind: OrderDiscount["kind"], raw: unknown, netHalalas: number): OrderDiscount | null {
  if (!isRecord(raw)) return null;
  const listNetHalalas = whole(raw.list_net_halalas);
  const discountHalalas = whole(raw.discount_halalas);
  if (listNetHalalas === null || discountHalalas === null) return null;
  return checkedOrderDiscount(
    { kind, code: kind === "coupon" ? normalizeCouponCode(raw.code) : null, listNetHalalas, discountHalalas },
    netHalalas,
  );
}

/** The order's discount from its metadata's `coupon` / `founder_discount` / `annual_discount` (the receipt's masked read), or null. */
export function orderDiscountFromMetadata(meta: unknown, netHalalas: number): OrderDiscount | null {
  if (!isRecord(meta)) return null;
  return (
    read("coupon", meta.coupon, netHalalas) ??
    read("founder", meta.founder_discount, netHalalas) ??
    read("annual", meta.annual_discount, netHalalas)
  );
}

/** The discount line's label on the invoice. */
export function orderDiscountLabelAr(d: OrderDiscount): string {
  if (d.kind === "founder") return FOUNDER_DISCOUNT_LABEL_AR;
  if (d.kind === "annual") return ANNUAL_TOPUP_DISCOUNT_LABEL_AR;
  return d.code ? `خصم الكود ${d.code}` : "خصم الكود";
}
