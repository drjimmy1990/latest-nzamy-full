/**
 * partnerOpsNotice.ts — tells the super admins when the executive partner
 * (partner_ops) creates or cancels a payment link or refunds a payment
 * (owner package v4.5, file 01 §2–§3, TC-18). The audit row is written by
 * the route (logAdminAction) or, for a refund, by refundCore before money
 * moves and by finish_payment_refund after; this is the owner's notice.
 *
 * Server only. Never throws and never changes the route's answer: a notice
 * that fails is logged. A role other than partner_ops sends nothing.
 */
import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { recordNotification } from "@/lib/notify";
import { notifiesSuperAdmins, partnerMoneyNotice, type PartnerMoneyAction } from "@/lib/auth/partnerOpsNoticeText";

type ServiceClient = Awaited<ReturnType<typeof createServiceClient>>;

/** Super admins who are still admins (a demoted admin's leftover row is skipped). At most 20. */
async function superAdminIds(admin: ServiceClient): Promise<string[]> {
  const { data, error } = await admin.from("platform_staff").select("user_id").eq("staff_role", "super_admin").limit(20);
  if (error) return [];
  const ids = ((data ?? []) as Array<{ user_id?: unknown }>)
    .map((r) => r.user_id)
    .filter((id): id is string => typeof id === "string");
  if (ids.length === 0) return [];
  const { data: admins, error: profileError } = await admin.from("profiles").select("id").in("id", ids).eq("user_type", "admin");
  if (profileError) return [];
  return ((admins ?? []) as Array<{ id?: unknown }>).map((r) => r.id).filter((id): id is string => typeof id === "string");
}

export async function notifySuperAdminsOfPartnerAction(role: unknown, action: PartnerMoneyAction): Promise<void> {
  if (!notifiesSuperAdmins(role)) return;
  try {
    const admin = await createServiceClient();
    const ids = await superAdminIds(admin);
    if (ids.length === 0) {
      console.error("[partnerOps] no super admin to notify of", action.kind);
      return;
    }
    const notice = partnerMoneyNotice(action);
    await Promise.all(ids.map((userId) => recordNotification({ userId, ...notice })));
  } catch (err) {
    console.error("[partnerOps] notifying the super admins failed:", action.kind, err instanceof Error ? err.message : err);
  }
}
