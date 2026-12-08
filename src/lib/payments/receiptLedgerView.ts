/**
 * receiptLedgerView.ts — the Arabic labels and links of the receipts list on
 * the admin orders page (owner package 2026-12-07 §١ item 8; the list itself
 * is receiptLedger.ts).
 *
 * Pure: relative imports only, so `node --test` loads it (receiptLedgerView.test.ts).
 */
import { billingItemAr, orderStatusAr } from "./billingView.ts";
import { freeActivationItemAr } from "./freeActivationView.ts";
import { PAYMENT_LINK_STATUS_AR } from "./paymentLinks.ts";
import type { ReceiptEntry, ReceiptSource } from "./receiptLedger.ts";

export const RECEIPT_SOURCE_AR: Readonly<Record<ReceiptSource, string>> = Object.freeze({
  order: "دفع إلكتروني",
  free_activation: "تفعيل مجاني بكوبون",
  payment_link: "رابط دفع",
});

const FREE_STATUS_AR: Readonly<Record<string, string>> = Object.freeze({
  opened: "قيد التفعيل",
  granted: "مُنح",
  void: "أُلغي (احتُفظ برقمه)",
});

export interface ReceiptRowView {
  itemAr: string;
  /** A second line (the code of a free activation), or null. */
  detailAr: string | null;
  statusAr: string;
  /** Where the admin opens the document, or null when there is no admin page for it. */
  href: string | null;
  /** A test-mode payment. */
  test: boolean;
}

export function receiptRowView(entry: ReceiptEntry): ReceiptRowView {
  const test = entry.live === false;
  if (entry.source === "order") {
    const invoice = entry.status === "paid" || entry.status === "refunded";
    return {
      itemAr: billingItemAr(entry.label),
      detailAr: null,
      statusAr: orderStatusAr(entry.status),
      href: invoice ? `/dashboard/admin/subscriptions/orders/${entry.id}/invoice` : null,
      test,
    };
  }
  if (entry.source === "free_activation") {
    return {
      itemAr: entry.freeItem ? freeActivationItemAr(entry.freeItem) : `تفعيل بكود ${entry.label}`,
      detailAr: entry.freeItem ? `كود ${entry.label}` : null,
      statusAr: Object.hasOwn(FREE_STATUS_AR, entry.status) ? FREE_STATUS_AR[entry.status] : "غير معروف",
      href: null,
      test,
    };
  }
  if (entry.redacted) {
    return {
      itemAr: RECEIPT_SOURCE_AR.payment_link,
      detailAr: "تفاصيله لمن يدير روابط الدفع",
      statusAr: Object.hasOwn(PAYMENT_LINK_STATUS_AR, entry.status)
        ? PAYMENT_LINK_STATUS_AR[entry.status as keyof typeof PAYMENT_LINK_STATUS_AR]
        : "غير معروف",
      href: null,
      test,
    };
  }
  return {
    itemAr: entry.label,
    detailAr: null,
    statusAr: Object.hasOwn(PAYMENT_LINK_STATUS_AR, entry.status)
      ? PAYMENT_LINK_STATUS_AR[entry.status as keyof typeof PAYMENT_LINK_STATUS_AR]
      : "غير معروف",
    href: "/dashboard/admin/payment-links",
    test,
  };
}

const ARABIC = "٠١٢٣٤٥٦٧٨٩";
const seqAr = (n: number) => String(n).padStart(6, "0").replace(/[0-9]/g, (d) => ARABIC[Number(d)]);

/** «الرقم ٠٠٠٠٠٧ لم يُصدر به إيصال» — the sequence moved on without a receipt; no cause is claimed. */
export function gapLabelAr(fromSeq: number, toSeq: number): string {
  return fromSeq === toSeq
    ? `الرقم ${seqAr(fromSeq)} لم يُصدر به إيصال`
    : `الأرقام ${seqAr(fromSeq)}–${seqAr(toSeq)} لم يُصدر بها إيصال`;
}
