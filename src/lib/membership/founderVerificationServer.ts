/**
 * founderVerificationServer.ts — the server wiring of founderVerification.ts
 * (batch l7, decision 1): the service client, the platform Moyasar refund
 * (the admin refund route's own dependencies, refundCore.refundOrderWith with
 * confirm = true, acting as the admin who decided the verification), the
 * in-app notification and the admins' bell. Server-only.
 */

import "server-only";
import type { createServiceClient } from "@/lib/supabase/server";
import { getMoyasarConfig } from "@/lib/access-control";
import { automaticRefundReasonAr, REFUND_WAITS_REPLY } from "@/lib/admin/refundWaiting";
import { createMoyasarClient } from "@/lib/payments/moyasarClient";
import { REFUND_NOTICE_AR, refundOrderWith } from "@/lib/payments/refundCore";
import { recordNotification } from "@/lib/notify";
import { settleFounderSeatOnVerification, type FounderVerificationResult } from "./founderVerification.ts";

type Svc = Awaited<ReturnType<typeof createServiceClient>>;

/**
 * After the admin approved or rejected a LAWYER's verification: activates the
 * founder seat he paid for while pending, or refunds it in full (the super admin's
 * decision; any other member's leaves the refund waiting for him). Never throws;
 * 'none' for a lawyer without such a seat.
 */
export async function settleFounderSeatAfterDecision(
  admin: Svc,
  actorId: string,
  userId: string,
  decision: "approve" | "reject",
  /** Owner v9 ح٢١ (release 30): true when anyone but the super admin decided — nothing is refunded here, the order waits for him. */
  refundWaits = false,
  /** Owner v10: what the reviewer wrote when rejecting; it becomes the refund's reason. */
  rejectionReason: string | null = null,
): Promise<FounderVerificationResult> {
  return settleFounderSeatOnVerification(
    {
      admin,
      refund: (orderId) => {
        if (refundWaits) return Promise.resolve(REFUND_WAITS_REPLY);
        return refundOrderWith(
          {
            admin,
            gateway: async () => {
              const cfg = await getMoyasarConfig();
              return cfg.enabled ? createMoyasarClient(cfg) : null;
            },
            syncTier: async (uid, tier) => {
              await admin.auth.admin.updateUserById(uid, { user_metadata: { tier } });
            },
            notify: async (uid) =>
              recordNotification({ userId: uid, title: REFUND_NOTICE_AR.title, body: REFUND_NOTICE_AR.body, href: "/dashboard/billing" }),
          },
          orderId,
          actorId,
          true,
          { reason: automaticRefundReasonAr(decision, rejectionReason) },
        );
      },
      notify: (n) => recordNotification(n),
      notifyAdmins: async (n) => {
        const { error } = await admin.rpc("library_monitor_notify_admins", { p_title: n.title, p_body: n.body, p_href: n.href });
        if (error) throw new Error(`library_monitor_notify_admins ${error.code ?? "error"}`);
      },
    },
    userId,
    decision,
  );
}
