import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { createServiceClient } from "@/lib/supabase/server";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { resolveCallbackOrigin } from "@/lib/payments/checkoutRules";
import { checkoutVatRegistered } from "@/lib/payments/vatStatus";
import {
  PAYMENT_LINK_PURPOSES,
  PAYMENT_LINK_STATUS_AR,
  linkSearchFilter,
  linkStats,
  validateCreateLink,
  type LinkStatRow,
} from "@/lib/payments/paymentLinks";
import {
  GATEWAY_OFF_AR,
  LINKS_UNAVAILABLE_AR,
  LINK_COLUMNS,
  createPaymentLinkWith,
  isMissingLinksObject,
} from "@/lib/payments/paymentLinksCore";
import { paymentLinkDeps, paymentLinkGateway } from "@/lib/payments/paymentLinksServer";
import { paymentLinksRoleRefusal } from "@/lib/payments/paymentLinksGate";
import { notifySuperAdminsOfPartnerAction } from "@/lib/auth/partnerOpsNotice";

/**
 * /api/v1/admin/payment-links — «روابط السداد المباشرة» (batch l20, L20-08).
 * Fail-closed: requireStaff("payment_links.write") (super_admin and, since
 * l21, partner_ops in staffRoles.ts) AND the role itself must be one of the
 * two (paymentLinksRoleRefusal) — the list carries customers' phones. A link
 * partner_ops creates notifies the super admins (owner file 01 §2, TC-18).
 *
 *   GET  ?status=&purpose=&mode=&q=  the latest 200 links + the totals
 *        (test-mode links never count as collected or pending revenue).
 *   POST {purpose, title?, description, internalNotes?, customerName,
 *        customerPhone?, customerEmail?, userId?, serviceRequestId?, amount
 *        (SAR), vatMode, expiresInHours?} → a Moyasar invoice; answers the
 *        link with payment_url and reference_code. One audit row per create.
 */
const NO_STORE = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const gate = await requireStaff("payment_links.write");
  if (!gate.ok) return gate.response;
  const refused = paymentLinksRoleRefusal(gate.access);
  if (refused) return NextResponse.json(refused.body, { status: refused.status });

  const params = new URL(request.url).searchParams;
  try {
    const admin = await createServiceClient();
    let query = admin.from("admin_payment_links").select(LINK_COLUMNS).order("created_at", { ascending: false }).limit(200);
    const status = params.get("status");
    if (status) {
      if (!(status in PAYMENT_LINK_STATUS_AR)) return NextResponse.json({ error: "الحالة غير صالحة" }, { status: 400 });
      query = query.eq("status", status);
    }
    const purpose = params.get("purpose");
    if (purpose) {
      if (!PAYMENT_LINK_PURPOSES.some((p) => p.id === purpose)) return NextResponse.json({ error: "الغرض غير صالح" }, { status: 400 });
      query = query.eq("purpose", purpose);
    }
    const mode = params.get("mode");
    if (mode) {
      if (mode !== "live" && mode !== "test") return NextResponse.json({ error: "البيئة غير صالحة" }, { status: 400 });
      query = query.eq("mode", mode);
    }
    const search = linkSearchFilter(params.get("q"));
    if (search) query = query.or(search);

    const [links, totals] = await Promise.all([
      query,
      admin.from("admin_payment_links").select("status,mode,total_halalas").limit(5000),
    ]);
    if (links.error || totals.error) {
      const code = links.error?.code ?? totals.error?.code;
      if (!isMissingLinksObject(code)) console.error("[admin/payment-links] list failed:", code);
      return NextResponse.json({ error: LINKS_UNAVAILABLE_AR }, { status: 503, headers: NO_STORE });
    }
    return NextResponse.json(
      { links: links.data ?? [], stats: linkStats((totals.data ?? []) as LinkStatRow[]) },
      { headers: NO_STORE },
    );
  } catch {
    return NextResponse.json({ error: LINKS_UNAVAILABLE_AR }, { status: 503, headers: NO_STORE });
  }
}

export async function POST(request: Request) {
  const gate = await requireStaff("payment_links.write");
  if (!gate.ok) return gate.response;
  const refused = paymentLinksRoleRefusal(gate.access);
  if (refused) return NextResponse.json(refused.body, { status: refused.status });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "بيانات الرابط غير صالحة" }, { status: 400 });
  }
  const checked = validateCreateLink(body);
  if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });

  try {
    const admin = await createServiceClient();
    const gateway = await paymentLinkGateway();
    if (!gateway) return NextResponse.json({ error: GATEWAY_OFF_AR }, { status: 503, headers: NO_STORE });
    const origin = resolveCallbackOrigin(process.env.NEXT_PUBLIC_SITE_URL, gateway.mode);
    if (!origin.ok) {
      console.error("[admin/payment-links] the site origin is not usable:", origin.reason);
      return NextResponse.json({ error: GATEWAY_OFF_AR }, { status: 503, headers: NO_STORE });
    }
    const vatRegistered = await checkoutVatRegistered(admin, gateway.mode);
    if (vatRegistered === null) return NextResponse.json({ error: LINKS_UNAVAILABLE_AR }, { status: 503, headers: NO_STORE });

    const result = await createPaymentLinkWith(
      { ...paymentLinkDeps(admin), gateway: async () => gateway },
      { value: checked.value, actorId: gate.userId, origin: origin.origin, vatRegistered },
    );
    // A created link — or one Moyasar refused (kept as 'failed') — is one audit row.
    const link = (result.body.link ?? null) as { id?: string; reference_code?: string; total_halalas?: number; mode?: string } | null;
    const id = link?.id ?? (typeof result.body.id === "string" ? result.body.id : null);
    if (id) {
      await logAdminAction({
        actorId: gate.userId,
        action: result.status === 201 ? "payment_link_created" : "payment_link_create_failed",
        targetType: "admin_payment_link",
        targetId: id,
        after: link,
        metadata: { purpose: checked.value.purpose, vat_mode: checked.value.vatMode, mode: gateway.mode, staff_role: gate.role },
      });
      if (result.status === 201) {
        const created = link as { reference_code?: string; total_halalas?: number; mode?: string } | null;
        await notifySuperAdminsOfPartnerAction(gate.role, {
          kind: "payment_link_created",
          referenceCode: created?.reference_code ?? null,
          customerName: checked.value.customerName,
          totalHalalas: typeof created?.total_halalas === "number" ? created.total_halalas : null,
          testMode: gateway.mode === "test",
        });
      }
    }
    return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
  } catch {
    return NextResponse.json({ error: LINKS_UNAVAILABLE_AR }, { status: 503, headers: NO_STORE });
  }
}
