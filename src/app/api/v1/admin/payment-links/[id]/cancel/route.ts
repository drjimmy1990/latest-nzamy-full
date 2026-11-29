import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { createServiceClient } from "@/lib/supabase/server";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { LINKS_UNAVAILABLE_AR, cancelPaymentLinkWith } from "@/lib/payments/paymentLinksCore";
import { paymentLinkDeps } from "@/lib/payments/paymentLinksServer";
import { superAdminOnlyRefusal } from "@/lib/payments/paymentLinksGate";

/**
 * POST /api/v1/admin/payment-links/[id]/cancel — «إلغاء الرابط» (L20-08).
 * Re-fetches the invoice first (a payer may just have paid: then the link is
 * marked paid and this answers 409 «لا يمكن إلغاء رابط مدفوع»), then
 * PUT /v1/invoices/{id}/cancel; the link becomes 'canceled' only when Moyasar
 * answers canceled. Super admin only; one audit row per cancel.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const gate = await requireStaff("payments.refund");
  if (!gate.ok) return gate.response;
  const refused = superAdminOnlyRefusal(gate.role);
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
      });
    }
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: LINKS_UNAVAILABLE_AR }, { status: 503 });
  }
}
