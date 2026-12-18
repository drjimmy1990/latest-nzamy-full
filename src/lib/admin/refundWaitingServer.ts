/**
 * refundWaitingServer.ts — release 30, review M-2: the paid orders still HELD for a
 * licence that has since been refused, whose refund mark was never written (a
 * settlement that failed twice to write it, heldPlanActivation.ts /
 * founderVerification.ts). They would otherwise be on no list. The orders page
 * shows them with the others owed back, and the super admin's one click writes the
 * mark first, then refunds.
 *
 * «Refused» is decided by the rule fulfilment already uses: licenceHoldFor() ===
 * "review" for a plan (rejected or suspended, a firm's licence for a firm, his own
 * for a lawyer); a founder seat's lawyer licence rejected or suspended. A failed
 * read is null, never «nothing waits». Takes the service client; never throws.
 * Relative imports so node --test can run it (refundWaitingServer.test.ts).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveItem } from "../payments/catalog.ts";
import { licenceHoldFor } from "../payments/heldPlanActivation.ts";
import { HELD_REFUND_MARKS } from "./refundWaiting.ts";

type Svc = SupabaseClient;

export interface HeldOrderRow {
  id: string;
  user_id: string | null;
  kind: string;
  item_id: string;
  status: string;
  total_halalas: number;
  receipt_number: string | null;
  paid_at: string | null;
  live: boolean | null;
  metadata: Record<string, unknown> | null;
}

const COLUMNS = "id,user_id,kind,item_id,status,total_halalas,receipt_number,paid_at,live,metadata";
const LIMIT = 200;

/** Is this order held, unmarked, and its owner's licence refused? null when that cannot be read. */
export async function isRejectedHeldOrder(
  admin: Svc,
  order: { status?: unknown; kind?: unknown; item_id?: unknown; user_id?: unknown; metadata?: unknown },
): Promise<boolean | null> {
  try {
    const m = (typeof order.metadata === "object" && order.metadata !== null ? order.metadata : {}) as Record<string, unknown>;
    if (order.status !== "paid" || m.already_entitled === true || m.refund_job || typeof order.user_id !== "string") return false;
    if (order.kind === "plan" && m.licence_pending === true) {
      const item = typeof order.item_id === "string" ? resolveItem(order.item_id) : null;
      if (!item) return false;
      const hold = await licenceHoldFor(admin, order.user_id, item);
      return hold === null ? null : hold === "review";
    }
    if (order.kind === "membership" && m.founder === "pending_verification") {
      const { data, error } = await admin.from("lawyer_profiles").select("verification_status").eq("user_id", order.user_id).maybeSingle();
      if (error) {
        console.error("[admin/refund-waiting] reading the founder's licence failed:", error.code);
        return null;
      }
      const status = (data as { verification_status?: unknown } | null)?.verification_status;
      return status === "rejected" || status === "suspended";
    }
    return false;
  } catch (err) {
    console.error("[admin/refund-waiting] threw:", err instanceof Error ? err.name : "error");
    return null;
  }
}

/** Every such order, oldest payment first; null when any read failed. */
export async function rejectedHeldOrders(admin: Svc): Promise<HeldOrderRow[] | null> {
  try {
    const [plans, seats] = await Promise.all([
      admin.from("payment_orders").select(COLUMNS).eq("status", "paid").eq("kind", "plan").eq("metadata->>licence_pending", "true").order("paid_at", { ascending: true }).limit(LIMIT),
      admin.from("payment_orders").select(COLUMNS).eq("status", "paid").eq("kind", "membership").eq("metadata->>founder", "pending_verification").order("paid_at", { ascending: true }).limit(LIMIT),
    ]);
    if (plans.error || seats.error) {
      console.error("[admin/refund-waiting] reading the held orders failed:", (plans.error ?? seats.error)?.code);
      return null;
    }
    const rows = [...((plans.data ?? []) as HeldOrderRow[]), ...((seats.data ?? []) as HeldOrderRow[])];
    const out: HeldOrderRow[] = [];
    for (const row of rows) {
      const refused = await isRejectedHeldOrder(admin, row);
      if (refused === null) return null;
      if (refused) out.push(row);
    }
    return out;
  } catch (err) {
    console.error("[admin/refund-waiting] threw:", err instanceof Error ? err.name : "error");
    return null;
  }
}

/** The refund mark of a held order, retried once; true once written. */
export async function markHeldForRefund(admin: Svc, order: { id: string; kind?: unknown }): Promise<boolean> {
  const patch = order.kind === "membership" ? HELD_REFUND_MARKS.membership : HELD_REFUND_MARKS.plan;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { error } = await admin.rpc("merge_payment_order_metadata", { p_order: order.id, p_patch: patch });
      if (!error) return true;
      console.error("[admin/refund-waiting] writing the refund mark failed:", order.id, error.code);
    } catch {
      console.error("[admin/refund-waiting] writing the refund mark threw:", order.id);
    }
  }
  return false;
}
