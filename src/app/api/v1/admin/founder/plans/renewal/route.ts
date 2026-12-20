import { NextRequest, NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { STAFF_ONLY_AR } from "@/lib/auth/staffDecision";
import { createServiceClient } from "@/lib/supabase/server";
import { recordNotification } from "@/lib/notify";
import { BANK_RENEWAL_UNAVAILABLE_AR, bankRenewalAnswer, parseBankRenewal } from "@/lib/membership/founderBankRenewal";
import { FOUNDER_PLAN_CAMPAIGNS, isFounderPlanCampaignId } from "@/lib/membership/founderCampaigns";

/**
 * POST /api/v1/admin/founder/plans/renewal — release 33 track A (owner v10, 19
 * Dec 2026, R30 Q2): the super admin records a client / company founder's
 * yearly renewal that arrived by bank transfer.
 * Body: { seatId, amountSar, reference, transferDate, note?, confirmAmount? }.
 * An amount above the yearly price answers 409 with `confirmAmount: true` and the
 * price; the same body with confirmAmount true records it, marked as confirmed.
 *
 * founder_bank_renewal (20270122_10) does it in one transaction: it checks the
 * role again, the window, the price and the one-time reference, writes the
 * paid order and the next year, and the audit event. Nothing is written here.
 */

export const dynamic = "force-dynamic";

const reply = (status: number, message: string) =>
  NextResponse.json(status === 200 ? { message } : { error: message }, { status, headers: { "Cache-Control": "private, no-store" } });
const MISSING = new Set(["42883", "PGRST202"]);

export async function POST(request: NextRequest) {
  try {
    // money: subscriptions.write alone is not enough (it can be switched on for other roles)
    const gate = await requireStaff("subscriptions.write");
    if (!gate.ok) return gate.response;
    if (gate.role !== "super_admin") return reply(403, STAFF_ONLY_AR);
    const parsed = parseBankRenewal(await request.json().catch(() => null));
    if (!parsed.ok) return reply(400, parsed.error);

    const service = await createServiceClient();
    const { data: seat, error: seatError } = await service
      .from("founder_seats").select("user_id, campaign_id").eq("id", parsed.seatId).maybeSingle();
    if (seatError) {
      console.error("[admin/founder/plans/renewal] seat read failed:", seatError.code);
      return reply(503, "تعذّر قراءة مقعد المؤسس. لم يُسجَّل شيء، حاول مجددًا.");
    }
    if (!seat?.user_id || !isFounderPlanCampaignId(seat.campaign_id)) return reply(404, "لا يوجد مقعد مؤسس بهذا الرقم.");

    const { data, error } = await service.rpc("founder_bank_renewal", {
      p_actor: gate.userId,
      p_user: seat.user_id,
      p_amount_halalas: parsed.amountHalalas,
      p_reference: parsed.reference,
      p_transfer_date: parsed.transferDate,
      p_note: parsed.note,
      p_confirm_amount: parsed.confirmAmount,
    });
    if (error) {
      console.error("[admin/founder/plans/renewal] rpc failed:", error.code);
      return MISSING.has(error.code ?? "") ? reply(503, BANK_RENEWAL_UNAVAILABLE_AR) : reply(503, bankRenewalAnswer(null).message);
    }
    const done = (data ?? {}) as { state?: unknown; tier?: unknown };
    if (done.state === "recorded") {
      // as after any paid plan: the sign-in copy of the tier follows the row (the row is the truth)
      if (typeof done.tier === "string") {
        await service.auth.admin.updateUserById(seat.user_id, { user_metadata: { tier: done.tier } }).catch(() => undefined);
      }
      const status = FOUNDER_PLAN_CAMPAIGNS[seat.campaign_id].statusAr;
      await recordNotification({
        userId: seat.user_id,
        title: "سُجّل تجديد باقتك السنوية",
        body: `وصلنا تحويلك البنكي، وأُضيفت سنة إلى باقتك، وتستمر صفة «${status}». تجد الإيصال في صفحة الفواتير.`,
        href: "/dashboard/billing",
      });
    }
    const answer = bankRenewalAnswer(data);
    if (answer.confirmAmount) return NextResponse.json({ error: answer.message, confirmAmount: true }, { status: answer.status, headers: { "Cache-Control": "private, no-store" } });
    return reply(answer.status, answer.message);
  } catch (err) {
    console.error("[admin/founder/plans/renewal] POST unexpected:", err instanceof Error ? err.name : "error");
    return reply(500, "خطأ غير متوقع");
  }
}
