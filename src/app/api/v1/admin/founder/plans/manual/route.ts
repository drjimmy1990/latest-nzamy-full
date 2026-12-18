import { NextRequest, NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { STAFF_ONLY_AR } from "@/lib/auth/staffDecision";
import { createServiceClient } from "@/lib/supabase/server";
import { userIdByEmail } from "@/lib/library/monitorAdminServer";
import { recordNotification } from "@/lib/notify";
import { FOUNDER_PLAN_CAMPAIGNS } from "@/lib/membership/founderCampaigns";
import { manualAnswer, parseManualGrant, parseManualRevoke } from "@/lib/membership/founderPlansAdmin";

/**
 * /api/v1/admin/founder/plans/manual — release 30 (owner v9, 16 Dec 2026, file
 * 10 §5, acceptance 1): the emergency exception. The super admin alone gives
 * one client / company founder year without a payment (POST { campaign,
 * account, note }), or takes back a seat given this way (DELETE { seatId, note }).
 *
 * The database does it in one transaction (founder_manual_grant / _revoke,
 * 20270119_10): it checks the role again, takes a seat of the campaign, never
 * past its capacity, gives the plan year and writes the audit event with the
 * reason. Nothing is written from here.
 */

export const dynamic = "force-dynamic";

/** settings.write is not enough here: the owner names the super admin alone. */
const notSuperAdmin = () => NextResponse.json({ error: STAFF_ONLY_AR }, { status: 403 });

async function answer(call: PromiseLike<{ data: unknown; error: { code?: string } | null }>) {
  const { data, error } = await call;
  if (error) console.error("[admin/founder/plans/manual] rpc failed:", error.code);
  const mapped = manualAnswer(error ? null : data);
  return { ...mapped, response: NextResponse.json(mapped.status === 200 ? { message: mapped.message } : { error: mapped.message }, { status: mapped.status }) };
}

export async function POST(request: NextRequest) {
  try {
    const gate = await requireStaff("settings.write");
    if (!gate.ok) return gate.response;
    if (gate.role !== "super_admin") return notSuperAdmin();
    const parsed = parseManualGrant(await request.json().catch(() => null));
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const account = parsed.userId ? { ok: true as const, userId: parsed.userId } : await userIdByEmail(parsed.email ?? "");
    if (!account.ok) return NextResponse.json({ error: account.error }, { status: account.status });

    const service = await createServiceClient();
    const done = await answer(service.rpc("founder_manual_grant", {
      p_actor: gate.userId, p_user: account.userId, p_campaign: parsed.campaign, p_note: parsed.note,
    }));
    if (done.status === 200) {
      const status = FOUNDER_PLAN_CAMPAIGNS[parsed.campaign].statusAr;
      await recordNotification({
        userId: account.userId,
        title: `تم تفعيل باقتك وصفة «${status}»`,
        body: `فعّلت إدارة المنصة باقتك السنوية ومعها صفة «${status}» لمدة ١٢ شهراً.`,
        href: "/dashboard/billing",
      });
    }
    return done.response;
  } catch (err) {
    console.error("[admin/founder/plans/manual] POST unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "خطأ غير متوقع" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const gate = await requireStaff("settings.write");
    if (!gate.ok) return gate.response;
    if (gate.role !== "super_admin") return notSuperAdmin();
    const parsed = parseManualRevoke(await request.json().catch(() => null));
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const service = await createServiceClient();
    return (await answer(service.rpc("founder_manual_revoke", { p_actor: gate.userId, p_seat: parsed.seatId, p_note: parsed.note }))).response;
  } catch (err) {
    console.error("[admin/founder/plans/manual] DELETE unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "خطأ غير متوقع" }, { status: 500 });
  }
}
