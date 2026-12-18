import { NextRequest, NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { staffMaySee } from "@/lib/auth/adminNavAccess";
import { createServiceClient } from "@/lib/supabase/server";
import { peopleFor } from "@/lib/library/monitorAdminServer";
import { founderCapacityLiteralIssue } from "@/lib/pricing/campaigns";
import { founderCapacityFloorIssue } from "@/lib/membership/founderAdmin";
import { FOUNDER_PLAN_CAMPAIGNS, FOUNDER_PLAN_CAMPAIGN_IDS } from "@/lib/membership/founderCampaigns";
import { readFounderPlanSeats } from "@/lib/membership/founderPlanSale";
import {
  founderPlanRefundOrders,
  founderPlanSettingIssue,
  mergeFounderPlanSetting,
  parseFounderPlanPatch,
  type FounderPlanMemberDto,
  type FounderPlanOrderRow,
} from "@/lib/membership/founderPlansAdmin";

/**
 * /api/v1/admin/founder/plans — release 30 (owner v9, 16 Dec 2026, file 10):
 * the client and the company founder campaigns on «حملة المؤسس».
 *
 * GET   any staff role (requireStaff("read"), as the overview): each campaign's
 *       seats from founder_plan_seats(), its founders and the paid orders that
 *       gave nothing and wait for a refund. `canManage` / `superAdmin` only
 *       hide buttons; the writes are gated on their own.
 * PATCH settings.write: { campaign, salePaused?, capacity?, startsOn?, endsOn? }
 *       merged into that campaign's own platform_settings row, checked as the
 *       database reads it, the seats never below those already taken, audited.
 *       The lawyer's campaign keeps PATCH /api/v1/admin/founder/sale.
 */

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };
const MIGRATION_MISSING_AR = "باقتا العميل المؤسس والشركة المؤسسة غير مفعّلتين في قاعدة البيانات بعد، والبيع مغلق.";
/** 496 + 9 seats, and room. */
const ROWS = 1000;
/** peopleFor breaks past ~396 ids a call. */
const ID_CHUNK = 300;

type SeatRow = { id: string; campaign_id: string; user_id: string; order_id: string | null; status: string; activated_at: string | null; ends_at: string | null };

export async function GET() {
  try {
    const gate = await requireStaff("read");
    if (!gate.ok) return gate.response;
    const rights = { canManage: staffMaySee(gate.access, "settings.write"), superAdmin: gate.role === "super_admin" };

    const service = await createServiceClient();
    const read = await readFounderPlanSeats(service);
    if (!read.ok) {
      return read.missing
        ? NextResponse.json({ migrationMissing: true, message: MIGRATION_MISSING_AR, ...rights }, { headers: NO_STORE })
        : NextResponse.json({ error: "تعذّر تحميل مقاعد الباقتين." }, { status: 503, headers: NO_STORE });
    }

    const [seats, orders] = await Promise.all([
      service.from("founder_seats").select("id, campaign_id, user_id, order_id, status, activated_at, ends_at")
        .in("campaign_id", [...FOUNDER_PLAN_CAMPAIGN_IDS]).in("status", ["active", "lapsed"])
        .order("activated_at", { ascending: false }).limit(ROWS),
      service.from("payment_orders").select("id, user_id, item_id, status, total_halalas, receipt_number, paid_at, live, metadata")
        .in("item_id", [...FOUNDER_PLAN_CAMPAIGN_IDS]).eq("status", "paid").eq("metadata->>already_entitled", "true")
        .order("paid_at", { ascending: false }).limit(200),
    ]);
    const error = seats.error ?? orders.error;
    if (error) {
      console.error("[admin/founder/plans] query failed:", error.code);
      return NextResponse.json({ error: "تعذّر تحميل المؤسسين وعمليات الاسترداد." }, { status: 503, headers: NO_STORE });
    }

    const rows = (seats.data ?? []) as SeatRow[];
    const orderRows = (orders.data ?? []) as FounderPlanOrderRow[];
    const ids = [...new Set([...rows.map((s) => s.user_id), ...orderRows.map((o) => o.user_id ?? "")].filter(Boolean))];
    const people = new Map<string, { name: string | null; email: string | null }>();
    for (let i = 0; i < ids.length; i += ID_CHUNK) {
      for (const [id, p] of await peopleFor(ids.slice(i, i + ID_CHUNK))) people.set(id, { name: p.name, email: p.email });
    }
    const members = rows.map((s) => ({
      seatId: s.id,
      campaignId: s.campaign_id,
      name: people.get(s.user_id)?.name ?? null,
      email: people.get(s.user_id)?.email ?? null,
      status: s.status,
      activatedAt: s.activated_at,
      endsAt: s.ends_at,
      manual: s.order_id === null,
    })) as FounderPlanMemberDto[];

    return NextResponse.json(
      { migrationMissing: false, seats: read.seats, members, refundOrders: founderPlanRefundOrders(orderRows, people), ...rights },
      { headers: NO_STORE },
    );
  } catch (err) {
    console.error("[admin/founder/plans] GET unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "خطأ غير متوقع" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const gate = await requireStaff("settings.write");
    if (!gate.ok) return gate.response;

    let raw: string;
    let body: unknown;
    try {
      raw = await request.text();
      body = JSON.parse(raw);
    } catch {
      return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
    }
    // the SQL reads only a digits-only number: 9.0 would close the sale
    const literal = founderCapacityLiteralIssue(raw);
    if (literal) return NextResponse.json({ error: literal }, { status: 400 });
    const parsed = parseFounderPlanPatch(body);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const { campaign, patch } = parsed;
    const key = FOUNDER_PLAN_CAMPAIGNS[campaign].settingKey;

    const service = await createServiceClient();
    // a failed read refuses the write: merging into nothing would wipe the dates
    const { data: stored, error: storedError } = await service.from("platform_settings").select("value").eq("key", key).maybeSingle();
    if (storedError) {
      console.error("[admin/founder/plans] setting read failed:", storedError.code);
      return NextResponse.json({ error: "تعذّر قراءة إعداد الحملة الحالي — لم يُحفظ شيء، حاول مجددًا" }, { status: 503 });
    }
    if (patch.capacity !== undefined) {
      const read = await readFounderPlanSeats(service);
      if (!read.ok) return NextResponse.json({ error: "تعذّر قراءة المقاعد المحجوزة الآن — لم يُحفظ شيء" }, { status: 503 });
      const s = read.seats[campaign];
      const floor = founderCapacityFloorIssue(patch.capacity, { active: s.active, reserved: s.reserved, pending: s.lapsed });
      if (floor) return NextResponse.json({ error: floor }, { status: 400 });
    }

    const before = (stored as { value?: unknown } | null)?.value ?? null;
    const toStore = mergeFounderPlanSetting(before, patch);
    const invalid = founderPlanSettingIssue(toStore);
    if (invalid) return NextResponse.json({ error: invalid }, { status: 400 });

    const { error } = await service.from("platform_settings")
      .upsert({ key, value: toStore, updated_at: new Date().toISOString() }, { onConflict: "key" });
    if (error) {
      console.error("[admin/founder/plans] write failed:", error.code);
      return NextResponse.json({ error: "تعذّر حفظ الإعداد — حاول مجددًا" }, { status: 500 });
    }
    await logAdminAction({
      actorId: gate.userId,
      action: "founder_plan_sale_updated",
      targetType: "platform_setting",
      targetId: key,
      before: { value: before },
      after: { value: toStore },
    });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[admin/founder/plans] PATCH unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "خطأ غير متوقع" }, { status: 500 });
  }
}
