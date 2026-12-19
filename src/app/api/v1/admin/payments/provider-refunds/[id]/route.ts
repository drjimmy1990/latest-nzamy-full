import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { createServiceClient } from "@/lib/supabase/server";
import { recordProviderRefundReasonWith } from "@/lib/payments/providerRefunds";

/**
 * POST /api/v1/admin/payments/provider-refunds/[id] { reason } — release 32 (owner
 * v10, 19 Dec 2026): why a refund made on the payment provider's own dashboard was
 * made. [id] is the payment order's or the payment link's. The super admin only; the
 * reason is one audit row, written by the function itself, and nothing else changes.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const gate = await requireStaff("payments.refund");
  if (!gate.ok) return gate.response;
  const body = (await request.json().catch(() => null)) as { reason?: unknown } | null;
  const { id } = await context.params;
  try {
    const admin = await createServiceClient();
    const result = await recordProviderRefundReasonWith(admin, { id, actorId: gate.userId, reason: body?.reason });
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "تعذّر حفظ السبب الآن. حاول بعد قليل." }, { status: 503 });
  }
}
