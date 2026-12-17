import { requireStaff } from "@/lib/access-control";
import { isUuid } from "@/lib/admin/viewAsCore";
import { RESET_ANSWER, parseResetReason, resetAuthenticatorWith } from "@/lib/auth/authenticatorReset";
import { ownerTotpRefusal } from "@/lib/auth/ownerTotpGate";
import { hasVerifiedFactor, isTeamAccount } from "@/lib/auth/staffMfa";
import { noStore } from "@/lib/auth/staffMfaRoute";
import { sendStaffSecurityNotice } from "@/lib/auth/staffMfaServer";
import { createServiceClient } from "@/lib/supabase/server";

/**
 * /api/v1/admin/users/[id]/authenticator — release 30, M3 (owner v9 OWN16-02):
 * a team member who lost the authenticator app and the backup codes.
 *
 *   GET   is this a team account, and has it an authenticator (the card)
 *   POST  { reason } resets it: src/lib/auth/authenticatorReset.ts says in what
 *         order and why the password alone never becomes enough
 *
 * The super admin only, never for his own account; the POST needs his own session
 * opened with the app. The database function checks the actor again.
 */
export const dynamic = "force-dynamic";

const UNREADABLE = { error: "تعذّر قراءة حالة تطبيق المصادقة الآن." };
type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const gate = await requireStaff("staff.manage");
  if (!gate.ok) return gate.response;
  if (gate.role !== "super_admin") return noStore(RESET_ANSWER.not_authorized.body, 403);
  const { id } = await params;
  if (!isUuid(id)) return noStore({ error: "حساب غير صالح" }, 400);

  const db = await createServiceClient();
  const [profile, linked] = await Promise.all([
    db.from("profiles").select("user_type").eq("id", id).maybeSingle(),
    db.from("team_controls").select("user_id").eq("user_id", id).maybeSingle(),
  ]);
  if (profile.error || linked.error) {
    console.error("[admin/users/authenticator] reading the account failed:", (profile.error ?? linked.error)?.code);
    return noStore(UNREADABLE, 503);
  }
  const team = (profile.data as { user_type?: unknown } | null)?.user_type === "admin" || !!linked.data;
  if (!team || id.toLowerCase() === gate.userId.toLowerCase()) return noStore({ team: false });
  const { data, error } = await db.auth.admin.getUserById(id);
  if (error || !data?.user) {
    console.error("[admin/users/authenticator] reading the sign-in record failed:", error?.message);
    return noStore(UNREADABLE, 503);
  }
  return noStore({ team: true, enrolled: hasVerifiedFactor(data.user), required: isTeamAccount(data.user) });
}

export async function POST(request: Request, { params }: Params) {
  const gate = await requireStaff("staff.manage");
  if (!gate.ok) return gate.response;
  if (gate.role !== "super_admin") return noStore(RESET_ANSWER.not_authorized.body, 403);
  const refusal = await ownerTotpRefusal(gate.userId);
  if (refusal) return refusal;
  const { id } = await params;
  if (!isUuid(id)) return noStore({ error: "حساب غير صالح" }, 400);
  if (id.toLowerCase() === gate.userId.toLowerCase()) return noStore(RESET_ANSWER.self.body, RESET_ANSWER.self.status);
  const reason = parseResetReason(await request.json().catch(() => null));
  if (!reason) return noStore(RESET_ANSWER.invalid.body, RESET_ANSWER.invalid.status);

  const admin = await createServiceClient();
  const reply = await resetAuthenticatorWith({
    mark: async () => {
      const { data, error } = await admin.rpc("staff_authenticator_reset", { p_actor: gate.userId, p_user: id, p_reason: reason });
      if (error) console.error("[admin/users/authenticator] the reset failed:", error.code, error.message);
      return { data, errorCode: error ? (error.code ?? "unknown") : null };
    },
    readMember: async () => {
      const { data, error } = await admin.auth.admin.getUserById(id);
      if (error || !data?.user) {
        console.error("[admin/users/authenticator] reading the member failed:", error?.message);
        return null;
      }
      return { email: data.user.email ?? null, factorIds: (data.user.factors ?? []).map((f) => f.id) };
    },
    removeFactor: async (factorId) => {
      const { error } = await admin.auth.admin.mfa.deleteFactor({ id: factorId, userId: id });
      if (error) console.error("[admin/users/authenticator] removing an authenticator failed:", error.message);
      return !error;
    },
    tellMember: (email) =>
      sendStaffSecurityNotice(
        email,
        "أُعيد تعيين تطبيق المصادقة في حسابك",
        "أعاد المشرف الرئيسي تعيين تطبيق المصادقة في حسابك وانتهت كل جلساتك. ادخل بكلمة المرور واربط تطبيق مصادقة جديداً. إن لم تطلب ذلك فأبلغ المشرف الرئيسي فوراً.",
      ),
  });
  return noStore(reply.body, reply.status);
}
