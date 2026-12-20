import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { createServiceClient } from "@/lib/supabase/server";
import { riyadhFilterIso } from "@/lib/payments/adminOrderFilters";
import { waitingRefundRow } from "@/lib/admin/refundWaiting";
import { rejectedHeldOrders } from "@/lib/admin/refundWaitingServer";
import { readProviderRefundsWith } from "@/lib/payments/providerRefunds";

export async function GET(request: Request) {
  const gate = await requireStaff("payments.read");
  if (!gate.ok) return gate.response;
  const params = new URL(request.url).searchParams;
  try {
    const admin = await createServiceClient();
    let query = admin.from("payment_orders").select("id,user_id,merchant,source,item_id,kind,billing,status,total_halalas,refunded_halalas,receipt_number,created_at,paid_at,fulfilled_at,live,metadata").order("created_at", { ascending: false }).limit(100);
    const status = params.get("status");
    if (status) {
      if (!["created","initiated","paid","failed","refunded","voided","cancelled"].includes(status)) return NextResponse.json({ error: "الحالة غير صالحة" }, { status: 400 });
      query = query.eq("status",status);
    }
    const user = params.get("user");
    if (user && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user)) return NextResponse.json({ error: "معرّف المستخدم غير صالح" }, { status: 400 });
    if (user) query = query.eq("user_id",user);
    // datetime-local has no zone: read it as Riyadh time (+03:00).
    for (const [key,op] of [["from","gt"],["to","lt"]] as const) {
      const date = params.get(key);
      if (!date) continue;
      const iso = riyadhFilterIso(date);
      if (!iso) return NextResponse.json({ error: "التاريخ غير صالح" }, { status: 400 });
      query = op === "gt" ? query.gt("created_at",iso) : query.lt("created_at",iso);
    }
    const [orders, orphanEvents, owed, held, providerRefunds] = await Promise.all([
      query,
      admin.from("payment_webhook_events").select("event_id,type,payment_id,live,received_at,outcome").eq("outcome","no_order").order("received_at",{ ascending: false }).limit(50),
      // release 30 (owner v9 ح٢١): what a licence decision left for the super admin, whatever the filters and the last 100 rows show
      admin.from("payment_orders").select("id,item_id,kind,status,total_halalas,receipt_number,paid_at,live,metadata").eq("status", "paid").eq("metadata->>already_entitled", "true").order("paid_at", { ascending: true }).limit(300),
      // review M-2: held orders whose licence was refused without the refund mark
      rejectedHeldOrders(admin),
      // owner v10 (19 Dec 2026): refunds made on the provider's own dashboard, with or without their reason
      readProviderRefundsWith(admin),
    ]);
    if (orders.error || orphanEvents.error) return NextResponse.json({ error: "قائمة المدفوعات غير متاحة مؤقتاً" }, { status: 503 });
    // l7: each reversed order's credit note; a failed read (the SQL not run yet) leaves every number null
    const reversedIds = (orders.data ?? []).filter(o => o.status === "refunded" || o.status === "voided").map(o => o.id as string);
    const notes = new Map<string, string>();
    if (reversedIds.length) {
      const read = await admin.from("payment_credit_notes").select("order_id,number").in("order_id", reversedIds);
      for (const row of (read.error ? [] : read.data ?? []) as Array<{ order_id: string; number: string }>) notes.set(row.order_id, row.number);
    }
    const safeOrders = (orders.data ?? []).map(({ metadata, ...order }) => ({ ...order, credit_note_number: notes.get(order.id as string) ?? null, flags: { paid_unmatched: metadata?.paid_unmatched ?? null, already_entitled: metadata?.already_entitled === true, no_user: metadata?.no_user === true, coupon_reused: metadata?.coupon_reused === true, refund_pending: !!metadata?.refund_job && metadata.refund_job.state !== "done" } }));
    // a failed read says so on the page (null); it never looks like «nothing waits»
    if (owed.error) console.error("[admin/payments/orders] reading the waiting refunds failed:", owed.error.code ?? "no-code");
    const waitingRefunds = owed.error || held === null
      ? null
      : [
          ...(owed.data ?? []).flatMap(({ metadata, ...order }) => {
            // review L-2: a refund being settled stays here, without the button
            const row = waitingRefundRow({ status: order.status, metadata });
            return row ? [{ id: order.id, item_id: order.item_id, total_halalas: order.total_halalas, receipt_number: order.receipt_number, paid_at: order.paid_at, live: order.live, reason: row.reason, settling: row.settling }] : [];
          }),
          ...held.map((o) => ({ id: o.id, item_id: o.item_id, total_halalas: o.total_halalas, receipt_number: o.receipt_number, paid_at: o.paid_at, live: o.live, reason: "held_rejected" as const, settling: false })),
        ];
    return NextResponse.json({ orders: safeOrders, waitingRefunds, providerRefunds, orphanEvents: orphanEvents.data ?? [], canRefund: gate.role === "super_admin" }, { headers: { "Cache-Control": "private, no-store" } });
  } catch { return NextResponse.json({ error: "قائمة المدفوعات غير متاحة مؤقتاً" }, { status: 503 }); }
}
