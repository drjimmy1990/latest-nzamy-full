/**
 * adminMfaBanner.ts — when the admin console shows that two-step sign-in is
 * NOT enforced (batch l14; owner package of 23 Nov, 00 §٢-٣ and 11 §٦:
 * «المصادقة الثنائية للأدمن مبنية، لكن الإلزام بمتغير ADMIN_MFA_ENFORCE=required
 * وهو افتراضيًا غير مُلزِم»). The switch itself is unchanged (staffMfa.ts,
 * server env); this only makes its OFF state impossible to miss: a banner on
 * the console's home and on «الأمان والحماية», read from
 * GET /api/v1/auth/mfa/status.
 *
 * Pure, with relative `.ts` imports only: `node --test` loads it.
 */
import { adminPageAllowed } from "./adminNavAccess.ts";
import { STAFF_MFA_PATH } from "./staffMfa.ts";
import type { StaffRole } from "./staffRoles.ts";

export const ADMIN_MFA_OFF_TITLE_AR = "إلزام التحقق بخطوتين لحسابات الإدارة متوقف";
export const ADMIN_MFA_OFF_BODY_AR =
  "أي حساب إدارة لم يربط تطبيق مصادقة يدخل إلى اللوحة بكلمة المرور وحدها. " +
  "ويُشغَّل الإلزام من إعدادات الخادم بطلب إلى الفريق التقني، بعد أن يفعّل كل مسؤول التحقق بخطوتين لحسابه.";
export const ADMIN_MFA_PAGE_HREF = "/dashboard/admin/security?tab=two_factor";

/**
 * Where the banner's «التحقق بخطوتين لحسابك» link goes (profile audit
 * 2026-12-10, F-12): the «الأمان والحماية» tab for a role that may open that
 * page (adminPageAllowed, the console's own guard), otherwise /auth/mfa —
 * the enrolment page every staff account may open. An unreadable role goes
 * to /auth/mfa too, since that link never bounces.
 */
export function adminMfaHrefFor(role: StaffRole | null | undefined): string {
  if (role === null || role === undefined) return STAFF_MFA_PATH;
  return adminPageAllowed("/dashboard/admin/security", role) ? ADMIN_MFA_PAGE_HREF : STAFF_MFA_PATH;
}

/**
 * The status body → whether the banner shows: only for a staff caller, and
 * only when the server says the mode is not "required". An unreadable body
 * shows nothing (no guess either way).
 */
export function adminMfaOffBannerShown(body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  const b = body as { isStaff?: unknown; mode?: unknown };
  if (b.isStaff !== true) return false;
  return b.mode === "rollout";
}
