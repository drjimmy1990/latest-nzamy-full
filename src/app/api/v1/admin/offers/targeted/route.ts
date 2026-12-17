import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { POST as createCoupon } from "@/app/api/v1/admin/coupons/route";
import { requireStaff } from "@/lib/access-control";
import { createServiceClient } from "@/lib/supabase/server";
import { readLibraryAccountAccess } from "@/lib/library/accountAccessServer";
import { recordNotification } from "@/lib/notify";
import { ONLY_ACCOUNTS_KEY } from "@/lib/offers/couponForAccount";
import { MANAGEMENT_TAG_AR, grantActionFor, parseTargetedOffer, type TargetedGift, type TargetedOfferInput } from "@/lib/offers/targetedOffers";
import { adminTargetedOffers, isTargetedMissing } from "@/lib/offers/targetedOffersServer";
import { grantablePlans } from "@/lib/payments/couponGrantRules";

/**
 * «منحة من الإدارة» (owner v9 OWN16-04, 16 Dec 2026): a special offer or a
 * grant for one or several chosen accounts, from the account's admin page or
 * the offers centre.
 *
 *   GET  ?user=<uuid> → { missing, offers: AdminTargetedOffer[] } — the newest
 *        ones, all or that account's. Any staff role that may read.
 *   POST { userIds, title, body, reason, endsAt, gift, ctaLabel?, ctaHref? }
 *        (parseTargetedOffer). settings.write, as every offer, AND the
 *        permission the gift's own engine asks for (grantActionFor). What is
 *        given is stored with the offer (offer_targeted_create, 20270119_30:
 *        the offer, its accounts and one audit row each, in one transaction);
 *        the account then takes it once from the popup or «العروض»
 *        (POST /api/v1/offers/[id]/claim).
 *        A personal discount or a free plan is a code made by the coupon
 *        engine itself — its caps, its products list and its "super admin
 *        only" rule decide — bound to these accounts before anybody learns it.
 *        An account the gift could not reach (the library is closed to its
 *        type, the plan is not sold to it) is refused here by name, so nobody
 *        is told he was given what he cannot use.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_ACTIVE_AR = "منح الحسابات غير مفعّلة بعد — تحتاج تحديثاً في قاعدة البيانات. لم يُنشأ شيء.";
const FAILED_AR = "تعذّر إنشاء المنحة الآن. لم يصل شيء إلى أي حساب — أعد المحاولة.";

type Db = Awaited<ReturnType<typeof createServiceClient>>;
type Account = { id: string; user_type: string; display_name: string | null };

const refuse = (status: number, error: string) => NextResponse.json({ error }, { status, headers: NO_STORE });

export async function GET(request: NextRequest) {
  const gate = await requireStaff("read");
  if (!gate.ok) return gate.response;
  const user = request.nextUrl.searchParams.get("user");
  if (user && !UUID.test(user)) return refuse(400, "معرّف المستخدم غير صالح");
  try {
    const result = await adminTargetedOffers(await createServiceClient(), user?.toLowerCase() ?? null, new Date());
    return NextResponse.json(result.missing ? { missing: true, offers: [] } : result, { headers: NO_STORE });
  } catch (err) {
    console.error("[admin/offers/targeted GET] failed:", err instanceof Error ? err.message : err);
    return refuse(503, "تعذّر تحميل منح الحسابات الآن.");
  }
}

/** The accounts this gift cannot reach, by name, or null when it reaches them all. */
async function unreachable(gift: TargetedGift, accounts: readonly Account[]): Promise<string | null> {
  const names = (list: readonly Account[]) => list.map((a) => a.display_name?.trim() || "حساب بلا اسم").join("، ");
  if (gift.kind === "library_days") {
    const open = await Promise.all(accounts.map((a) => readLibraryAccountAccess(a.id)));
    const closed = accounts.filter((_, i) => !open[i].allowed);
    return closed.length ? `المكتبة القانونية غير متاحة لهذه الحسابات، فلن تفيدها الأيام: ${names(closed)}.` : null;
  }
  if (gift.kind === "plan") {
    const buyers = grantablePlans().find((p) => p.id === gift.planId)?.buyers;
    const wrong = buyers === "any" ? [] : accounts.filter((a) => !buyers?.includes(a.user_type));
    return wrong.length ? `هذه الباقة لا تصلح لنوع هذه الحسابات: ${names(wrong)}.` : null;
  }
  return null;
}

/** The code behind a personal discount or a free plan, made by the coupon engine and bound to the accounts. */
async function boundCoupon(request: NextRequest, db: Db, input: TargetedOfferInput): Promise<{ id: string } | { response: NextResponse }> {
  const { gift } = input;
  const body = {
    code: `G${randomBytes(8).toString("hex").toUpperCase()}`,
    purpose: `${MANAGEMENT_TAG_AR}: ${input.reason}`,
    usageLimit: input.userIds.length,
    expiresAt: input.endsAt,
    eligibleRoles: [],
    ...(gift.kind === "plan"
      ? { couponType: "free_plan", planGranted: gift.planId, planBilling: gift.planBilling }
      : gift.kind === "discount"
        ? { couponType: "discount", discountType: "percentage", value: gift.percent, maxDiscountPct: gift.percent, allowedItems: gift.allowedItems }
        : {}),
  };
  // Created active, so the engine's own rules judge it as it will be used
  // (an inactive management code is not held to «super admin only»).
  const made = await createCoupon(new NextRequest(new URL("/api/v1/admin/coupons", request.url), { method: "POST", body: JSON.stringify(body) }));
  if (!made.ok) return { response: made };
  const coupon = ((await made.json()) as { data?: { id?: string; metadata?: Record<string, unknown> } }).data;
  if (!coupon?.id) return { response: refuse(500, FAILED_AR) };
  const bound = await db.from("coupons").update({ metadata: { ...coupon.metadata, [ONLY_ACCOUNTS_KEY]: input.userIds } }).eq("id", coupon.id).select("id");
  if (bound.error || bound.data?.length !== 1) {
    console.error("[admin/offers/targeted POST] binding the code failed:", bound.error?.code);
    await stopCoupon(db, coupon.id);
    return { response: refuse(500, FAILED_AR) };
  }
  return { id: coupon.id };
}

async function stopCoupon(db: Db, id: string): Promise<void> {
  const { error } = await db.from("coupons").update({ active: false }).eq("id", id);
  if (error) console.error("[admin/offers/targeted POST] an unused code was left active:", id, error.code);
}

export async function POST(request: NextRequest) {
  const gate = await requireStaff("settings.write");
  if (!gate.ok) return gate.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const parsed = parseTargetedOffer(body, Date.now());
  if (!parsed.ok) return refuse(400, parsed.error);
  const input = parsed.value;
  const own = await requireStaff(grantActionFor(input.gift.kind));
  if (!own.ok) return own.response;

  try {
    const db = await createServiceClient();
    const ready = await db.from("offer_targets").select("offer_id").limit(1);
    if (ready.error) return refuse(503, isTargetedMissing(ready.error) ? NOT_ACTIVE_AR : FAILED_AR);

    const found = await db.from("profiles").select("id, user_type, display_name").in("id", input.userIds);
    if (found.error) return refuse(503, FAILED_AR);
    const accounts = (found.data ?? []) as Account[];
    if (accounts.length !== input.userIds.length) return refuse(404, "أحد الحسابات المختارة غير موجود. حدّث القائمة واختر من جديد.");
    if (accounts.some((a) => a.user_type === "admin")) return refuse(400, "لا تُمنح حسابات الإدارة: اختر حسابات العملاء فقط.");
    const blocked = await unreachable(input.gift, accounts);
    if (blocked) return refuse(409, blocked);

    let couponId: string | null = null;
    if (input.gift.kind === "plan" || input.gift.kind === "discount") {
      const coupon = await boundCoupon(request, db, input);
      if ("response" in coupon) return coupon.response;
      couponId = coupon.id;
    }

    const { data: offerId, error } = await db.rpc("offer_targeted_create", {
      p_actor: gate.userId,
      p_users: input.userIds,
      p_offer: { title: input.title, body: input.body, cta_label: input.ctaLabel, cta_href: input.ctaHref, ends_at: input.endsAt },
      p_kind: couponId ? "coupon" : input.gift.kind,
      p_amount: input.gift.kind === "library_days" || input.gift.kind === "points" ? input.gift.amount : null,
      p_coupon: couponId,
      p_reason: input.reason,
    });
    if (error || typeof offerId !== "string") {
      if (couponId) await stopCoupon(db, couponId);
      console.error("[admin/offers/targeted POST] offer_targeted_create failed:", error?.code, error?.message);
      return refuse(503, isTargetedMissing(error) ? NOT_ACTIVE_AR : FAILED_AR);
    }

    await Promise.all(input.userIds.map((userId) => recordNotification({ userId, title: `${MANAGEMENT_TAG_AR}: ${input.title}`, body: input.body || undefined, href: "/dashboard/offers" })));
    return NextResponse.json({ success: true, id: offerId, accounts: input.userIds.length }, { status: 201, headers: NO_STORE });
  } catch (err) {
    console.error("[admin/offers/targeted POST] failed:", err instanceof Error ? err.message : err);
    return refuse(500, FAILED_AR);
  }
}
