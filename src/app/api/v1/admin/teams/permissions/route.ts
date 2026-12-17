import { requireStaff } from "@/lib/access-control";
import { PERMISSIONS_ANSWER, parsePermissionsBody, permissionLists, permissionsOn } from "@/lib/admin/staffPermissions";
import { isUuid } from "@/lib/admin/viewAsCore";
import { ownerTotpRefusal } from "@/lib/auth/ownerTotpGate";
import { noStore } from "@/lib/auth/staffMfaRoute";
import { toStaffAccess, type StaffRole } from "@/lib/auth/staffRoles";
import { createServiceClient } from "@/lib/supabase/server";

/**
 * /api/v1/admin/teams/permissions — owner package v9, OWN16-02: the super
 * admin switches one member's permissions on top of their role.
 *
 *   GET ?userId=  the member's role, the switches that are on, and the version
 *                 a save must send back. `ready` false: 20270118_10 has not run.
 *   PUT { userId, role, on[], version, reason }
 *                 `on` is every switch that is on; what is stored is the
 *                 difference from the member's role.
 *
 * Both need requireStaff("staff.manage") (an action no switch can give) and the
 * super_admin role itself; a save also needs a session opened with the
 * authenticator app. The database function checks the actor again, refuses the
 * caller's own account and a stale version, and writes the audit row in the
 * same transaction.
 */
function superAdminRefusal(role: StaffRole) {
  return role === "super_admin"
    ? null
    : noStore({ error: PERMISSIONS_ANSWER.not_authorized.error, code: "forbidden_for_role" }, 403);
}

const missingFunction = (error: { code?: string }) => error.code === "PGRST202" || error.code === "42883";

export async function GET(request: Request) {
  const gate = await requireStaff("staff.manage");
  if (!gate.ok) return gate.response;
  const notSuper = superAdminRefusal(gate.role);
  if (notSuper) return notSuper;
  const userId = new URL(request.url).searchParams.get("userId") ?? "";
  if (!isUuid(userId)) return noStore({ error: "حساب غير صالح" }, 400);
  const db = await createServiceClient();
  const { data, error } = await db.from("platform_staff").select("*").eq("user_id", userId).maybeSingle();
  if (error) {
    console.error("[admin/teams/permissions] reading the member failed:", error.code, error.message);
    return noStore({ error: "تعذّر قراءة صلاحيات العضو الآن." }, 503);
  }
  const row = data as Record<string, unknown> | null;
  const access = toStaffAccess(row?.staff_role, row?.extra_actions, row?.revoked_actions);
  if (!row || !access) return noStore({ error: PERMISSIONS_ANSWER.not_staff.error }, 404);
  return noStore({
    role: access.role,
    on: permissionsOn(access),
    version: typeof row.permissions_updated_at === "string" ? row.permissions_updated_at : null,
    ready: Array.isArray(row.extra_actions),
  });
}

export async function PUT(request: Request) {
  const gate = await requireStaff("staff.manage");
  if (!gate.ok) return gate.response;
  const refusal = superAdminRefusal(gate.role) ?? (await ownerTotpRefusal(gate.userId));
  if (refusal) return refusal;

  const input = parsePermissionsBody(await request.json().catch(() => null));
  if (!input) return noStore({ error: PERMISSIONS_ANSWER.invalid.error }, 400);

  const db = await createServiceClient();
  const { data: row, error: readError } = await db
    .from("platform_staff")
    .select("staff_role")
    .eq("user_id", input.userId)
    .maybeSingle();
  if (readError) {
    console.error("[admin/teams/permissions] reading the member failed:", readError.code, readError.message);
    return noStore({ error: "تعذّر قراءة بيانات العضو الآن. لم يتغيّر شيء." }, 503);
  }
  const role = (row as { staff_role?: unknown } | null)?.staff_role;
  if (role === undefined) return noStore({ error: PERMISSIONS_ANSWER.not_staff.error }, 404);
  if (role !== input.role) return noStore({ error: PERMISSIONS_ANSWER.stale.error }, 409);

  const { extra, revoked } = permissionLists(input.role, input.on);
  const args = {
    p_actor: gate.userId,
    p_user: input.userId,
    p_reason: input.reason,
    p_extra: extra,
    p_revoked: revoked,
    p_version: input.version,
  };
  // With the role the two lists were computed for, so a role changed between the
  // read above and the write answers «stale». Before 20270119_54: as it was.
  let { data, error } = await db.rpc("staff_permissions_change", { ...args, p_role: input.role });
  if (error && missingFunction(error)) ({ data, error } = await db.rpc("staff_permissions_change", args));
  if (error) {
    console.error("[admin/teams/permissions] the change failed:", error.code, error.message);
    const missing = missingFunction(error);
    return noStore(
      { error: missing ? "تخصيص الصلاحيات يعمل بعد تطبيق تحديث قاعدة البيانات." : "تعذّر حفظ الصلاحيات. لم يتغيّر شيء." },
      503,
    );
  }
  if (data === "ok" || data === "unchanged") return noStore({ success: true, changed: data === "ok" });
  const answer = PERMISSIONS_ANSWER[String(data)] ?? { status: 500, error: "تعذّر حفظ الصلاحيات. لم يتغيّر شيء." };
  return noStore({ error: answer.error }, answer.status);
}
