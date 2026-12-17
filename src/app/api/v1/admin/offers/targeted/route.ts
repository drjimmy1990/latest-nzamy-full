import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { POST as createCoupon } from "@/app/api/v1/admin/coupons/route";
import { TIER_RANK, requireStaff } from "@/lib/access-control";
import { createServiceClient } from "@/lib/supabase/server";
import { readConsultantStanding } from "@/lib/auth/consultantScopeServer";
import { readLibraryAccountAccess } from "@/lib/library/accountAccessServer";
import { recordNotification } from "@/lib/notify";
import { ONLY_ACCOUNTS_KEY } from "@/lib/offers/couponForAccount";
import { MANAGEMENT_TAG_AR, grantActionFor, parseTargetedOffer, type TargetedOfferInput } from "@/lib/offers/targetedOffers";
import { adminTargetedOffers, isTargetedMissing } from "@/lib/offers/targetedOffersServer";
import { targetedReach } from "@/lib/offers/targetedReach";
import { readLicenceFacts } from "@/lib/payments/licenceGate";
import { readHeldPlans } from "@/lib/payments/upgradeProration";

/**
 * «منحة من الإدارة» (owner v9 OWN16-04, 16 Dec 2026): a special offer or a
 * grant for one or several chosen accounts, from the account's admin page or
 * the offers centre.
 *
 *   GET  ?user=<uuid> → { missing, offers: AdminTargetedOffer[] } — the newest
 *        ones, all or that account's. Any staff role that may read.
 *   POST { userIds, title, body, reason, endsAt, gift, requestId, ctaLabel?, ctaHref? }
 *        (parseTargetedOffer). settings.write, as every offer, AND the
 *        permission the gift's own engine asks for (grantActionFor). What is
 *        given is stored with the offer (offer_targeted_create, 20270119_30:
 *        the offer, its accounts and one audit row each, in one transaction);
 *        the account then takes it once from the popup or «العروض»
 *        (POST /api/v1/offers/[id]/claim).
 *        A personal discount or a free plan is a code made by the coupon
 *        engine itself — its caps, its products list and its "super admin
 *        only" rule decide — bound to these accounts before anybody learns it.
 *        An account the gift could not serve is refused here by name, before
 *        anything is written, so nobody is told he was given what he cannot
 *        use (targetedReach, after review 17 Dec 2026): days ask the library
 *        lock; a free plan asks what its activation asks (the library lock,
 *        the plan's buyers, the independent consultant, the verified licence,
 *        a running paid or higher plan); a discount needs one listed product
 *        each account may buy.
 *        requestId (after review, 17 Dec 2026) is made when the form opens and
 *        stored once with the offer (offer_target_requests): the same request
 *        again answers with the first offer and creates nothing. When the
 *        database's answer is lost, the route asks again before it says
 *        anything, and says «nothing arrived» only when it knows.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_ACTIVE_AR = "منح الحسابات غير مفعّلة بعد — تحتاج تحديثاً في قاعدة البيانات. لم يُنشأ شيء.";
const FAILED_AR = "تعذّر إنشاء المنحة الآن. لم يصل شيء إلى أي حساب — أعد المحاولة.";
/** The outcome is not known: the grant may exist. */
const UNSURE_AR = "تعذّر التأكد من نتيجة الطلب، فربما أُنشئت المنحة. راجع القائمة أدناه قبل إعادة المحاولة.";
const CHECK_FAILED_AR = "تعذّر التحقق من هذا الطلب الآن، ولم يُنشأ به شيء. راجع القائمة أدناه قبل إعادة المحاولة.";
const REPEAT_AR = "أُنشئت هذه المنحة من قبل بهذا النموذج، ولم يُنشأ شيء جديد. راجع القائمة أدناه.";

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

type Earlier = { state: "found"; offerId: string; couponId: string | null } | { state: "none" } | { state: "unknown" };

/** The offer an earlier submit of this same form made (offer_target_requests), if any. */
async function earlierRequest(db: Db, requestId: string, actorId: string): Promise<Earlier> {
  const { data, error } = await db
    .from("offer_target_requests")
    .select("offer_id, coupon_id")
    .eq("request_id", requestId)
    .eq("created_by", actorId)
    .maybeSingle();
  if (error) {
    console.error("[admin/offers/targeted POST] reading the request failed:", error.code);
    return { state: "unknown" };
  }
  const row = data as { offer_id: string | null; coupon_id: string | null } | null;
  return row?.offer_id ? { state: "found", offerId: row.offer_id, couponId: row.coupon_id } : { state: "none" };
}

/**
 * True when Postgres (or PostgREST) itself answered with an error: the
 * function's one transaction was rolled back, so nothing reached anyone. A
 * lost answer (a dropped connection, a gateway timeout) carries no such code.
 */
function databaseAnswered(error: { code?: unknown }): boolean {
  return typeof error.code === "string" && /^(?:(?:[0-9]{2}|F0|HV|P0|XX)[0-9A-Z]{3}|PGRST[0-9]{3})$/.test(error.code);
}

const repeated = (offerId: string) => NextResponse.json({ success: true, repeat: true, id: offerId, message: REPEAT_AR }, { headers: NO_STORE });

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

    // the same form sent again: its first answer, nothing new
    const earlier = await earlierRequest(db, input.requestId, gate.userId);
    if (earlier.state === "found") return repeated(earlier.offerId);
    if (earlier.state === "unknown") return refuse(503, CHECK_FAILED_AR);

    const found = await db.from("profiles").select("id, user_type, display_name").in("id", input.userIds);
    if (found.error) return refuse(503, FAILED_AR);
    const accounts = (found.data ?? []) as Account[];
    if (accounts.length !== input.userIds.length) return refuse(404, "أحد الحسابات المختارة غير موجود. حدّث القائمة واختر من جديد.");
    if (accounts.some((a) => a.user_type === "admin")) return refuse(400, "لا تُمنح حسابات الإدارة: اختر حسابات العملاء فقط.");
    const now = new Date();
    const reach = await targetedReach(
      {
        now,
        libraryOpen: async (id) => (await readLibraryAccountAccess(id)).allowed,
        consultant: async (id) => {
          const standing = await readConsultantStanding(db, id);
          return standing.readFailed ? null : standing.scopeKind === "consultant";
        },
        licence: (id, userType) => readLicenceFacts(db, id, userType),
        heldPlans: (id, tier) => readHeldPlans(db, { userId: id, tier, now, ranks: TIER_RANK }),
      },
      input.gift,
      accounts,
    );
    if (!reach.ok) return refuse(reach.status, reach.error);

    let couponId: string | null = null;
    if (input.gift.kind === "plan" || input.gift.kind === "discount") {
      const coupon = await boundCoupon(request, db, input);
      if ("response" in coupon) return coupon.response;
      couponId = coupon.id;
    }

    const { data: answer, error } = await db.rpc("offer_targeted_create", {
      p_actor: gate.userId,
      p_users: input.userIds,
      p_offer: { title: input.title, body: input.body, cta_label: input.ctaLabel, cta_href: input.ctaHref, ends_at: input.endsAt },
      p_kind: couponId ? "coupon" : input.gift.kind,
      p_amount: input.gift.kind === "library_days" || input.gift.kind === "points" ? input.gift.amount : null,
      p_coupon: couponId,
      p_reason: input.reason,
      p_request: input.requestId,
    });
    const made = answer as { id?: unknown; repeat?: unknown } | null;
    let offerId = !error && typeof made?.id === "string" ? made.id : null;
    if (offerId && made?.repeat === true) {
      // the first submit landed while this one waited: its code is the grant's, this one is stopped
      if (couponId) await stopCoupon(db, couponId);
      return repeated(offerId);
    }
    if (!offerId) {
      console.error("[admin/offers/targeted POST] offer_targeted_create failed:", error?.code, error?.message);
      if (error && databaseAnswered(error)) {
        // the transaction was rolled back: nothing reached anyone
        if (couponId) await stopCoupon(db, couponId);
        return refuse(503, isTargetedMissing(error) ? NOT_ACTIVE_AR : FAILED_AR);
      }
      // the answer was lost: ask before saying anything
      const after = await earlierRequest(db, input.requestId, gate.userId);
      if (after.state === "found" && after.couponId !== couponId) {
        if (couponId) await stopCoupon(db, couponId);
        return repeated(after.offerId);
      }
      if (after.state !== "found") {
        // the code waits unused (a grant that did land is restarted from the list)
        if (couponId) await stopCoupon(db, couponId);
        return refuse(503, UNSURE_AR);
      }
      offerId = after.offerId;
    }

    await Promise.allSettled(input.userIds.map((userId) => recordNotification({ userId, title: `${MANAGEMENT_TAG_AR}: ${input.title}`, body: input.body || undefined, href: "/dashboard/offers" })));
    return NextResponse.json({ success: true, id: offerId, accounts: input.userIds.length }, { status: 201, headers: NO_STORE });
  } catch (err) {
    console.error("[admin/offers/targeted POST] failed:", err instanceof Error ? err.message : err);
    return refuse(500, UNSURE_AR);
  }
}
