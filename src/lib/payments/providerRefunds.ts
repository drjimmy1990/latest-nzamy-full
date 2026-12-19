/**
 * providerRefunds.ts — release 32 (owner v10, 19 Dec 2026, R30 Q21): the refunds made
 * on the payment provider's own dashboard. The platform only learns of them — an order
 * from the provider's notice (payment_webhook_events), a payment link from its sync —
 * so nobody was asked why. The payments page lists them with «السبب غير مسجّل» until
 * the super admin writes the reason, which is one audit row. Nothing else changes: the
 * money has already gone back, and no access is touched here.
 *
 * Relative imports, so `node --test` loads it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildAdminAuditRow } from "../auth/adminAuditRow.ts";
import { isMissingLinksObject } from "./paymentLinksCore.ts";
import { cleanOverrideReason } from "./refundEligibility.ts";

export const PROVIDER_REFUND_REASON_ACTION = "payment_refund_reason_recorded";
/** The latest notices and links read; an older one is in the provider's dashboard. */
const READ_LIMIT = 100;

export interface ProviderRefund {
  kind: "order" | "link";
  id: string;
  /** The order's item id, or the payment link's title. */
  item: string;
  total_halalas: number;
  receipt_number: string | null;
  live: boolean | null;
  /** When the platform learned of it. */
  at: string;
  reason: string | null;
}

interface OrderRow { id: string; item_id: string; status: string; total_halalas: number; receipt_number: string | null; live: boolean | null; moyasar_payment_id: string | null; metadata: { refund_job?: { state?: unknown } | null } | null }
interface LinkRow { id: string; title: string; total_halalas: number; receipt_number: string | null; mode: string; refunded_at: string | null }

/** Newest first; null when any part could not be read. */
export async function readProviderRefundsWith(admin: SupabaseClient): Promise<ProviderRefund[] | null> {
  const failed = (what: string, code?: string) => {
    console.error(`[payments/provider-refunds] reading ${what} failed:`, code ?? "no-code");
    return null;
  };
  const [events, links] = await Promise.all([
    admin.from("payment_webhook_events").select("payment_id,received_at").in("type", ["payment_refunded", "payment_voided"]).order("received_at", { ascending: false }).limit(READ_LIMIT),
    admin.from("admin_payment_links").select("id,title,total_halalas,receipt_number,mode,refunded_at").in("status", ["refunded", "voided"]).order("refunded_at", { ascending: false }).limit(READ_LIMIT),
  ]);
  if (events.error) return failed("the notices", events.error.code);
  if (links.error && !isMissingLinksObject(links.error.code)) return failed("the links", links.error.code);

  const seenAt = new Map<string, string>();
  for (const e of (events.data ?? []) as Array<{ payment_id: string | null; received_at: string }>) {
    if (e.payment_id && !seenAt.has(e.payment_id)) seenAt.set(e.payment_id, e.received_at);
  }
  const rows: ProviderRefund[] = [];
  if (seenAt.size) {
    const orders = await admin.from("payment_orders").select("id,item_id,status,total_halalas,receipt_number,live,moyasar_payment_id,metadata").in("moyasar_payment_id", [...seenAt.keys()]);
    if (orders.error) return failed("the orders", orders.error.code);
    for (const o of (orders.data ?? []) as OrderRow[]) {
      // a refund the platform itself ran carries its claim; one the provider had refused was released
      const job = o.metadata?.refund_job;
      if (o.status !== "paid" || (job && job.state !== "retryable")) continue;
      rows.push({ kind: "order", id: o.id, item: o.item_id, total_halalas: o.total_halalas, receipt_number: o.receipt_number, live: o.live, at: seenAt.get(o.moyasar_payment_id ?? "") ?? "", reason: null });
    }
  }
  for (const l of (links.error ? [] : links.data ?? []) as LinkRow[]) {
    rows.push({ kind: "link", id: l.id, item: l.title, total_halalas: l.total_halalas, receipt_number: l.receipt_number, live: l.mode === "live", at: l.refunded_at ?? "", reason: null });
  }
  if (rows.length === 0) return rows;

  const reasons = await admin.from("admin_audit_events").select("target_id,metadata").eq("action", PROVIDER_REFUND_REASON_ACTION).in("target_id", rows.map((r) => r.id));
  if (reasons.error) return failed("the reasons", reasons.error.code);
  for (const a of (reasons.data ?? []) as Array<{ target_id: string; metadata: { reason?: unknown } | null }>) {
    const row = rows.find((r) => r.id === a.target_id);
    if (row && typeof a.metadata?.reason === "string") row.reason = a.metadata.reason;
  }
  return rows.sort((a, b) => b.at.localeCompare(a.at));
}

/** The super admin writes why (once). The route's gate has checked the role. */
export async function recordProviderRefundReasonWith(
  admin: SupabaseClient,
  input: { id: string; actorId: string; reason: unknown },
): Promise<{ status: number; body: Record<string, unknown> }> {
  const reason = cleanOverrideReason(input.reason);
  if (!reason) return { status: 400, body: { error: "اكتب السبب في ١٠ أحرف على الأقل." } };
  const rows = await readProviderRefundsWith(admin);
  if (rows === null) return { status: 503, body: { error: "تعذّرت قراءة الاستردادات الآن. حاول بعد قليل." } };
  const row = rows.find((r) => r.id === input.id);
  if (!row) return { status: 404, body: { error: "لا يوجد استرداد من لوحة مزوّد الدفع بهذا الرقم. حدّث الصفحة." } };
  if (row.reason) return { status: 409, body: { error: "سُجّل سبب هذا الاسترداد من قبل. حدّث الصفحة." } };
  const { error } = await admin.from("admin_audit_events").insert(buildAdminAuditRow({
    actorId: input.actorId,
    action: PROVIDER_REFUND_REASON_ACTION,
    targetType: row.kind === "link" ? "admin_payment_link" : "payment_order",
    targetId: row.id,
    metadata: { reason, total_halalas: row.total_halalas, learned_at: row.at },
  }, null));
  if (error) {
    console.error("[payments/provider-refunds] recording the reason failed:", error.code ?? "no-code");
    return { status: 503, body: { error: "تعذّر حفظ السبب الآن. حاول بعد قليل." } };
  }
  return { status: 200, body: { recorded: true, reason } };
}
