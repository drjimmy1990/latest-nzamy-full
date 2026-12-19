import { applyLicenceBenefits, checkLicenceOverride } from "@/lib/admin/licenceOverrideServer";
import { requireStaff } from "@/lib/access-control";
import { readAccountBanWith } from "@/lib/accountDeletion/accountBanServer";
import {
  RESTORE_ACCESS_FAILED_AR,
  RESTORE_BAN_UNKNOWN_AR,
  finishRestoreWith,
  restoreDoneAr,
} from "@/lib/accountSuspension/restoreSuspended";
import { sendSuspensionMail } from "@/lib/accountSuspension/suspensionMail";
import { isUuid } from "@/lib/admin/viewAsCore";
import { BANNED_NO_RESTORE_AR } from "@/lib/auth/accountBan";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { suspensionLiftedEmailAr } from "@/lib/auth/suspensionTerms";
import { revokeLibraryDevice } from "@/lib/library/deviceLimitServer";
import { parseControl, readNewMember, members } from "@/lib/admin/teamControl";
import { realEmailOrNull } from "@/lib/auth/noEmail";
import { noStore } from "@/lib/auth/staffMfaRoute";
import { adminMfaMode } from "@/lib/auth/staffMfa";
import { ownerTotpRefusal as checkOwner } from "@/lib/auth/ownerTotpGate";
import { createServiceClient } from "@/lib/supabase/server";

const unavailable = () => noStore({ error: "تعذّر تحميل أدوات الفريق. راجع تهيئة الإصدار." }, 503);

export async function GET(request: Request) {
  const gate = await requireStaff("staff.manage");
  if (!gate.ok) return gate.response;
  if (gate.role !== "super_admin") return noStore({ error: "للمشرف الرئيسي فقط" }, 403);
  const refusal = await checkOwner(gate.userId);
  if (refusal) return refusal;
  const id = new URL(request.url).searchParams.get("id");
  const db = await createServiceClient();
  if (id !== null) {
    if (!isUuid(id)) return noStore({ error: "حساب غير صالح" }, 400);
    const { data, error } = await db
      .from("admin_audit_events")
      .select("action,metadata,created_at,actor_id")
      .eq("target_type", "user")
      .eq("target_id", id)
      .in("action", [
        "team_account_prepared",
        "team_member",
        "team_plan",
        "team_license",
        "team_email",
        "team_restore_phone",
        "team_arrears",
        "team_phone",
        "phone_verified_manually",
      ])
      .order("created_at", { ascending: false })
      .limit(10);
    return error ? unavailable() : noStore({ history: data });
  }
  const { data, error } = await db.from("team_controls").select("user_id,member,address,enabled,tasks,updated_at");
  return error ? unavailable() : noStore({ rows: data, required: adminMfaMode(process.env) === "required" });
}

export async function POST(request: Request) {
  const gate = await requireStaff("staff.manage");
  if (!gate.ok) return gate.response;
  if (gate.role !== "super_admin") return noStore({ error: "للمشرف الرئيسي فقط" }, 403);
  const refusal = await checkOwner(gate.userId);
  if (refusal) return refusal;
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return noStore({ error: "طلب غير صالح" }, 415);
  const body = await request.json().catch(() => null);
  if (body?.op === "prepare") {
    const account = readNewMember(body);
    if (!account || adminMfaMode(process.env) !== "required")
      return noStore({ error: "راجع البريد والتأكيد وكلمة المرور وحالة المصادقة." }, 400);
    const db = await createServiceClient();
    const found = await db.from("team_controls").select("member").eq("member", account.member).maybeSingle();
    if (found.error) return unavailable();
    if (found.data) return noStore({ error: "العضو مربوط بالفعل." }, 409);
    const user_type = ["ashraf", "rami"].includes(account.member) ? "individual" : "lawyer";
    const { data, error } = await db.auth.admin.createUser({
      email: account.address,
      password: account.password,
      email_confirm: true,
      // owner v10 (19 Dec 2026): handle_new_user() names the profile from full_name
      user_metadata: { full_name: members[account.member], display_name: members[account.member], user_type },
    });
    if (error || !data.user)
      return noStore({ error: "تعذر إنشاء حساب جديد. لا تتم إعادة ضبط أي حساب قائم." }, 409);
    const named = await db
      .from("profiles")
      .update({ display_name: members[account.member] })
      .eq("id", data.user.id);
    if (named.error) console.error("[admin/team-controls] writing the member's name failed:", named.error.code);
    await logAdminAction({
      actorId: gate.userId,
      action: "team_account_prepared",
      targetType: "user",
      targetId: data.user.id,
      metadata: { member: account.member, reason: account.reason },
    });
    return noStore({ id: data.user.id });
  }
  const parsed = parseControl(body);
  if (
    !parsed ||
    typeof body.id !== "string" ||
    !isUuid(body.id) ||
    body.id.toLowerCase() === gate.userId.toLowerCase() ||
    (parsed.payload.op === "email" && !realEmailOrNull(parsed.payload.value))
  )
    return noStore({ error: "راجع الحساب والبيانات والتأكيد وسبب الإجراء." }, 400);
  if (parsed.payload.op === "member" && adminMfaMode(process.env) !== "required")
    return noStore({ error: "يلزم فرض المصادقة الثنائية على الإدارة قبل ربط الفريق." }, 409);
  const db = await createServiceClient();
  const licence = parsed.payload.op === "license";
  const userId = body.id.toLowerCase();
  if (licence) {
    const refusal = await checkLicenceOverride(db, userId, parsed.payload.value ?? "");
    if (refusal) return noStore({ error: refusal.error }, refusal.status);
  }
  const restore = parsed.payload.op === "restore_phone";
  if (restore) {
    // owner v10 (19 Dec 2026): a permanent ban is never opened from here; 20270121_41 refuses it too
    const ban = await readAccountBanWith(db, userId);
    if (ban === "banned") return noStore({ error: BANNED_NO_RESTORE_AR }, 409);
    if (ban === "unknown") return noStore({ error: RESTORE_BAN_UNKNOWN_AR }, 503);
  }
  const { data, error } = await db.rpc("team_control_change", {
    p_actor: gate.userId,
    p_user: body.id,
    p_reason: parsed.reason,
    p_input: parsed.payload,
  });
  if (error && !["23514", "23505", "22P02"].includes(error.code)) return unavailable();
  if (error || data !== true)
    return noStore({ error: "لم يُحفظ التغيير. تحقّق من هوية الحساب وحالته والبيانات الحالية." }, 409);
  if (licence) {
    const message = await applyLicenceBenefits(db, gate.userId, userId);
    return noStore({ ok: true, message });
  }
  if (restore) {
    // the SQL verified the mobile and cleared the sign-in ban; the rest of the suspension ends here
    const nowIso = new Date().toISOString();
    const restored = await finishRestoreWith(
      db,
      { userId, actorId: gate.userId, nowIso },
      {
        resetDevices: async () => (await revokeLibraryDevice(userId, {}, "admin_reset", gate.userId)).ok,
        sendNotice: (extended) =>
          sendSuspensionMail(db, {
            userId,
            mail: suspensionLiftedEmailAr({ automatic: false, extended }),
            tag: "account_unsuspended",
            idempotencyKey: `account-unsuspended-${userId}-${nowIso.slice(0, 16)}`,
            withAppealLink: false,
          }),
      },
    );
    if (!restored.ok) console.error("[admin/team-controls] finishing the restore failed:", restored.error);
    await logAdminAction({
      actorId: gate.userId,
      action: restored.ok ? "user_unsuspended" : "user_unsuspension_failed",
      targetType: "profile",
      targetId: userId,
      after: restored.after,
      metadata: { reason: parsed.reason, via: "team_restore_phone", not_done: restored.notDone },
    });
    if (!restored.ok) return noStore({ error: RESTORE_ACCESS_FAILED_AR }, 500);
    return noStore({ ok: true, message: restoreDoneAr(restored.notDone) });
  }
  return noStore({ ok: true });
}
