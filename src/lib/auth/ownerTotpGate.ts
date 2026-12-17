import type { NextResponse } from "next/server";
import { noStore, readStaffMfaCaller } from "@/lib/auth/staffMfaRoute";
import { hasVerifiedTotp } from "@/lib/auth/staffMfa";

/**
 * After requireStaff("staff.manage"): this very session was opened with the
 * authenticator app (aal2, a verified TOTP factor). The team controls and the
 * per-member permissions both need it. Null = go on.
 */
export async function ownerTotpRefusal(userId: string): Promise<NextResponse | null> {
  const c = await readStaffMfaCaller();
  if (!c.ok) return c.response;
  if (!c.isStaff || c.user.id !== userId || c.aal !== "aal2" || !hasVerifiedTotp(c.user))
    return noStore({ error: "يلزم تأكيد الدخول عبر تطبيق المصادقة." }, 403);
  return null;
}
