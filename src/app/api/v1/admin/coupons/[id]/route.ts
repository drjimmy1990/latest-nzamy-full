import { NextRequest, NextResponse } from "next/server";
import { invalidServiceCap, productScopeWrite, SERVICE_CAP_AR, storedScope } from "@/lib/payments/couponProducts";
import { DB_ERROR_AR } from "@/lib/api/dbError";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import {
  BAD_BODY_AR,
  adminCouponMetadataPatch,
  adminDiscountPatch,
  adminPurposePatch,
  buildCouponPatchMetadata,
  couponAudience,
  couponBodyObject,
  couponDateIso,
  couponExpectedUpdatedAt,
  isCouponId,
  CAMPAIGN_CODE_CHECK_FAILED_AR,
  CAMPAIGN_CODE_TAKEN_EDIT_AR,
  campaignCodeClash,
} from "@/lib/payments/couponAdminRules";
import {
  POINTS_GRANT_INVALID_AR,
  PLAN_GRANT_INVALID_AR,
  couponPoints,
  grantablePlan,
  highCouponIssue,
  withPlatformOnlyKinds,
} from "@/lib/payments/couponGrantRules";
import { accountAudienceRules, accountGrantPatchFields, patchScopeFlag } from "@/lib/payments/accountCouponAdmin";

/**
 * PATCH /api/v1/admin/coupons/[id] — Update a coupon (e.g. enable/disable).
 *
 * Body (all optional; the page sends only what changed — couponAdminDiff):
 *   active?: boolean          — toggle enable/disable directly
 *   status?: string           — "disabled"/"expired" => active=false, else true
 *   value?: number            — discount_value
 *   pointsGranted?: number    — points_granted
 *   usageLimit?: number       — max_uses
 *   startsAt?: string         — valid_from
 *   expiresAt?: string        — valid_until
 *   expectedUpdatedAt?: string — the updated_at the page loaded (review M1)
 *   eligibleRoles?: string[]  — eligible_user_types (client => individual,
 *                               business => corporate; [] = everyone)
 *   minOrderAmount?: number   — min_order_amount (> 0 on a discount coupon)
 *   maxDiscountPct?: number   — max_discount_pct (0 < pct <= 100; was 25) (S6-T11, l14)
 *   purpose?: string          — coupons.purpose «الغرض», 3–500 characters (l14)
 *   excludedKinds?: string[]  — excluded_kinds (topup always in)           (S6-T11)
 *   firstPaidOrderOnly?: bool — metadata.first_paid_order_only (٣٠٥)      (S6-T11)
 *   excludedItems?: string[]  — metadata.excluded_items (price-book ids)   (S6-T11)
 *   libraryDays?: number      — library_days_granted (1–3660; library-days / bundle code)   (l20)
 *   giftPointsValidDays?: number — gift_points_valid_days (empty = gift_valid_days)        (l20)
 *   maxUsesPerUser?: number   — only 1 (one use per account)                             (l20)
 *   eligibleRoles may name "advocate" / "consultant" (metadata.lawyer_scope) on an
 *   account-box code only (accountCouponAdmin.accountAudienceRules)                      (l20)
 *
 * P7 review (finding 2): a discount coupon never gets a minimum of 0 nor a
 * percentage above 25, and is never switched ON while its minimum is 0 (the
 * old seed's LAUNCH2026, or a code made before the rule) —
 * couponAdminRules.adminDiscountPatch, 400 with the reason.
 *
 * Batch l14 (20261204_60): a percentage never above the code's own cap, a
 * purpose may be set or changed but never cleared, and a cap above 25 %
 * needs a purpose (adminPurposePatch, 400 with the reason).
 *
 * S6-T11: metadata is built ONCE (buildCouponPatchMetadata): the stored keys
 * (owner_rules, rules, first_order_rule …), then the flags, then the status —
 * so a body with a status and a flag keeps both. Review M1: the update is
 * conditional on the updated_at the PAGE loaded (body.expectedUpdatedAt): an
 * edit by another admin or a coupon use since the page opened (the trigger
 * that bumps used_count bumps updated_at too) is a 409, not a lost update.
 * A caller that sends no expectedUpdatedAt is guarded against this route's
 * own read only (a change while saving). A bad id is a 404 before any read;
 * a non-object body or a bad date is a 400 (startsAt / expiresAt as in POST:
 * a date-only value is that day in Riyadh, couponDateIso).
 *
 * Batch l16 (owner س٢١٣, couponGrantRules.ts): the row the save would leave
 * is checked — an ACTIVE code above 25 %, or a free-plan / points code, needs
 * the super admin, a purpose, an end date and a use limit (switching one off
 * is never refused); a cap of 100 % always excludes services; planGranted /
 * planBilling (a plan on sale and one of its billings) and pointsGranted
 * (1–100,000) are checked like a create.
 *
 * Owner ٢١٠: PATCH needs a staff role with settings.write, DELETE one with
 * coupons.delete; each successful change is audited.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;

    const gate = await requireStaff("settings.write");
    if (!gate.ok) return gate.response;

    if (!isCouponId(id)) {
      return NextResponse.json({ error: "الكوبون غير موجود" }, { status: 404 });
    }

    let body: Record<string, unknown>;
    try {
      const parsed = couponBodyObject(await request.json());
      if (!parsed) return NextResponse.json({ error: BAD_BODY_AR }, { status: 400 });
      body = parsed;
    } catch {
      return NextResponse.json({ error: BAD_BODY_AR }, { status: 400 });
    }
    const expected = couponExpectedUpdatedAt(body);
    if (!expected.ok) {
      return NextResponse.json({ error: expected.error }, { status: 400 });
    }

    const adminClient = await createServiceClient();

    const { data: existing, error: fetchError } = await adminClient
      .from("coupons")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (fetchError) {
      console.error("[admin/coupons PATCH] read failed:", fetchError.code, fetchError.message);
      return NextResponse.json({ error: "تعذّر قراءة الكوبون — لم يتغيّر شيء." }, { status: 500 });
    }
    if (!existing) {
      return NextResponse.json({ error: "الكوبون غير موجود" }, { status: 404 });
    }
    const prior = existing as Record<string, unknown>;
    const scope = productScopeWrite(prior.discount_type, body, prior);
    if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: 400 });
    if (scope.fields) body = { ...body, ...scope.fields };

    const updateData: Record<string, unknown> = {};

    // Resolve the new active state (explicit `active`, else derive from `status`).
    let nextActive: boolean | undefined;
    if (typeof body.active === "boolean") {
      nextActive = body.active;
    } else if (typeof body.status === "string") {
      nextActive = body.status !== "disabled" && body.status !== "expired";
    }
    if (nextActive !== undefined) {
      updateData.active = nextActive;
    }

    // l18 (ق٢٦-١١): the writer's role — the super admin's code is not held to the staff's 25 % cap
    const discount = adminDiscountPatch(existing as Record<string, unknown>, body, nextActive, gate.role);
    if (!discount.ok) {
      return NextResponse.json({ error: discount.error }, { status: 400 });
    }
    // The cap / kinds columns exist only once 20261026_20 ran (select * carries them).
    if (
      ("max_discount_pct" in discount.fields || "excluded_kinds" in discount.fields) &&
      !("max_discount_pct" in prior && "excluded_kinds" in prior)
    ) {
      return NextResponse.json(
        { error: "سقف الخصم والأنواع المستثناة غير متاحة قبل ترحيل 20261026_20 — لم يتغيّر شيء." },
        { status: 503 },
      );
    }
    Object.assign(updateData, discount.fields);

    // l14: the purpose (never cleared; a cap above 25 % needs one)
    const purpose = adminPurposePatch(prior, body);
    if (!purpose.ok) {
      return NextResponse.json({ error: purpose.error }, { status: 400 });
    }
    if ("purpose" in purpose.fields && !("purpose" in prior)) {
      return NextResponse.json({ error: "حقل «الغرض» غير متاح قبل ترحيل 20261204_60 — لم يتغيّر شيء." }, { status: 503 });
    }
    Object.assign(updateData, purpose.fields);

    if (body.value !== undefined) {
      updateData.discount_value = Number(body.value) || 0;
    }
    // l20 (L20-09): library days / a bundle's points / the points validity; the practice kind and the per-account limit
    const priorType = typeof prior.discount_type === "string" ? prior.discount_type : "";
    const grantFields = accountGrantPatchFields(priorType, body);
    if (!grantFields.ok) {
      return NextResponse.json({ error: grantFields.error }, { status: 400 });
    }
    const audienceRules = accountAudienceRules(priorType, body);
    if (!audienceRules.ok) {
      return NextResponse.json({ error: audienceRules.error }, { status: 400 });
    }
    Object.assign(updateData, grantFields.fields);
    // a bundle's points are checked by accountGrantPatchFields
    if (body.pointsGranted !== undefined && priorType !== "bundle_grant") {
      if (prior.discount_type === "points_grant") {
        const points = couponPoints(body.pointsGranted);
        if (points === null) return NextResponse.json({ error: POINTS_GRANT_INVALID_AR }, { status: 400 });
        updateData.points_granted = points;
      } else {
        updateData.points_granted = Number(body.pointsGranted) || 0;
      }
    }
    // l16 (A-07): the granted plan and its billing, kept in metadata.grant_billing
    let grantBilling: unknown;
    if (prior.discount_type === "plan_upgrade" && (body.planGranted !== undefined || body.planBilling !== undefined)) {
      const priorMeta = (prior.metadata as Record<string, unknown> | null) ?? {};
      const planId = body.planGranted !== undefined ? body.planGranted : prior.plan_granted;
      grantBilling = body.planBilling !== undefined ? body.planBilling : priorMeta.grant_billing;
      const plan = grantablePlan(planId, grantBilling);
      if (!plan) return NextResponse.json({ error: PLAN_GRANT_INVALID_AR }, { status: 400 });
      updateData.plan_granted = plan.id;
    }
    if (body.usageLimit !== undefined) {
      const n = Number(body.usageLimit);
      updateData.max_uses = Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
    }
    if (body.startsAt !== undefined) {
      const startsAt = couponDateIso(body.startsAt, "start");
      if (!startsAt.ok) return NextResponse.json({ error: startsAt.error }, { status: 400 });
      updateData.valid_from = startsAt.value;
    }
    if (body.expiresAt !== undefined) {
      const expiresAt = couponDateIso(body.expiresAt, "end");
      if (!expiresAt.ok) return NextResponse.json({ error: expiresAt.error }, { status: 400 });
      updateData.valid_until = expiresAt.value;
    }
    if (body.eligibleRoles !== undefined) {
      const audience = couponAudience(body.eligibleRoles);
      if (!audience.ok) {
        return NextResponse.json({ error: audience.error }, { status: 400 });
      }
      updateData.eligible_user_types = audience.userTypes;
    }

    // One metadata build: the stored keys, the rule flags, then the status.
    const prevMeta = (prior.metadata as Record<string, unknown> | null) ?? {};
    const flags = adminCouponMetadataPatch(scope.products ? { ...prevMeta, allowed_items: scope.products } : prevMeta, body);
    if (!flags.ok) {
      return NextResponse.json({ error: flags.error }, { status: 400 });
    }
    const nextStatus =
      typeof body.status === "string" ? body.status : nextActive === undefined ? null : nextActive ? "active" : "disabled";
    const billingFlags = grantBilling !== undefined ? { ...(flags.metadata ?? prevMeta), grant_billing: grantBilling } : flags.metadata;
    // l20: metadata.lawyer_scope follows the audience (null clears it)
    const scopeFlag = patchScopeFlag(prevMeta, audienceRules.scope);
    const grantFlags = scopeFlag ? { ...(billingFlags ?? prevMeta), ...scopeFlag } : billingFlags;
    const metadata = buildCouponPatchMetadata(prevMeta, grantFlags, nextStatus);
    if (metadata) {
      updateData.metadata = metadata;
    }

    // l16 (س٢١٣ ب): a cap that ends at 100 % never reaches a service
    if ("max_discount_pct" in updateData || "excluded_kinds" in updateData) {
      const cap = "max_discount_pct" in updateData ? updateData.max_discount_pct : prior.max_discount_pct;
      if (invalidServiceCap(scope.products ?? storedScope(prevMeta), cap)) {
        return NextResponse.json({ error: SERVICE_CAP_AR }, { status: 400 });
      }
      const kinds = Array.isArray(updateData.excluded_kinds)
        ? (updateData.excluded_kinds as string[])
        : Array.isArray(prior.excluded_kinds)
          ? (prior.excluded_kinds as string[])
          : null;
      if (kinds) {
        const next = withPlatformOnlyKinds(cap, kinds);
        if (next.length !== kinds.length || "excluded_kinds" in updateData) updateData.excluded_kinds = next;
      }
    }
    // l16 (س٢١٣ أ): the row this save leaves, if it is an active management code
    const high = highCouponIssue({ ...prior, ...updateData }, gate.role);
    if (high) return NextResponse.json({ error: high }, { status: 400 });

    // l20 fixer (reviews L-4 / F5): a coupon that carries a free-month campaign's
    // code may only be stopped (or deleted) — never left active by a save
    if (({ ...prior, ...updateData } as { active?: unknown }).active === true) {
      const clash = await campaignCodeClash(adminClient, prior.code);
      if (clash === "failed") return NextResponse.json({ error: CAMPAIGN_CODE_CHECK_FAILED_AR }, { status: 503 });
      if (clash === "clash") return NextResponse.json({ error: CAMPAIGN_CODE_TAKEN_EDIT_AR }, { status: 409 });
    }

    const changed = Object.keys(updateData);
    if (changed.length === 0) {
      return NextResponse.json({ error: "لا توجد حقول للتحديث" }, { status: 400 });
    }

    // updated_at is NOT NULL; a row read without it would lose the race check.
    if (typeof prior.updated_at !== "string" || prior.updated_at === "") {
      console.error("[admin/coupons PATCH] row has no updated_at; refusing an unconditional write:", id);
      return NextResponse.json({ error: "تعذّر حفظ الكوبون — لم يتغيّر شيء." }, { status: 500 });
    }

    const { data: updated, error } = await adminClient
      .from("coupons")
      .update({ ...updateData, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("updated_at", expected.value ?? prior.updated_at)
      .select("*");

    if (error) {
      console.error("[admin/coupons PATCH] Supabase error:", error.message, error.details, error.hint, error.code);
      return NextResponse.json({ error: "تعذّر حفظ الكوبون — لم يتغيّر شيء." }, { status: 500 });
    }
    if (!Array.isArray(updated) || updated.length === 0) {
      return NextResponse.json(
        { error: "تغيّر هذا الكوبون منذ فتح الصفحة (تعديل آخر أو استخدام جديد) — أعد التحميل ثم عدّل." },
        { status: 409 },
      );
    }

    const current = updated[0] as Record<string, unknown>;
    await logAdminAction({
      actorId: gate.userId,
      action: "coupon_updated",
      targetType: "coupon",
      targetId: id,
      before: Object.fromEntries(changed.map((k) => [k, prior[k] ?? null])),
      after: Object.fromEntries(changed.map((k) => [k, current[k] ?? null])),
      metadata: { code: prior.code ?? null },
    });

    return NextResponse.json({ success: true, data: current });
  } catch (err) {
    console.error("[admin/coupons PATCH] Unexpected error:", err);
    return NextResponse.json({ error: "حدث خطأ أثناء تحديث الكوبون" }, { status: 500 });
  }
}

/**
 * DELETE /api/v1/admin/coupons/[id] — Permanently delete a coupon.
 */
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;

    const gate = await requireStaff("coupons.delete");
    if (!gate.ok) return gate.response;

    const adminClient = await createServiceClient();
    // What is being deleted, for the audit row (afterwards it is gone).
    const { data: target } = await adminClient
      .from("coupons")
      .select("code, discount_type, discount_value, points_granted, plan_granted, used_count, active")
      .eq("id", id)
      .maybeSingle();

    const { data: deleted, error } = await adminClient.from("coupons").delete().eq("id", id).select("id");

    if (error) {
      console.error("[admin/coupons DELETE] Supabase error:", error.message, error.details, error.hint, error.code);
      return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    }
    // A delete that matched nothing is not an error to PostgREST; it is a 404,
    // and there is nothing to audit.
    if (!deleted || deleted.length === 0) {
      return NextResponse.json({ error: "غير موجود" }, { status: 404 });
    }

    await logAdminAction({
      actorId: gate.userId,
      action: "coupon_deleted",
      targetType: "coupon",
      targetId: id,
      before: target ?? null,
      after: null,
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[admin/coupons DELETE] Unexpected error:", err);
    return NextResponse.json({ error: "حدث خطأ أثناء حذف الكوبون" }, { status: 500 });
  }
}
