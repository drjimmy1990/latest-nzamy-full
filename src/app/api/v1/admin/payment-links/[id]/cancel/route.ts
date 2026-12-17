import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { createServiceClient } from "@/lib/supabase/server";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { LINKS_UNAVAILABLE_AR, cancelPaymentLinkWith } from "@/lib/payments/paymentLinksCore";
import { paymentLinkDeps } from "@/lib/payments/paymentLinksServer";
import { paymentLinksRoleRefusal } from "@/lib/payments/paymentLinksGate";
import { notifySuperAdminsOfPartnerAction } from "@/lib/auth/partnerOpsNotice";

/**
 * POST /api/v1/admin/payment-links/[id]/cancel — «إلغاء الرابط» (L20-08).
 * Re-fetches the invoice first (a payer may just have paid: then the link is
 * marked paid and this answers 409 «لا يمكن إلغاء رابط مدفوع»), then
 * PUT /v1/invoices/{id}/cancel; the link becomes 'canceled' only when Moyasar
 * answers canceled. Super admin or partner_ops (l21); one audit row per
 * cancel, and a cancel by partner_ops notifies the super admins (TC-18).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const gate = await requireStaff("payment_links.write");
  if (!gate.ok) return gate.response;
  const refused = paymentLinksRoleRefusal(gate.access);
  if (refused) return NextResponse.json(refused.body, { status: refused.status });
  const { id } = await context.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "الرابط غير موجود" }, { status: 404 });
  try {
    const admin = await createServiceClient();
    const result = await cancelPaymentLinkWith(paymentLinkDeps(admin), id, gate.userId);
    if (result.canceled) {
      await logAdminAction({
        actorId: gate.userId,
        action: "payment_link_canceled",
        targetType: "admin_payment_link",
        targetId: id,
        after: { status: "canceled" },
        metadata: { staff_role: gate.role },
      });
      const canceled = result.body.link as { reference_code?: string; total_halalas?: number } | undefined;
      await notifySuperAdminsOfPartnerAction(gate.role, {
        kind: "payment_link_canceled",
        referenceCode: canceled?.reference_code ?? null,
        totalHalalas: typeof canceled?.total_halalas === "number" ? canceled.total_halalas : null,
      });
    }
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: LINKS_UNAVAILABLE_AR }, { status: 503 });
  }
}
