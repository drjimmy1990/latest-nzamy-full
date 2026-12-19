import { NextRequest, NextResponse } from "next/server";
import { dbErrorJson } from "@/lib/api/dbError";
import { createServiceClient } from "@/lib/supabase/server";
import { readAdminBalance } from "@/lib/payments/pointsAdmin";
import { readAccountFacts } from "@/lib/admin/accountFactsServer";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { revalidateLawyerCityPages } from "@/lib/lawyers/cityPagesCache";
import { STAFF_CHECK_UNAVAILABLE_AR, STAFF_ONLY_AR, staffRecordNeedsStaffManage, usersPatchActions } from "@/lib/auth/staffDecision";
import type { StaffAction } from "@/lib/auth/staffRoles";
import { isAssignableUserType } from "@/lib/auth/userTypes";
import { checkStaffRoleChange } from "@/lib/auth/platformStaffServer";
import {
  ADMIN_PURGE_CONFIRM_AR,
  deletionErrorAr,
  isMissingAccountDeletionSchema,
  phraseMatches,
  purgeBlockedAr,
} from "@/lib/auth/accountFreeze";
import {
  cancelAccountFreezeWith,
  freezeAccountWith,
  purgeNowWith,
} from "@/lib/accountDeletion/accountDeletionServer";
import { banAndClaimWith, liftAccountBanWith, openAccountBanWith } from "@/lib/accountDeletion/accountBanServer";
import {
  ADMIN_BAN_CONFIRM_AR,
  ADMIN_BAN_TEAM_AR,
  BAN_KEPT_AR,
  BANNED_NO_RESTORE_AR,
  BANNED_PURGE_AR,
  bannedIdentifiersAr,
  parseBanReason,
} from "@/lib/auth/accountBan";
import {
  suspendAccountWith,
  liftSuspensionWith,
  freezeEntitlementsWith,
  thawEntitlementsWith,
  recordSuspensionTermsWith,
  readOpenSuspensionWith,
  readAppealsWith,
  closeAppealsWith,
} from "@/lib/accountSuspension/suspensionServer";
import { sendSuspensionMail } from "@/lib/accountSuspension/suspensionMail";
import { isSuspendedUser, suspensionUntil } from "@/lib/auth/accountSuspension";
import {
  parseSuspensionTerms,
  suspensionEmailAr,
  suspensionLiftedEmailAr,
  type SuspensionTerms,
} from "@/lib/auth/suspensionTerms";
import { revokeLibraryDevice } from "@/lib/library/deviceLimitServer";
import { isTestAccountForViewAs } from "@/lib/admin/viewAsTestOnly";
import { fullAccountTypeLabelAr } from "@/lib/admin/accountTypeConvert";
import { realEmailOrNull } from "@/lib/auth/noEmail";
import {
  ensureEntityRowWith,
  entityRowFailedAr,
  entityRowHalfDoneAr,
  memberElsewhereAr,
  memberElsewhereWith,
  membershipCheckFailedAr,
  typeChangeUndo,
  type EntityRowOutcome,
} from "@/lib/admin/entityRowOnTypeChange";

/**
 * GET /api/v1/admin/users/[id] — Fetch single user with full details
 *
 * Includes: profile, all subscriptions (history), lawyer_profile,
 *           provider_profile (l24), and last 20 credit_transactions.
 * l24 (owner item ١٤): `account_kind` (practice_kind / sub_role; null = no
 *   sector row; absent when that read failed) and `account_type_label`
 *   (accountTypeConvert.ts) — the header and the security card show
 *   «مستشار قانوني» / «محامٍ مرخّص — مترافع», never «محامي».
 * l16 (C10/C12/E-01, owner س٢١٥): also the GoTrue facts the page needs —
 *   last_sign_in_at and `suspension` (is it suspended now, until when, why,
 *   which template; the open freeze) — and the account's latest appeals.
 *
 * Requires: a staff role that may read (requireStaff("read"), C34).
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id: userId } = await params;

  // ── Staff gate (C34): the same gate as every other admin read ──────────────
  const gate = await requireStaff("read");
  if (!gate.ok) return gate.response;

  const adminClient = await createServiceClient();

  try {
    // ── Fetch profile ──────────────────────────────────────────────────────
    const { data: profile, error: profileError } = await adminClient
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .single();

    if (profileError || !profile) {
      return NextResponse.json(
        { error: "المستخدم غير موجود" },
        { status: 404 },
      );
    }

    // ── Fetch all subscriptions (history) ──────────────────────────────────
    const { data: subscriptions } = await adminClient
      .from("subscriptions")
      .select(
        `
        *,
        subscription_plans ( * )
      `,
      )
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    // ── Fetch lawyer / provider profile ────────────────────────────────────
    const { data: lawyerProfile, error: lawyerReadError } = await adminClient
      .from("lawyer_profiles")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();
    const { data: providerProfile, error: providerReadError } = await adminClient
      .from("provider_profiles")
      .select("user_id, sub_role, verification_status, marketplace_visible")
      .eq("user_id", userId)
      .maybeSingle();
    // A failed read is not «no row»: the kind is left out (the label then
    // makes no claim) instead of reading «غير مصنّف».
    const kindRead =
      profile.user_type === "lawyer"
        ? lawyerReadError ? undefined : (typeof lawyerProfile?.practice_kind === "string" ? lawyerProfile.practice_kind : null)
        : profile.user_type === "provider"
          ? providerReadError ? undefined : (typeof providerProfile?.sub_role === "string" ? providerProfile.sub_role : null)
          : undefined;

    // ── Fetch recent credit transactions ───────────────────────────────────
    const { data: creditTransactions } = await adminClient
      .from("credit_transactions")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(20);

    // A failed balance read shows «—» (null); it never fails the page.
    const pointsBalance = await readAdminBalance(adminClient, userId);
    // LIVE-29-01/02 (batch l20): the same facts as the list (20261215_71); null → «—».
    const factsMap = await readAccountFacts(adminClient, [userId]);
    // Owner ١٠٨ (l12): «عرض كمستخدم» is offered for a test account only (same predicate as the view-as route).
    const viewAsAllowed = await isTestAccountForViewAs(adminClient, userId);
    // ── Separate active subscription from history ──────────────────────────
    const activeSubscription =
      subscriptions?.find(
        (s: Record<string, unknown>) => s.status === "active",
      ) ?? null;

    // ── GoTrue's facts (C10/C12): last sign-in and the suspension ──────────
    // A failed read shows «—» and no suspension state («unknown»), never a guess.
    let lastSignInAt: string | null = null;
    let suspendedNow: boolean | null = null;
    let until: string | null = null;
    try {
      const { data: authData, error: authReadError } = await adminClient.auth.admin.getUserById(userId);
      if (!authReadError && authData?.user) {
        lastSignInAt = authData.user.last_sign_in_at ?? null;
        suspendedNow = isSuspendedUser(authData.user);
        until = suspensionUntil(authData.user);
      }
    } catch (err) {
      console.error("[admin/users/[id]] GET: reading the auth user failed:", err instanceof Error ? err.message : err);
    }
    const openSuspension = await readOpenSuspensionWith(adminClient, userId);
    const appeals = await readAppealsWith(adminClient, userId);

    return NextResponse.json({
      data: {
        ...profile,
        subscription: activeSubscription,
        subscription_history: subscriptions ?? [],
        lawyer_profile: lawyerProfile ?? null,
        provider_profile: providerProfile ?? null,
        ...(kindRead === undefined ? {} : { account_kind: kindRead }),
        account_type_label: fullAccountTypeLabelAr(profile.user_type, kindRead),
        credit_transactions: creditTransactions ?? [],
        credit_balance: pointsBalance,
        facts: factsMap ? factsMap.get(userId) ?? null : null,
        view_as_allowed: viewAsAllowed,
        last_sign_in_at: lastSignInAt,
        suspension: {
          /** null: GoTrue could not be read. */
          suspended: suspendedNow,
          ends_at: openSuspension?.endsAt ?? until,
          reason: openSuspension?.reason ?? null,
          template: openSuspension?.template ?? null,
          frozen_at: openSuspension?.frozenAt ?? null,
          kind: openSuspension?.reasonKind ?? null,
        },
        appeals,
      },
    });
  } catch (err) {
    console.error("[admin/users/[id]] GET error:", err);
    return NextResponse.json(
      { error: "حدث خطأ أثناء جلب بيانات المستخدم" },
      { status: 500 },
    );
  }
}

/**
 * PATCH /api/v1/admin/users/[id] — Update user profile
 *
 * Body: { status?: "suspended" | "active", user_type?: string, metadata?: object, verified?: boolean }
 *
 * Owner answer ٢١٠: each field needs its own staff action (usersPatchActions):
 * user_type and metadata need users.change_type, a suspension users.suspend,
 * and verified verifications.decide. A body with none of them is a 400.
 *
 * user_type is checked on the server: never "admin" (only the staff-management
 * path creates staff), and otherwise one of the types the database allows.
 *
 * status "suspended" (TODO 3.5, real suspension): GoTrue bans the account
 * (ban_duration) and the app_metadata copy the gates read is written in the
 * same call, then its open sessions are ended (20261124_60). Owner ٢٥
 * (20261127_60): nothing is cancelled — the subscriptions, library grants,
 * founder seat, credits and points lots live now are FROZEN.
 * status "active" lifts the ban and the freeze: what was frozen gets the
 * suspended days back.
 * Owner v10 (19 Dec 2026): status "active" and `verified: true` need `reason`,
 * 10 to 300 characters; it is kept in the audit row.
 * Neither is allowed on the caller's own account or on an admin account.
 *
 * Owner س٢١٥ (l16): status "suspended" needs `suspension: { template:
 * "72h" | "14d" | "7d" | "custom", reason, ends_at? (custom only) }` — no
 * open-ended suspension. The ban lasts exactly until the end, the terms are
 * written on the freeze row (20261206_20; /api/v1/cron/suspension-lift lifts
 * it then), the account is e-mailed the reason, the end and the appeal page,
 * and the audit row carries the terms. A lift closes the waiting appeals
 * («lifted») and tells the account by e-mail.
 *
 * Demoting an admin to another type (Task 3.4) removes them from staff: it is
 * refused while they are the last super admin (400 «لا يمكن إزالة آخر مشرف
 * رئيسي»), and once the profile write succeeds their platform_staff row is
 * deleted, so a later promotion cannot bring the old role back.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id: userId } = await params;

  // ── Body first: the staff actions it needs depend on its fields ────────────
  // Unparseable JSON is answered only after the gate below.
  const parsed: unknown = await request.json().catch(() => undefined);
  const actions = usersPatchActions(parsed);

  // ── Staff gate (owner ٢١٠) ─────────────────────────────────────────────────
  // A body that writes nothing still needs a signed-in admin before its 400.
  const needed: StaffAction[] = actions.length > 0 ? actions : ["read"];
  let actorId = "";
  for (const action of needed) {
    const gate = await requireStaff(action);
    if (!gate.ok) return gate.response;
    actorId = gate.userId;
  }

  // ── Validate ───────────────────────────────────────────────────────────────
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
  }
  if (actions.length === 0) {
    return NextResponse.json({ error: "لا توجد حقول للتحديث" }, { status: 400 });
  }
  const body = parsed as { status?: unknown; user_type?: unknown; metadata?: unknown; verified?: unknown; suspension?: unknown; reason?: unknown };

  // Owner س٢١٥: a suspension always has a reason and an end.
  let terms: SuspensionTerms | null = null;
  if (body.status === "suspended") {
    const read = parseSuspensionTerms(body.suspension, Date.now());
    if (!read.ok) return NextResponse.json({ error: read.error }, { status: 400 });
    terms = read.terms;
  }
  // Owner v10 (19 Dec 2026): so do lifting one and verifying an account by hand.
  let decisionReason: string | null = null;
  if (body.status === "active" || body.verified === true) {
    const read = parseBanReason(body.reason);
    if (!read.ok) return NextResponse.json({ error: read.error }, { status: 400 });
    decisionReason = read.reason;
  }

  if (body.user_type !== undefined) {
    if (body.user_type === "admin") {
      return NextResponse.json({ error: "لا يمكن منح صلاحية المشرف من هنا" }, { status: 403 });
    }
    if (typeof body.user_type !== "string" || !isAssignableUserType(body.user_type)) {
      return NextResponse.json({ error: "نوع الحساب غير صالح" }, { status: 400 });
    }
  }
  if (
    body.metadata !== undefined &&
    (typeof body.metadata !== "object" || body.metadata === null || Array.isArray(body.metadata))
  ) {
    return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
  }
  // TODO 3.5: suspending or lifting it — never one's own account.
  const changesSuspension = body.status === "suspended" || body.status === "active";
  if (changesSuspension && userId.toLowerCase() === actorId.toLowerCase()) {
    return NextResponse.json({ error: "لا يمكنك إيقاف حسابك أو رفع الإيقاف عنه من لوحة الإدارة" }, { status: 400 });
  }

  const adminClient = await createServiceClient();

  try {
    // ── The fields as they are now, for the audit row ──────────────────────
    const { data: existing, error: existingError } = await adminClient
      .from("profiles")
      .select("user_type, verified_at, metadata")
      .eq("id", userId)
      .maybeSingle();

    // A type change on an account whose current type cannot be read could be
    // an admin's demotion: refuse rather than skip the rule below (fail closed).
    if ((body.user_type !== undefined || body.metadata !== undefined) && existingError) {
      console.error("[admin/users/[id]] PATCH: reading the account before a type change failed:", existingError.code, existingError.message);
      return NextResponse.json({ error: STAFF_CHECK_UNAVAILABLE_AR }, { status: 503 });
    }
    // The same for a suspension: it must not reach an admin account unseen.
    if (changesSuspension && existingError) {
      console.error("[admin/users/[id]] PATCH: reading the account before a suspension failed:", existingError.code, existingError.message);
      return NextResponse.json({ error: STAFF_CHECK_UNAVAILABLE_AR }, { status: 503 });
    }

    // v9 OWN16-02: users.change_type can be switched on for a member; another
    // staff member's record stays with whoever manages the team.
    const existingType = (existing as { user_type?: unknown } | null)?.user_type;
    if (staffRecordNeedsStaffManage(existingType, body)) {
      const manage = await requireStaff("staff.manage");
      if (!manage.ok) return manage.response;
    }

    // TODO 3.5: an admin account is not suspended from here (demote it first,
    // as a freeze requires), so no suspension can lock the console out.
    if (body.status === "suspended" && (existing as { user_type?: unknown } | null)?.user_type === "admin") {
      return NextResponse.json({ error: "لا يمكن إيقاف حساب مشرف — أزل صلاحية الإشراف أولاً" }, { status: 400 });
    }

    // ── Demoting an admin: the last super admin stays (owner ٢١٠) ──────────
    // body.user_type is never "admin" here (refused above), so a change on an
    // admin account takes them out of staff.
    const leavesStaff =
      body.user_type !== undefined && (existing as { user_type?: unknown } | null)?.user_type === "admin";
    let staffChange: { previousRole: string | null; tableMissing: boolean } | null = null;
    if (leavesStaff) {
      const change = await checkStaffRoleChange(adminClient, { targetId: userId, targetIsAdmin: true, nextRole: null });
      if (!change.ok) {
        return NextResponse.json({ error: change.error }, { status: change.status });
      }
      staffChange = { previousRole: change.previousRole, tableMissing: change.tableMissing };
    }

    // ── l26 fix 1: never a second, empty firm / company for a member elsewhere ──
    // An account that works in another firm / company (active membership) and
    // owns none would get an empty one below, and the dashboards — which prefer
    // an owned row — would switch to it. Refused before any write, as the
    // account-type converter refuses (blocker `firm_membership`).
    if (typeof body.user_type === "string") {
      const elsewhere = await memberElsewhereWith(adminClient, body.user_type, userId);
      if (!elsewhere.ok) {
        console.error("[admin/users/[id]] PATCH: reading the account's memberships failed:", elsewhere.table, elsewhere.detail);
        return NextResponse.json({ error: membershipCheckFailedAr }, { status: 503 });
      }
      if (elsewhere.memberElsewhere) {
        return NextResponse.json({ error: memberElsewhereAr(body.user_type) }, { status: 409 });
      }
    }

    // ── Build update payload ───────────────────────────────────────────────
    const updateData: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (body.user_type !== undefined) {
      updateData.user_type = body.user_type;
    }

    if (body.metadata !== undefined) {
      updateData.metadata = body.metadata;
    }

    if (body.verified !== undefined) {
      updateData.verified_at = body.verified ? new Date().toISOString() : null;
    }

    // ── Update profile ─────────────────────────────────────────────────────
    const { data: updatedProfile, error: updateError } = await adminClient
      .from("profiles")
      .update(updateData)
      .eq("id", userId)
      .select("*")
      .single();

    if (updateError) {
      return dbErrorJson("admin/users/[id] PATCH", updateError);
    }

    const prior = (existing ?? {}) as Record<string, unknown>;

    // ── l26 (owner B6/B7): the firm / company row the new type needs ───────
    // A `firm` / `corporate` account without its firm_profiles /
    // business_profiles row answered 403/404 on every dashboard API. The row
    // is created right after the type write (entityRowOnTypeChange.ts says why
    // not before) and before anything else this PATCH does. No half state: if
    // it cannot be made, the type write is undone and the answer is an error.
    let entityRow: EntityRowOutcome | null = null;
    if (typeof body.user_type === "string") {
      entityRow = await ensureEntityRowWith(adminClient, body.user_type, userId);
      if (!entityRow.ok) {
        console.error("[admin/users/[id]] PATCH: creating the entity row failed:", entityRow.table, entityRow.detail);
        const { error: undoError } = await adminClient
          .from("profiles")
          .update(typeChangeUndo(prior, body))
          .eq("id", userId);
        await logAdminAction({
          actorId,
          action: "user_type_update_failed",
          targetType: "profile",
          targetId: userId,
          before: { user_type: prior.user_type ?? null },
          after: { user_type: body.user_type, entity_row: "failed", table: entityRow.table, undone: !undoError },
          metadata: { fields: ["user_type", "entity_row"] },
        });
        if (undoError) {
          console.error("[admin/users/[id]] PATCH: undoing the type change failed:", undoError.code, undoError.message);
          return NextResponse.json({ error: entityRowHalfDoneAr(body.user_type) }, { status: 500 });
        }
        return NextResponse.json({ error: entityRowFailedAr(body.user_type) }, { status: 500 });
      }
    }

    // A type change can add or remove a lawyer from the city pages (/lawyers/in).
    if (body.user_type !== undefined) revalidateLawyerCityPages();

    // ── The audit row's profile half (owner ٢١٠): the profile write is done ──
    const current = (updatedProfile ?? {}) as Record<string, unknown>;
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    if (body.user_type !== undefined) {
      before.user_type = prior.user_type ?? null;
      after.user_type = current.user_type ?? null;
      if (entityRow?.ok && entityRow.table) after.entity_row = entityRow.created ? "created" : "existing";
    }
    if (body.metadata !== undefined) {
      before.metadata = prior.metadata ?? null;
      after.metadata = current.metadata ?? null;
    }
    if (body.verified !== undefined) {
      before.verified_at = prior.verified_at ?? null;
      after.verified_at = current.verified_at ?? null;
    }

    // ── A demoted admin's role row goes (owner ٢١٠) ────────────────────────
    // Only after the demotion is written. public.staff_role() already ignores
    // a non-admin's row, but a row left behind would return with its old role
    // the day the account is promoted again. A failed delete is logged: the
    // demotion itself stands.
    if (staffChange && !staffChange.tableMissing) {
      const { error: staffDeleteError } = await adminClient
        .from("platform_staff")
        .delete()
        .eq("user_id", userId);
      before.staff_role = staffChange.previousRole;
      after.staff_role = staffDeleteError ? staffChange.previousRole : null;
      if (staffDeleteError) {
        console.error("[admin/users/[id]] PATCH: removing the demoted admin's staff role failed:", staffDeleteError.code, staffDeleteError.message);
      }
    }

    // ── Handle suspension ──────────────────────────────────────────────────
    // Owner ٢٥ (20261127_60): a suspension FREEZES, it never cancels. No
    // subscription is cancelled and the auth tier is not touched; the freeze
    // snapshots what is live, and the lift gives the suspended days back.
    // The ban is the one write that must succeed: if it fails nothing was
    // written and the audit row says so (user_suspension_failed). A freeze
    // that could not be recorded (migration missing, a failed write) does not
    // undo the ban — the account is suspended — and the audit row and the
    // answer say what happened to the freeze.
    if (body.status === "suspended" && terms) {
      after.ends_at = terms.endsAt;
      after.template = terms.template;
      after.reason = terms.reason;
      const suspensionFailed = async (detail: Record<string, unknown>) => {
        await logAdminAction({
          actorId,
          action: "user_suspension_failed",
          targetType: "profile",
          targetId: userId,
          before,
          after: { ...after, ...detail },
          metadata: { fields: Object.keys(after) },
        });
        return NextResponse.json({ error: "تعذّر إكمال الإيقاف" }, { status: 500 });
      };

      // 1. The ban + the gates' copy (one GoTrue call), then the open sessions.
      //    Before the freeze: the access is what must stop now.
      const ban = await suspendAccountWith(adminClient, {
        userId,
        actorId,
        nowIso: new Date().toISOString(),
        endsAt: terms.endsAt,
      });
      if (!ban.ok) {
        console.error("[admin/users/[id]] suspension: the GoTrue ban failed:", ban.error);
        return suspensionFailed({ banned: false, ban_error: ban.error, freeze: "not_attempted" });
      }
      after.banned = true;
      after.sessions = ban.sessions.state === "ended" ? ban.sessions.count : ban.sessions.state;
      if (ban.sessions.state === "failed") {
        console.error("[admin/users/[id]] suspension: ending the open sessions failed:", ban.sessions.error);
      }

      // 2. The freeze (owner ٢٥): nothing is cancelled.
      const freeze = await freezeEntitlementsWith(adminClient, { userId, actorId, reason: "admin" });
      if (freeze.state === "failed") {
        console.error("[admin/users/[id]] suspension: recording the freeze failed:", freeze.error);
      }
      after.freeze = freeze.state;
      if (freeze.state === "frozen") after.frozen_counts = freeze.counts;

      // 3. Owner س٢١٥: the terms on the freeze row, where the automatic lift
      //    finds them. Without them the ban still ends on time by itself.
      const recorded = await recordSuspensionTermsWith(adminClient, {
        userId,
        endsAt: terms.endsAt,
        template: terms.template,
        reason: terms.reason,
      });
      if (recorded.state === "failed") {
        console.error("[admin/users/[id]] suspension: recording its end and reason failed:", recorded.error);
      }
      after.terms = recorded.state;

      // 4. The account is told why, until when, and where to appeal.
      after.email = await sendSuspensionMail(adminClient, {
        userId,
        mail: suspensionEmailAr({ reason: terms.reason, endsAt: terms.endsAt }),
        tag: "account_suspended",
        idempotencyKey: `account-suspended-${userId}-${terms.endsAt}`,
        withAppealLink: true,
      });
    }

    // ── Lifting a suspension (TODO 3.5 + owner ٢٥) ─────────────────────────
    if (body.status === "active") {
      const lifted = await liftSuspensionWith(adminClient, { userId, actorId, nowIso: new Date().toISOString() });
      if (!lifted.ok) {
        console.error("[admin/users/[id]] lifting the suspension failed:", lifted.error);
        await logAdminAction({
          actorId,
          action: "user_unsuspension_failed",
          targetType: "profile",
          targetId: userId,
          before,
          after: { ...after, banned: "unchanged", error: lifted.error },
          metadata: { fields: Object.keys(after), reason: decisionReason },
        });
        return NextResponse.json(
          { error: lifted.status === 404 ? "المستخدم غير موجود" : "تعذّر رفع الإيقاف" },
          { status: lifted.status },
        );
      }
      after.banned = false;

      // The suspended days come back to what was frozen (owner ٢٥).
      const thaw = await thawEntitlementsWith(adminClient, { userId, actorId });
      if (thaw.state === "failed") {
        console.error("[admin/users/[id]] lifting: extending the frozen subscriptions failed:", thaw.error);
      }
      after.freeze = thaw.state;
      if (thaw.state === "lifted") {
        after.extended_days = thaw.extendedDays;
        after.extended = thaw.extended;
        // A device-limit suspension (owner ٤٠) ends with the devices reset:
        // the account verifies its devices again by e-mail code.
        if (thaw.reason === "device_limit") {
          const reset = await revokeLibraryDevice(userId, {}, "admin_reset", actorId);
          after.devices_reset = reset.ok ? reset.count : "failed";
        }
      }

      // Owner س٢١٥: the waiting appeals are answered by the lift.
      const closed = await closeAppealsWith(adminClient, {
        userId,
        status: "lifted",
        actorId,
        nowIso: new Date().toISOString(),
      });
      after.appeals_closed = closed ?? "failed";
      after.email = await sendSuspensionMail(adminClient, {
        userId,
        mail: suspensionLiftedEmailAr({
          automatic: false,
          extended: thaw.state === "lifted" && Object.values(thaw.extended ?? {}).some((n) => n > 0),
        }),
        tag: "account_unsuspended",
        idempotencyKey: `account-unsuspended-${userId}-${new Date().toISOString().slice(0, 16)}`,
        withAppealLink: false,
      });
    }

    await logAdminAction({
      actorId,
      action:
        body.status === "suspended"
          ? "user_suspended"
          : body.status === "active"
            ? "user_unsuspended"
            : body.user_type !== undefined
            ? "user_type_updated"
            : body.verified !== undefined
              ? body.verified
                ? "user_verified"
                : "user_verification_revoked"
              : "user_metadata_updated",
      targetType: "profile",
      targetId: userId,
      before,
      after,
      metadata: { fields: Object.keys(after), ...(decisionReason ? { reason: decisionReason } : {}) },
    });

    return NextResponse.json({
      success: true,
      message: "تم تحديث بيانات المستخدم بنجاح",
      data: updatedProfile,
      // Owner س٢١٥: whether the account was told (by e-mail) why and until when.
      ...(body.status === "suspended" || body.status === "active" ? { email: after.email ?? null } : {}),
    });
  } catch (err) {
    console.error("[admin/users/[id]] PATCH error:", err);
    return NextResponse.json(
      { error: "حدث خطأ أثناء تحديث بيانات المستخدم" },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/v1/admin/users/[id] — account deletion from the console (D6,
 * owner ٢٩٨). Four modes, one staff action (users.delete, super_admin only
 * in STAFF_MATRIX):
 *
 *   (no mode) / ?mode=freeze  «تجميد ثم حذف بعد ٦٠ يوماً» — the default. The
 *        account is frozen (it signs in only to /account-frozen), its public
 *        profile is hidden, and the daily /api/v1/cron/account-purge deletes it
 *        once 60 days have passed. An admin account is refused: demote it
 *        first. 503 before 20261026_70 runs.
 *   ?mode=cancel  «استعادة الحساب المجمّد» — cancels the freeze.
 *   ?mode=purge   «حذف نهائي الآن», body { confirm: «حذف نهائي» }, super_admin
 *        only. purgeNowWith runs the cron's own purgeAccountWith (the keep
 *        rules run inside the delete: firm rows to the firm owner, documents
 *        on a shared case kept, the buyer snapshotted onto paid invoices), so
 *        nothing here is a bare deleteUser — except before 20261026_70 runs,
 *        when the old immediate delete is kept as it was. The account is
 *        frozen in app_metadata before the purge, and stays frozen when the
 *        purge does not end it; when that cannot be written the request is
 *        cancelled (never a pending request on an open account).
 *   ?mode=purge_ban  «حذف نهائي + حظر دائم» (owner v9, decision 5, 16 Dec
 *        2026), body { confirm: «حظر دائم», reason }, super_admin only. The same
 *        purge, and the mobile, e-mail and licence number stay banned
 *        (account_ban_and_claim, 20270117_50: the ban, its audit row and the
 *        purge claim in one transaction). ?mode=purge is unchanged: it frees
 *        them and bans nobody. While a ban is open the account is neither
 *        restored nor purged by the ordinary modes (409).
 *   An auth user with no profiles row can be frozen and purged too (404 only
 *   when the id is in neither table). An admin's freeze is the
 *   administration's: the user cannot lift it from /account-frozen.
 *
 * Unchanged: an admin cannot delete his own account from here (the audit
 * row's actor would be gone), and the last super admin cannot be deleted
 * (Task 3.4); a deleted admin's platform_staff row goes with the auth user
 * (ON DELETE CASCADE).
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id: userId } = await params;

  const gate = await requireStaff("users.delete");
  if (!gate.ok) return gate.response;

  // UUIDs compare case-insensitively: an upper-cased form of one's own id is
  // the same account.
  if (userId.toLowerCase() === gate.userId.toLowerCase()) {
    return NextResponse.json({ error: "لا يمكنك حذف حسابك من لوحة الإدارة" }, { status: 400 });
  }

  const mode = request.nextUrl.searchParams.get("mode") ?? "freeze";
  if (mode !== "freeze" && mode !== "cancel" && mode !== "purge" && mode !== "purge_ban") {
    return NextResponse.json({ error: "وضع الحذف غير معروف" }, { status: 400 });
  }
  if (mode === "purge" && gate.role !== "super_admin") {
    return NextResponse.json({ error: STAFF_ONLY_AR }, { status: 403 });
  }
  if (mode === "purge_ban" && gate.role !== "super_admin") {
    return NextResponse.json({ error: STAFF_ONLY_AR }, { status: 403 });
  }

  const adminClient = await createServiceClient();

  try {
    // Who is being deleted, read first: afterwards the profile is gone and the
    // audit row is the only trace of it.
    const { data: profileRow, error: targetError } = await adminClient
      .from("profiles")
      .select("email, display_name, user_type")
      .eq("id", userId)
      .maybeSingle();

    // Unreadable: it could be the last super admin. Refuse rather than skip
    // the rule below (fail closed).
    if (targetError) {
      console.error("[admin/users/[id]] DELETE: reading the account failed:", targetError.code, targetError.message);
      return NextResponse.json({ error: STAFF_CHECK_UNAVAILABLE_AR }, { status: 503 });
    }

    // An auth user with no profiles row (a sign-up that never finished) is
    // still an account to freeze or purge: read it from auth. Only an id that
    // is in neither is "not found". No profile means no user_type, so never an
    // admin (an admin's role lives on profiles + platform_staff).
    let target: { email: string | null; display_name: string | null; user_type: string | null; no_profile?: true } | null =
      profileRow ?? null;
    if (!target) {
      const { data: authUser, error: authUserError } = await adminClient.auth.admin.getUserById(userId);
      if (authUser?.user) {
        // release 18: the audit row never records the no-email placeholder
        target = { email: realEmailOrNull(authUser.user.email), display_name: null, user_type: null, no_profile: true };
      } else if (authUserError && !/not.?found/i.test(authUserError.message ?? "") && authUserError.status !== 404) {
        console.error("[admin/users/[id]] DELETE: reading the auth user failed:", authUserError.message);
        return NextResponse.json({ error: STAFF_CHECK_UNAVAILABLE_AR }, { status: 503 });
      }
    }

    // ── restore a frozen account ──────────────────────────────────────────
    if (mode === "cancel") {
      if (await openAccountBanWith(adminClient, userId)) {
        return NextResponse.json({ error: BANNED_NO_RESTORE_AR }, { status: 409 });
      }
      const restored = await cancelAccountFreezeWith(adminClient, { userId, actorId: gate.userId });
      if (!restored.ok) {
        return NextResponse.json({ error: restored.error }, { status: restored.status });
      }
      await logAdminAction({
        actorId: gate.userId,
        action: "user_deletion_cancelled",
        targetType: "profile",
        targetId: userId,
        before: target ? { ...target, deletion: "frozen" } : null,
        after: { deletion: restored.cancelled ? "cancelled" : "none" },
      });
      return NextResponse.json({ success: true, message: "استُعيد الحساب وأُلغي طلب حذفه" });
    }

    if (!target) {
      return NextResponse.json({ error: "المستخدم غير موجود" }, { status: 404 });
    }

    // ── the default: freeze for 60 days ───────────────────────────────────
    if (mode === "freeze") {
      if (target.user_type === "admin") {
        return NextResponse.json(
          { error: "حساب مشرف: أزل صلاحية الإدارة أولاً، ثم جمّد الحساب" },
          { status: 400 },
        );
      }
      const frozen = await freezeAccountWith(adminClient, { userId, actorId: gate.userId, reason: "admin" });
      if (!frozen.ok) {
        return NextResponse.json({ error: frozen.error }, { status: frozen.status });
      }
      await logAdminAction({
        actorId: gate.userId,
        action: "user_deletion_requested",
        targetType: "profile",
        targetId: userId,
        before: target,
        after: { deletion: "frozen", purge_after: frozen.request?.purge_after ?? null },
      });
      return NextResponse.json({
        success: true,
        message: "جُمِّد الحساب، ويُحذف نهائياً بعد ٦٠ يوماً ما لم يُستعد",
        data: { purgeAfter: frozen.request?.purge_after ?? null },
      });
    }

    // ── purge now (super_admin, typed confirmation) ───────────────────────
    const body = (await request.json().catch(() => null)) as { confirm?: unknown; reason?: unknown } | null;
    const ban = mode === "purge_ban" ? parseBanReason(body?.reason) : null;
    if (ban) {
      if (!phraseMatches(body?.confirm, ADMIN_BAN_CONFIRM_AR)) {
        return NextResponse.json({ error: `اكتب «${ADMIN_BAN_CONFIRM_AR}» لتأكيد الحذف والحظر` }, { status: 400 });
      }
      if (!ban.ok) return NextResponse.json({ error: ban.error }, { status: 400 });
      if (target.user_type === "admin") return NextResponse.json({ error: ADMIN_BAN_TEAM_AR }, { status: 409 });
    } else if (!phraseMatches(body?.confirm, ADMIN_PURGE_CONFIRM_AR)) {
      return NextResponse.json({ error: `اكتب «${ADMIN_PURGE_CONFIRM_AR}» لتأكيد الحذف النهائي` }, { status: 400 });
    } else if (await openAccountBanWith(adminClient, userId)) {
      return NextResponse.json({ error: BANNED_PURGE_AR }, { status: 409 });
    }

    // The last super admin stays (owner ٢١٠): 400, or 503 when unreadable.
    // Only an admin holds a role, so deleting anyone else reads nothing here.
    let previousRole: string | null = null;
    if (target?.user_type === "admin") {
      const change = await checkStaffRoleChange(adminClient, { targetId: userId, targetIsAdmin: true, nextRole: null });
      if (!change.ok) {
        return NextResponse.json({ error: change.error }, { status: change.status });
      }
      previousRole = change.previousRole;
    }

    // With the ban, the claim is made in the same transaction as the ban row.
    const order = ban?.ok ? await banAndClaimWith(adminClient, { actorId: gate.userId, userId, reason: ban.reason }) : null;
    if (order && !order.ok) {
      return NextResponse.json({ error: order.error }, { status: order.status });
    }
    const { data: claimedId, error: claimError } = order
      ? { data: order.requestId, error: null }
      : await adminClient.rpc("account_purge_claim_user", {
          p_user: userId,
          p_actor: gate.userId,
        });
    if (claimError && !isMissingAccountDeletionSchema(claimError.code)) {
      const status = claimError.code === "55000" ? 409 : 500;
      return NextResponse.json({ error: deletionErrorAr(claimError.message) }, { status });
    }

    if (claimError) {
      // Before 20261026_70: the old immediate delete, as it was (cascades to
      // profiles, subscriptions, lawyer_profiles etc.).
      const { error: deleteError } = await adminClient.auth.admin.deleteUser(userId);
      if (deleteError) {
        return dbErrorJson("admin/users/[id] DELETE", deleteError);
      }
    } else {
      // The account is frozen (app_metadata) before the purge runs and stays
      // frozen when it survives it — never a pending request on an account
      // that still opens the platform.
      const now = await purgeNowWith(adminClient, { requestId: claimedId as string, userId, actorId: gate.userId });
      if (!now.ok) {
        const { run } = now;
        // The request was cancelled and the account stays active: the ban goes too.
        const lifted = order && !now.frozen
          ? await liftAccountBanWith(adminClient, {
              actorId: gate.userId,
              banId: order.banId,
              reason: "أُلغي تلقائياً: لم يُحذف الحساب وبقي نشطاً",
              identifier: null,
            })
          : null;
        await logAdminAction({
          actorId: gate.userId,
          action: "user_deletion_blocked",
          targetType: "profile",
          targetId: userId,
          before: { ...target, staff_role: previousRole },
          after: {
            outcome: run.outcome,
            reason: run.reason ?? null,
            frozen: now.frozen,
            ...(order ? { ban_id: order.banId, banned: !lifted?.ok } : {}),
          },
        });
        const error = !now.frozen
          ? "لم يُحذف الحساب، وتعذّر تجميده، فأُلغي طلب الحذف وبقي الحساب نشطاً. أعد المحاولة لاحقاً."
          : run.outcome === "blocked"
            ? purgeBlockedAr(run.reason)
            :"تعذّر إكمال الحذف الآن، وبقي الحساب مجمّداً. أعد المحاولة لاحقاً.";
        const banNote = !order || lifted?.ok ? "" : ` ${BAN_KEPT_AR}`;
        return NextResponse.json({ error: `${error}${banNote}` }, { status: run.outcome === "blocked" ? 409 : 500 });
      }
    }

    // A deleted lawyer leaves the city pages (/lawyers/in) at once.
    revalidateLawyerCityPages();

    await logAdminAction({
      actorId: gate.userId,
      action: "user_deleted",
      targetType: "profile",
      targetId: userId,
      before: { ...target, staff_role: previousRole },
      after: order ? { ban_id: order.banId, banned: order.identifiers } : null,
    });

    return NextResponse.json({
      success: true,
      message: order
        ? `حُذف الحساب نهائياً، وحُظر التسجيل من جديد بما كان عليه: ${bannedIdentifiersAr(order.identifiers)}.`
        : "تم حذف المستخدم نهائياً",
    });
  } catch (err) {
    console.error("[admin/users/[id]] DELETE error:", err);
    return NextResponse.json(
      { error: "حدث خطأ أثناء حذف المستخدم" },
      { status: 500 },
    );
  }
}
