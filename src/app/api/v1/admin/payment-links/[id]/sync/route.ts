import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { createServiceClient } from "@/lib/supabase/server";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { LINKS_UNAVAILABLE_AR, syncPaymentLinkWith } from "@/lib/payments/paymentLinksCore";
import { paymentLinkDeps } from "@/lib/payments/paymentLinksServer";
import { paymentLinksRoleRefusal } from "@/lib/payments/paymentLinksGate";

/**
 * POST /api/v1/admin/payment-links/[id]/sync — «تحديث الحالة من ميسّر»
 * (L20-08): GET /v1/invoices/{id} with the secret key, then the SQL apply
 * (paid only on matching amount/currency/mode, the receipt number once).
 * Super admin or partner_ops (l21). An audit row when the status changed.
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
    const result = await syncPaymentLinkWith(paymentLinkDeps(admin), id, gate.userId);
    if (result.changed) {
      const link = result.body.link as { status?: string; receipt_number?: string | null } | undefined;
      await logAdminAction({
        actorId: gate.userId,
        action: "payment_link_synced",
        targetType: "admin_payment_link",
        targetId: id,
        after: { status: link?.status ?? null, receipt_number: link?.receipt_number ?? null },
      });
    }
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: LINKS_UNAVAILABLE_AR }, { status: 503 });
  }
}
