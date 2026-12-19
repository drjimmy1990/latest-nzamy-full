import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { dispatchVerificationToN8n } from "@/lib/n8n/dispatch";
import { recordNotification } from "@/lib/notify";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { parseBanReason } from "@/lib/auth/accountBan";
import { revalidateLawyerCityPages } from "@/lib/lawyers/cityPagesCache";
import { stampProfileVerifiedAt } from "@/lib/auth/profileVerifiedStamp";
import { settleFounderSeatAfterDecision } from "@/lib/membership/founderVerificationServer";
import { settleFirmMembersHeldPlansAfterApproval, settleHeldPlansAfterDecision } from "@/lib/payments/heldPlanActivationServer";
import {
  REJECTION_MONEY_WAITS_AR,
  REVIEWER_REFUND_UNRECORDED_AR,
  REVIEWER_REFUND_WAITS_AR,
  ordersUnmarked,
  ordersWaiting,
  refundWaitsForSuperAdmin,
} from "@/lib/admin/refundWaiting";
import { isFakeTestLicence, isFakeLicenceDbError, FAKE_LICENCE_REFUSAL_AR } from "@/lib/lawyerSignup/fakeLicence";
import {
  hasProfileLicencePath,
  readLicencePhotoUsers,
  LICENCE_PHOTO_REQUIRED_AR,
  LICENCE_PHOTO_UNREAD_REFUSAL_AR,
} from "@/lib/lawyerSignup/licencePhoto";
import {
  isVerifiedPhoneDbError,
  verifiedPhoneTakenFor,
  VERIFIED_PHONE_APPROVAL_REFUSAL_AR,
} from "@/lib/lawyerSignup/verifiedPhone";
import {
  LICENCE_EXPIRY_ACTION,
  LICENCE_EXPIRY_AUDIT_ACTION,
  LICENCE_EXPIRY_CLEARED_AR,
  LICENCE_EXPIRY_SAVED_AR,
  LICENCE_EXPIRY_TABLE,
  parseLicenceExpiryPatch,
} from "@/lib/licence/adminLicenceExpiry";

/**
 * PATCH /api/v1/admin/verifications/[id] — Approve or reject a verification
 *
 * URL param: id = the user_id of the provider/lawyer/firm owner
 * Body: { action: 'approve' | 'reject', reason?: string } — a rejection needs its
 *    reason, 10 to 300 characters (owner v10, 19 Dec 2026); an approval may have one
 *    or (l19 review, pay S1): { action: 'set_licence_expiry', holder: 'lawyer' | 'firm',
 *        licenseExpiry: 'YYYY-MM-DD' | null } — sets or clears the licence
 *        expiry date on the lawyer's file (lawyer_profiles) or the firm's
 *        (firm_profiles, by its owner). Nothing else changes: no status, no
 *        notice, no plan. Audited (licence_expiry_set, before → after).
 *
 * Approve refuses (l27, owner q٦٧) a lawyer with no licence photo on file
 * (422; 503 when that cannot be read) — see lawyerSignup/licencePhoto.ts.
 *
 * Requires: a staff role with verifications.decide; audited once (owner ٢١٠)
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id: userId } = await params;

  // ── Staff gate (owner ٢١٠) ─────────────────────────────────────────────────
  const gate = await requireStaff("verifications.decide");
  if (!gate.ok) return gate.response;

  // ── Parse body ─────────────────────────────────────────────────────────────
  let body: { action: string; reason?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
  }

  // ── l19 review (pay S1): the licence expiry date, set by an admin ────────────
  if ((body as { action?: unknown } | null)?.action === LICENCE_EXPIRY_ACTION) {
    return setLicenceExpiry(body, userId, gate.userId);
  }

  const { action } = body;

  if (!action || !["approve", "reject"].includes(action)) {
    return NextResponse.json(
      { error: "الإجراء مطلوب: 'approve' أو 'reject'" },
      { status: 400 },
    );
  }

  // Owner v10: the reason is kept in the audit log and the applicant reads it.
  let reason = typeof body.reason === "string" ? body.reason.trim() || undefined : undefined;
  if (action === "reject") {
    const read = parseBanReason(body.reason);
    if (!read.ok) return NextResponse.json({ error: read.error }, { status: 400 });
    reason = read.reason;
  }

  const newStatus = action === "approve" ? "verified" : "rejected";
  const adminClient = await createServiceClient();

  // ── File 19 §1ب.2 (l9-secleak): a 1448-LAW- test licence is never verified ──
  // The database refuses it too (20261129_20, read below); this answers first,
  // in Arabic, and holds before that SQL runs. Rejecting stays possible.
  if (action === "approve") {
    const [lawyerLicence, providerLicence] = await Promise.all([
      // `*`, not named columns: licence_image_path (20261019_20) without
      // failing the approval with 42703 where that column is missing.
      adminClient.from("lawyer_profiles").select("*").eq("user_id", userId).maybeSingle(),
      adminClient.from("provider_profiles").select("license_number").eq("user_id", userId).maybeSingle(),
    ]);
    const licences = [lawyerLicence.data, providerLicence.data].map(
      (row) => (row as { license_number?: string | null } | null)?.license_number ?? null,
    );
    if (licences.some((licence) => isFakeTestLicence(licence))) {
      return NextResponse.json({ error: FAKE_LICENCE_REFUSAL_AR }, { status: 422 });
    }
    // Owner q٦٧ (l27): a lawyer is not approved before a licence photo is on
    // file — the profile upload (licence_image_path) or a sign-up photo
    // (lawyer_licence_images). Lawyer accounts only; the screen disables the
    // button for the same rows. Unread → 503, never a guess either way.
    if (lawyerLicence.error) {
      console.error("[admin/verifications] lawyer profile unread before approval:", lawyerLicence.error.code);
      return NextResponse.json({ error: LICENCE_PHOTO_UNREAD_REFUSAL_AR }, { status: 503 });
    }
    if (lawyerLicence.data) {
      const profilePath = (lawyerLicence.data as Record<string, unknown>).licence_image_path;
      let photoOnFile: boolean | null = hasProfileLicencePath(profilePath);
      if (!photoOnFile) {
        const signupPhotos = await readLicencePhotoUsers(adminClient, [userId]);
        photoOnFile = signupPhotos === null ? null : signupPhotos.has(userId);
      }
      if (photoOnFile === null) {
        return NextResponse.json({ error: LICENCE_PHOTO_UNREAD_REFUSAL_AR }, { status: 503 });
      }
      if (!photoOnFile) {
        return NextResponse.json({ error: LICENCE_PHOTO_REQUIRED_AR }, { status: 422 });
      }
    }
    // R6 (l11, 20261201_10): one verified account per mobile. The database
    // trigger refuses too; this answers first and holds before the SQL runs.
    // A failed read is not a refusal: the trigger still decides.
    const phoneTaken = await verifiedPhoneTakenFor(adminClient, userId);
    if (phoneTaken === true) {
      return NextResponse.json({ error: VERIFIED_PHONE_APPROVAL_REFUSAL_AR }, { status: 409 });
    }
    if (phoneTaken === null) console.error("[admin/verifications] verified-mobile check could not be read");
  }

  // ── Try to update across all profile tables ────────────────────────────────
  // We don't know which table the user belongs to, so we try all three.
  // Only one will match, the others will return count=0.

  let updated = false;
  let updatedName = "";
  let updatedType = "";
  // l19 (owner ٢٤٢): the firm whose verification was decided (its members' held plans)
  let updatedFirmId: string | null = null;

  // 1. Try lawyer_profiles
  const { data: lawyerUpdate, error: lawyerErr } = await adminClient
    .from("lawyer_profiles")
    .update({
      verification_status: newStatus,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId)
    .select("user_id, verification_status")
    .maybeSingle();

  // R6 (20261122_40): another VERIFIED lawyer already holds this licence
  // number. Say so, instead of falling through to the other tables and
  // answering "not found".
  if (isFakeLicenceDbError(lawyerErr)) {
    return NextResponse.json({ error: FAKE_LICENCE_REFUSAL_AR }, { status: 422 });
  }
  if (isVerifiedPhoneDbError(lawyerErr)) {
    return NextResponse.json({ error: VERIFIED_PHONE_APPROVAL_REFUSAL_AR }, { status: 409 });
  }
  if (lawyerErr?.code === "23505") {
    return NextResponse.json(
      { error: "لا يمكن الاعتماد: رقم الترخيص نفسه مسجّل لحساب محامٍ آخر موثّق. راجع الحسابين قبل الاعتماد." },
      { status: 409 },
    );
  }

  if (!lawyerErr && lawyerUpdate) {
    updated = true;
    updatedType = "lawyer";
    // Owner reply of 8 Dec 2026, note 1: lawyer_profiles.verification_status
    // decides (AI eligibility reads it alone); profiles.verified_at is kept in
    // step so the users list no longer shows an approved lawyer as pending.
    if (newStatus === "verified") await stampProfileVerifiedAt(adminClient, userId);
    // A verified, listed lawyer is on the city pages (/lawyers/in).
    revalidateLawyerCityPages();
    // Get display name
    const { data: p } = await adminClient
      .from("profiles")
      .select("display_name")
      .eq("id", userId)
      .single();
    updatedName = p?.display_name ?? userId;
  }

  // 2. Try provider_profiles
  if (!updated) {
    const { data: providerUpdate, error: providerErr } = await adminClient
      .from("provider_profiles")
      .update({
        verification_status: newStatus,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", userId)
      .select("user_id, verification_status, sub_role")
      .maybeSingle();

    if (isFakeLicenceDbError(providerErr)) {
      return NextResponse.json({ error: FAKE_LICENCE_REFUSAL_AR }, { status: 422 });
    }
    if (isVerifiedPhoneDbError(providerErr)) {
      return NextResponse.json({ error: VERIFIED_PHONE_APPROVAL_REFUSAL_AR }, { status: 409 });
    }
    if (!providerErr && providerUpdate) {
      updated = true;
      updatedType = (providerUpdate.sub_role as string) ?? "provider";
      const { data: p } = await adminClient
        .from("profiles")
        .select("display_name")
        .eq("id", userId)
        .single();
      updatedName = p?.display_name ?? userId;
    }
  }

  // 3. Try firm_profiles (userId is the owner_user_id)
  if (!updated) {
    const { data: firmUpdate, error: firmErr } = await adminClient
      .from("firm_profiles")
      .update({
        verification_status: newStatus,
        updated_at: new Date().toISOString(),
      })
      .eq("owner_user_id", userId)
      .select("id, name_ar, verification_status")
      .maybeSingle();

    if (!firmErr && firmUpdate) {
      updated = true;
      updatedType = "firm";
      updatedName = (firmUpdate.name_ar as string) ?? userId;
      updatedFirmId = typeof firmUpdate.id === "string" ? firmUpdate.id : null;
    }
  }

  if (!updated) {
    return NextResponse.json(
      { error: "لم يتم العثور على طلب تحقق لهذا المستخدم" },
      { status: 404 },
    );
  }

  // ── Audit log ──────────────────────────────────────────────────────────────
  await logAdminAction({
    actorId: gate.userId,
    action: action === "approve" ? "verification_approved" : "verification_rejected",
    targetType: updatedType,
    targetId: userId,
    before: { verification_status: "pending" },
    after: { verification_status: newStatus, reason: reason ?? null },
    metadata: { reason: reason ?? null },
  });

  // ── Notify the applicant + fire n8n (best-effort, non-blocking) ─────────────
  // firm updates target owner_user_id, which === userId here, so notifying
  // userId reaches the right person in all three table cases.
  // Release 30 (review L-3): a rejection is told after the settlements below, so
  // it can say that what he paid waits to be returned.
  if (action === "approve") {
    await recordNotification({
      userId,
      title: "تم اعتماد حسابك",
      body: "تهانينا! تم توثيق حسابك ويمكنك الآن استخدام كامل المزايا.",
      href: "/dashboard",
    });
  }
  await dispatchVerificationToN8n({
    userId,
    name: updatedName,
    type: updatedType,
    status: newStatus as "verified" | "rejected",
  });

  // ── Owner v9 ح٢١ (16 Dec 2026, release 30): the super admin alone refunds ──
  // His own decision refunds at once, as before. Any other member's records the
  // decision; an order it leaves owed back is marked, the administrators are told,
  // and it waits for him on the payments page. The customer is told of a refund
  // only when it has run.
  const refundWaits = refundWaitsForSuperAdmin(gate.role);

  // ── l7 (decision 1): a founder seat paid while the licence was pending ─────
  // approve → activated; reject → the full refund. Never fails the decision.
  const founder =
    updatedType === "lawyer"
      ? await settleFounderSeatAfterDecision(adminClient, gate.userId, userId, action === "approve" ? "approve" : "reject", refundWaits, reason ?? null)
      : null;
  // ── l18 (owner ٢٣٩): professional plans paid while the licence was pending ─
  // approve → activated from today; reject → the full refund. Lawyer AND firm.
  // Never fails the decision.
  const heldPlans =
    updatedType === "lawyer" || updatedType === "firm"
      ? await settleHeldPlansAfterDecision(adminClient, gate.userId, userId, action === "approve" ? "approve" : "reject", true, "own", refundWaits, reason ?? null)
      : null;
  // ── l19 (owner ٢٤٢): approving a FIRM also releases the held professional ──
  // plans of its active member lawyers (each keyed on that member); a member
  // whose own licence was rejected or suspended stays as is. A firm rejection
  // leaves the members' held orders held (each may still be approved on his
  // own licence). Never fails the decision.
  const memberHeldPlans =
    updatedType === "firm" && action === "approve" && updatedFirmId
      ? await settleFirmMembersHeldPlansAfterApproval(adminClient, gate.userId, updatedFirmId, userId, refundWaits)
      : null;

  // Review L-1 / M-2: only an order marked and left owed back «waits»; a plan whose
  // grant failed is still held (the admins are alerted), and an order whose mark
  // could not be written is named, so the super admin can be told.
  const waitingOrders = [
    ...(heldPlans ? ordersWaiting(heldPlans) : []),
    ...(memberHeldPlans?.members.flatMap((m) => ordersWaiting(m.result)) ?? []),
  ];
  const moneyWaits = refundWaits && (founder?.outcome === "refund_pending" || waitingOrders.length > 0);
  const unrecorded = [
    ...(founder?.outcome === "refund_unrecorded" && founder.orderId ? [founder.orderId] : []),
    ...(heldPlans ? ordersUnmarked(heldPlans) : []),
    ...(memberHeldPlans?.members.flatMap((m) => ordersUnmarked(m.result)) ?? []),
  ];

  // ── the rejection notice (review L-3): what he paid, when it was not refunded at once ─
  if (action === "reject") {
    const moneyOwed =
      founder?.outcome === "refund_pending" || founder?.outcome === "refund_unrecorded" || (heldPlans?.review.length ?? 0) > 0;
    await recordNotification({
      userId,
      title: "لم يُقبل طلب التحقق",
      body: `نعتذر، لم تتم الموافقة على طلب التحقق.${reason ? ` السبب: ${reason}` : ""}${moneyOwed ? ` ${REJECTION_MONEY_WAITS_AR}` : ""}`,
      href: "/dashboard",
    });
  }

  // ── Response ───────────────────────────────────────────────────────────────
  const actionLabel = action === "approve" ? "اعتماد" : "رفض";
  const message = `تم ${actionLabel} ${updatedName} بنجاح${moneyWaits ? `. ${REVIEWER_REFUND_WAITS_AR[action === "approve" ? "approve" : "reject"]}` : ""}${unrecorded.length > 0 ? ` ${REVIEWER_REFUND_UNRECORDED_AR(unrecorded)}` : ""}`;

  return NextResponse.json({
    success: true,
    message,
    verification: {
      user_id: userId,
      name: updatedName,
      type: updatedType,
      status: newStatus,
    },
    ...(moneyWaits ? { refundWaits: true } : {}),
    ...(unrecorded.length > 0 ? { refundUnrecorded: unrecorded } : {}),
    ...(founder && founder.outcome !== "none" ? { founderSeat: founder.outcome } : {}),
    ...(heldPlans && heldPlans.activated.length + heldPlans.refunded.length + heldPlans.review.length > 0 ? { heldPlans } : {}),
    ...(memberHeldPlans && (memberHeldPlans.members.length > 0 || memberHeldPlans.skipped.length > 0 || memberHeldPlans.readFailed)
      ? { memberHeldPlans }
      : {}),
  });
}

/**
 * l19 review (pay S1): an admin sets or clears the licence expiry date of a
 * lawyer or a firm (its owner's id in the URL). The row must exist; the
 * write and the audit row name the old and the new date.
 */
async function setLicenceExpiry(body: unknown, userId: string, actorId: string): Promise<NextResponse> {
  const parsed = parseLicenceExpiryPatch(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { table, key } = LICENCE_EXPIRY_TABLE[parsed.holder];
  const adminClient = await createServiceClient();
  const { data: row, error: readError } = await adminClient.from(table).select("license_expiry").eq(key, userId).maybeSingle();
  if (readError) {
    console.error("[admin/verifications] licence expiry read failed:", readError.code ?? "no-code");
    return NextResponse.json({ error: "تعذّر حفظ التاريخ الآن. حاول بعد قليل." }, { status: 500 });
  }
  if (!row) {
    return NextResponse.json({ error: "لم يُعثر على ملف ترخيص لهذا الحساب." }, { status: 404 });
  }
  const before = (row as { license_expiry?: string | null }).license_expiry ?? null;
  const { error: writeError } = await adminClient
    .from(table)
    .update({ license_expiry: parsed.date, updated_at: new Date().toISOString() })
    .eq(key, userId);
  if (writeError) {
    console.error("[admin/verifications] licence expiry write failed:", writeError.code ?? "no-code");
    return NextResponse.json({ error: "تعذّر حفظ التاريخ الآن. حاول بعد قليل." }, { status: 500 });
  }
  await logAdminAction({
    actorId,
    action: LICENCE_EXPIRY_AUDIT_ACTION,
    targetType: parsed.holder,
    targetId: userId,
    before: { license_expiry: before },
    after: { license_expiry: parsed.date },
  });
  return NextResponse.json({
    success: true,
    message: parsed.date ? LICENCE_EXPIRY_SAVED_AR : LICENCE_EXPIRY_CLEARED_AR,
    licenseExpiry: parsed.date,
  });
}
