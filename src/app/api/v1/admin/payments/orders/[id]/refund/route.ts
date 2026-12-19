import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { getMoyasarConfig } from "@/lib/access-control";
import { createServiceClient } from "@/lib/supabase/server";
import { createMoyasarClient } from "@/lib/payments/moyasarClient";
import { REFUND_NOTICE_AR, refundOrderWith } from "@/lib/payments/refundCore";
import { recordNotification } from "@/lib/notify";
import { notifySuperAdminsOfPartnerAction } from "@/lib/auth/partnerOpsNotice";
import { notifiesSuperAdmins } from "@/lib/auth/partnerOpsNoticeText";
import { waitingRefundReason, waitingRefundRow } from "@/lib/admin/refundWaiting";
import { isRejectedHeldOrder, markHeldForRefund } from "@/lib/admin/refundWaitingServer";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const gate = await requireStaff("payments.refund");
  if (!gate.ok) return gate.response;
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "طلب الاسترداد غير صالح" }, { status: 400 }); }
  if (!body || typeof body !== "object" || typeof (body as { confirm?: unknown }).confirm !== "boolean") return NextResponse.json({ error: "يلزم تأكيد طلب الاسترداد" }, { status: 400 });
  const { id } = await context.params;
  try {
    const admin = await createServiceClient();
    // release 30: the one-click button of a refund a licence decision left waiting.
    // The order must still be waiting — the licence may have been approved since.
    if ((body as { waiting?: unknown }).waiting === true) {
      const changed = () => NextResponse.json({ error: "تغيّرت حالة هذه العملية ولم تعد بانتظار الاسترداد. حدّث الصفحة." }, { status: 409 });
      const { data, error } = await admin.from("payment_orders").select("id,status,kind,item_id,user_id,metadata").eq("id", id).maybeSingle();
      if (error) return NextResponse.json({ error: "الاسترداد غير متاح مؤقتاً" }, { status: 503 });
      // review L-2: a refund being settled is never started again from here
      if (!data || waitingRefundRow(data)?.settling) return changed();
      if (waitingRefundReason(data) === null) {
        // review M-2: a held order whose licence was refused without the mark: checked again, marked, then refunded
        const held = await isRejectedHeldOrder(admin, data);
        if (held === null) return NextResponse.json({ error: "الاسترداد غير متاح مؤقتاً" }, { status: 503 });
        if (!held) return changed();
        if (!(await markHeldForRefund(admin, data))) {
          return NextResponse.json({ error: "تعذّر تسجيل علامة الاسترداد على الطلب، فلم يُرد شيء. أعد المحاولة بعد قليل." }, { status: 503 });
        }
      }
    }
    const result = await refundOrderWith({ admin,
      gateway: async () => { const cfg = await getMoyasarConfig(); return cfg.enabled ? createMoyasarClient(cfg) : null; },
      syncTier: async (userId, tier) => { await admin.auth.admin.updateUserById(userId, { user_metadata: { tier } }); },
      notify: async userId => recordNotification({ userId, title: REFUND_NOTICE_AR.title, body: REFUND_NOTICE_AR.body, href: "/dashboard/billing" }),
    }, id, gate.userId, (body as { confirm: boolean }).confirm, {
      // l7 decision 10: an ineligible refund is logged as an exception. Owner v10
      // (19 Dec 2026): every refund, the one-click waiting one included, needs a
      // typed, audited reason («overrideReason»: a page opened before that).
      enforceEligibility: true,
      reason: (body as { reason?: unknown; overrideReason?: unknown }).reason ?? (body as { overrideReason?: unknown }).overrideReason,
      // l21 (owner file 01 §2–§3): partner_ops refunds are monitored — a typed
      // reason, audited before money moves; the super admins are notified.
      ...(notifiesSuperAdmins(gate.role)
        ? { monitored: { role: gate.role, reason: (body as { reason?: unknown; overrideReason?: unknown }).reason ?? (body as { overrideReason?: unknown }).overrideReason } }
        : {}),
    });
    const done = result.body as { refunded?: unknown };
    if (result.status === 200 && done.refunded === true && notifiesSuperAdmins(gate.role)) {
      const raw = (body as { reason?: unknown; overrideReason?: unknown }).reason ?? (body as { overrideReason?: unknown }).overrideReason;
      await notifySuperAdminsOfPartnerAction(gate.role, {
        kind: "refund",
        orderId: id,
        totalHalalas: null,
        reason: typeof raw === "string" ? raw : "",
      });
    }
    // finish_payment_refund records the audit in the same transaction as
    // reversal; no best-effort audit can be lost after money has moved.
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  } catch { return NextResponse.json({ error: "الاسترداد غير متاح مؤقتاً" }, { status: 503 }); }
}
