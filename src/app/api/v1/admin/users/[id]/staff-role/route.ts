import { requireStaff } from "@/lib/access-control";
import { readActiveRequest } from "@/lib/accountDeletion/accountDeletionServer";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { inviteeMetadata } from "@/lib/auth/existingAccount";
import { realEmailOrNull } from "@/lib/auth/noEmail";
import { ownerTotpRefusal } from "@/lib/auth/ownerTotpGate";
import { checkStaffRoleChange, readStaffRoleOf } from "@/lib/auth/platformStaffServer";
import { INVALID_STAFF_ROLE_AR, OWN_ROLE_AR, STAFF_ROLES_NOT_READY_AR, STAFF_ROLE_LABELS_AR, isSameAccount } from "@/lib/auth/staffManagement";
import { noStore } from "@/lib/auth/staffMfaRoute";
import { toStaffRole } from "@/lib/auth/staffRoles";
import { revalidateLawyerCityPages } from "@/lib/lawyers/cityPagesCache";
import { parseReason } from "@/lib/libraryAccessAdmin";
import { createServiceClient } from "@/lib/supabase/server";

/**
 * /api/v1/admin/users/[id]/staff-role — the account's role in Nezamy's team,
 * from its own page (owner v9 OWN15-02 item 3, 16 Dec 2026).
 *
 *   GET   → { staffRole } (null: not in the team)
 *   PATCH { staffRole, reason } — gives an account a role (it becomes a staff
 *         account) or changes a member's role.
 *
 * The super admin alone, signed in with the authenticator app — what editing
 * a member's permissions asks for (teams/permissions). The role rules are the
 * team page's own: nobody changes his own role and the last super admin stays
 * one (checkStaffRoleChange). The reason is mandatory and kept in the audit
 * row. Taking an account OUT of the team, and the per-member permissions, stay
 * where they are («الفريق»). After review (17 Dec 2026): an account waiting
 * for its deletion (requested, purging or blocked) gets no role until that
 * request is cancelled.
 */

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SUPER_ONLY_AR = "تغيير أدوار الفريق للمشرف الرئيسي وحده.";
const UNAVAILABLE_AR = "تعذّر حفظ الدور الآن. لم يتغيّر شيء — أعد المحاولة.";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const gate = await requireStaff("staff.manage");
  if (!gate.ok) return gate.response;
  if (gate.role !== "super_admin") return noStore({ error: SUPER_ONLY_AR }, 403);
  const id = (await params).id.toLowerCase();
  if (!UUID.test(id)) return noStore({ error: "معرّف المستخدم غير صالح" }, 400);
  const read = await readStaffRoleOf(await createServiceClient(), id);
  if (read.status !== "ok") return noStore({ error: read.status === "table_missing" ? STAFF_ROLES_NOT_READY_AR : "تعذّر قراءة دور الحساب الآن." }, 503);
  return noStore({ staffRole: read.role });
}

export async function PATCH(request: Request, { params }: Params) {
  const gate = await requireStaff("staff.manage");
  if (!gate.ok) return gate.response;
  if (gate.role !== "super_admin") return noStore({ error: SUPER_ONLY_AR }, 403);
  const refusal = await ownerTotpRefusal(gate.userId);
  if (refusal) return refusal;

  const id = (await params).id.toLowerCase();
  if (!UUID.test(id)) return noStore({ error: "معرّف المستخدم غير صالح" }, 400);
  const body = (await request.json().catch(() => null)) as { staffRole?: unknown; reason?: unknown } | null;
  const nextRole = toStaffRole(body?.staffRole);
  if (!nextRole) return noStore({ error: INVALID_STAFF_ROLE_AR }, 400);
  const why = parseReason(body?.reason);
  if (!why.ok) return noStore({ error: why.error }, 400);
  if (isSameAccount(id, gate.userId)) return noStore({ error: OWN_ROLE_AR }, 400);

  const db = await createServiceClient();
  const { data, error: readError } = await db.from("profiles").select("user_type, email, metadata").eq("id", id).maybeSingle();
  if (readError) {
    console.error("[admin/users/staff-role] reading the account failed:", readError.code);
    return noStore({ error: UNAVAILABLE_AR }, 503);
  }
  const account = data as { user_type: string | null; email: string | null; metadata: unknown } | null;
  if (!account) return noStore({ error: "المستخدم غير موجود" }, 404);
  const isStaff = account.user_type === "admin";
  if (!isStaff && !realEmailOrNull(account.email)) return noStore({ error: "يلزم بريد إلكتروني حقيقي على الحساب قبل ضمّه إلى الفريق." }, 409);
  // an account on its way to deletion is not given a role (the purge does not look at roles)
  const pending = await readActiveRequest(db, id);
  if (!pending.ok && !pending.schemaMissing) return noStore({ error: UNAVAILABLE_AR }, 503);
  if (pending.ok && pending.request) return noStore({ error: "هذا الحساب ينتظر الحذف. ألغِ طلب الحذف أولًا ثم امنحه الدور." }, 409);

  const change = await checkStaffRoleChange(db, { targetId: id, targetIsAdmin: isStaff, nextRole });
  if (!change.ok) return noStore({ error: change.error }, change.status);
  if (change.tableMissing) return noStore({ error: STAFF_ROLES_NOT_READY_AR }, 503);
  if (isStaff && change.previousRole === nextRole) return noStore({ success: true, staffRole: nextRole, message: "الدور لم يتغيّر" });

  // The role row first (as the team page writes it): the account is never an admin without the role chosen.
  const { error: roleError } = await db
    .from("platform_staff")
    .upsert({ user_id: id, staff_role: nextRole, granted_by: gate.userId, granted_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (roleError) {
    console.error("[admin/users/staff-role] writing the role failed:", roleError.code);
    return noStore({ error: UNAVAILABLE_AR }, 503);
  }
  if (!isStaff) {
    const { error: typeError } = await db
      .from("profiles")
      .update({ user_type: "admin", metadata: { ...inviteeMetadata(account.metadata, { role: STAFF_ROLE_LABELS_AR[nextRole], department: "الإدارة" }), status: "active" }, updated_at: new Date().toISOString() })
      .eq("id", id);
    if (typeError) {
      console.error("[admin/users/staff-role] making the account staff failed:", typeError.code);
      // an account that is not staff keeps no role waiting for the day it becomes one
      const { error: undoError } = await db.from("platform_staff").delete().eq("user_id", id);
      if (undoError) console.error("[admin/users/staff-role] removing the unused role failed:", undoError.code);
      return noStore({ error: UNAVAILABLE_AR }, 503);
    }
    // a lawyer who joins the team leaves the city pages (/lawyers/in), as on any type change
    revalidateLawyerCityPages();
  }

  await logAdminAction({
    actorId: gate.userId,
    action: isStaff ? "staff_role_updated" : "staff_member_promoted",
    targetType: "profile",
    targetId: id,
    before: { user_type: account.user_type, staff_role: change.previousRole },
    after: { user_type: "admin", staff_role: nextRole },
    metadata: { reason: why.reason },
  });
  return noStore({ success: true, staffRole: nextRole, message: isStaff ? "تم تغيير دور العضو." : "انضمّ الحساب إلى فريق نظامي بالدور المختار." });
}
