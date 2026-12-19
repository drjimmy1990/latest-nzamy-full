/**
 * refundCredit.ts — release 32 (owner v10, 19 Dec 2026): a refund never pays back days
 * that were already credited.
 *
 * When a plan is upgraded, the unused days of the plan it replaces come off the new
 * order's price (upgradeProration.ts), and the new order names each order it credited:
 * metadata.proration.from[] = { order_id, credit_halalas (before VAT), … }. Refunding
 * the old order in full would hand those days back a second time, in money. So what
 * may still be refunded of it is at most: paid − already refunded − credited.
 *
 * Like with like: the credit is taken before VAT and a refund includes it, so the
 * credit is raised by the old order's own total ÷ net (1.15 when it held VAT, 1 when
 * it did not), rounded up.
 *
 * An upgrade still being paid (a checkout lives an hour) holds the refund: its price
 * has already taken the days off, and nothing re-reads them when the payment lands.
 * A later order counts while it is `paid`. Once it is refunded or voided itself, the
 * database has put the old plan's days back (finish_payment_refund), and the credit is
 * gone with it. A failed read, or a credit that is not a whole number, is never «no
 * credit». Relative imports, so `node --test` loads it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { billingItemAr } from "./billingView.ts";
import { formatHalalas } from "./catalog.ts";
import { SUPERSEDE_WINDOW_MS } from "./checkoutRules.ts";

export interface CreditedOrder { id: string; user_id: string | null; net_halalas: number; total_halalas: number; refunded_halalas?: number | null }
export interface RefundCredit {
  /** Credited on later orders, with VAT at this order's own rate. */
  creditHalalas: number;
  /** What may still be refunded of this order, with VAT. */
  maxRefundHalalas: number;
  takenBy: Array<{ id: string; item_id: string; receipt_number: string | null }>;
}
const isHalalas = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;

interface LaterRow { id: string; item_id: string; receipt_number: string | null; status: string; created_at: string | null; metadata: { proration?: { from?: unknown } } | null }
export type RefundCreditRead = { ok: true; credit: RefundCredit | null } | { ok: false; reason: "unread" | "open_upgrade" };

/** What later paid orders credited of `order`; `credit` null when none did. */
export async function readRefundCreditWith(admin: SupabaseClient, order: CreditedOrder, now: Date = new Date()): Promise<RefundCreditRead> {
  const unread = { ok: false, reason: "unread" } as const;
  let query = admin.from("payment_orders").select("id,item_id,receipt_number,status,created_at,metadata").in("status", ["paid", "created", "initiated"]).contains("metadata", { proration: { from: [{ order_id: order.id }] } });
  if (order.user_id) query = query.eq("user_id", order.user_id);
  const { data, error } = await query;
  if (error) {
    console.error("[refund] reading the later orders that credited this one failed:", order.id, error.code ?? "no-code");
    return unread;
  }
  const takenBy: RefundCredit["takenBy"] = [];
  let net = 0;
  for (const row of (data ?? []) as LaterRow[]) {
    if (row.status !== "paid") {
      // an unreadable date is treated as fresh
      if (now.getTime() - Date.parse(row.created_at ?? "") >= SUPERSEDE_WINDOW_MS) continue;
      return { ok: false, reason: "open_upgrade" };
    }
    const from = row.metadata?.proration?.from;
    const parts = (Array.isArray(from) ? from : []).filter((p) => p?.order_id === order.id) as Array<{ credit_halalas?: unknown }>;
    for (const p of parts) {
      if (!isHalalas(p.credit_halalas)) {
        console.error("[refund] a credit on a later order could not be read:", order.id, row.id);
        return unread;
      }
      net += p.credit_halalas;
    }
    if (parts.length) takenBy.push({ id: row.id, item_id: row.item_id, receipt_number: row.receipt_number });
  }
  if (net === 0) return { ok: true, credit: null };
  if (!isHalalas(order.net_halalas) || order.net_halalas === 0 || !isHalalas(order.total_halalas)) return unread;
  const creditHalalas = Math.min(order.total_halalas, Math.ceil((net * order.total_halalas) / order.net_halalas));
  const refunded = isHalalas(order.refunded_halalas) ? order.refunded_halalas : 0;
  return { ok: true, credit: { creditHalalas, maxRefundHalalas: Math.max(0, order.total_halalas - refunded - creditHalalas), takenBy } };
}

/** The one line the administrator reads instead of a refund button. */
export function refundCreditLineAr(credit: RefundCredit): string {
  const by = credit.takenBy.map((o) => `«${billingItemAr(o.item_id)}» ${o.receipt_number ?? o.id}`).join("، ");
  const left = credit.maxRefundHalalas > 0
    ? `أقصى ما يُرد عنها ${formatHalalas(credit.maxRefundHalalas)} شاملة الضريبة، والمنصة ترد العملية كاملة فقط، فيُرد هذا الجزء من لوحة مزوّد الدفع.`
    : "فلم يبقَ منها ما يُرد.";
  return `احتُسب من هذه العملية ${formatHalalas(credit.creditHalalas)} شاملة الضريبة أيامًا لم تُستخدم، خُصمت من سعر العملية اللاحقة ${by}. ${left}`;
}
export const REFUND_OPEN_UPGRADE_AR = "لصاحب العملية ترقية لم يكتمل دفعها بعد، وقد خصم سعرها أيامًا من هذه العملية، فلم يُرد شيء. أعد المحاولة بعد ساعة، أو بعد اكتمال الدفع.";
export const REFUND_CREDIT_UNREAD_AR = "تعذّر التحقق من الأيام التي خُصمت من عمليات لاحقة، فلا يُقترح مبلغ للاسترداد ولم يُرد شيء. أعد المحاولة بعد قليل.";
