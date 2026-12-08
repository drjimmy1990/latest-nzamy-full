/**
 * Staff role management (owner answer ٢١٠, Task 3.4): the pure rules shared by
 * the teams route, the users routes and the team page.
 *
 * A super admin gives each staff member one of five roles (platform_staff,
 * 20261019_30; partner_ops since 20261220_30, batch l21; marketing since
 * 20261230_10, outreach). Two rules keep the console reachable:
 *   - nobody changes their own role (a super admin cannot lock themselves out
 *     by mistake, and nobody can promote themselves);
 *   - the last super admin cannot be removed — not demoted, not turned into
 *     another account type, not deleted. That also keeps platform_staff
 *     non-empty, so a re-run of 20261019_30 (its backfill runs only while the
 *     table is empty) never promotes anyone again.
 *
 * Pure, with only a relative import, so `node --test` can load it
 * (./staffManagement.test.ts executes it).
 */
import { toStaffRole, type StaffRole } from "./staffRoles.ts";

/** The five roles in the order the team page lists them (marketing, the narrowest, last). */
export const STAFF_ROLES_IN_ORDER: readonly StaffRole[] = Object.freeze([
  "super_admin",
  "partner_ops",
  "operations",
  "auditor",
  "marketing",
] as const);

/** The Arabic label of each role (controller ruling 6, verbatim). */
export const STAFF_ROLE_LABELS_AR: Readonly<Record<StaffRole, string>> = Object.freeze({
  super_admin: "مشرف رئيسي",
  operations: "عمليات",
  auditor: "مراجع",
  // l21 (owner file 01): «شريك تنفيذي — عمليات ومتابعة»
  partner_ops: "شريك تنفيذي",
  // outreach (reports/outreach-PLAN.md, "Role and navigation")
  marketing: "تسويق",
});

/**
 * What each role may do in the admin console, in a sentence, as
 * src/lib/auth/staffRoles.ts STAFF_MATRIX grants it.
 */
export const STAFF_ROLE_SUMMARY_AR: Readonly<Record<StaffRole, string>> = Object.freeze({
  super_admin: "كل إجراءات لوحة الإدارة، ومنها إدارة الفريق والإعدادات والأسعار وحذف المستخدمين.",
  operations: "العمل اليومي: طلبات الخدمات، التحقق من المزودين، الإشراف على المجتمع، تذاكر الدعم، البتّ في طلبات الترقية، ورفع إيقاف قراءة المكتبة.",
  auditor: "الاطلاع فقط، دون أي تعديل.",
  partner_ops:
    "عمليات ومتابعة: التحقق من الرخص، الطلبات والمذكرات، التذاكر، المجتمع والتقييمات، الاطلاع على المستخدمين والاشتراكات والمدفوعات، روابط الدفع والاسترداد (يُسجَّلان ويُبلَّغ بهما المشرف الرئيسي)، والإيقاف المؤقت للحسابات. لا يدير المكتبة ولا الكوبونات ولا المنح ولا النقاط ولا الفريق ولا الإعدادات، ولا يحذف الحسابات ولا يغيّر أنواعها ولا يرسل البث.",
  marketing:
    "حملات واتساب للمحامين فقط: استيراد قوائم المحامين، واختيار الدفعات، وإرسال الحملات، ومتابعة الردود. لا يطّلع على المستخدمين ولا على أي صفحة أخرى في لوحة الإدارة.",
});

/**
 * The warning at the top of «دعوة عضو فريق جديد» for the role picked (owner
 * reply 2026-12-08, Section 2 note 5): the generic «يطّلع على بيانات المنصة
 * كلها» is wrong for «تسويق», which opens the WhatsApp campaigns page alone
 * (STAFF_MATRIX: outreach.manage only; out of public.is_admin()) and, since
 * decision 4, needs two-step sign-in, a WhatsApp-confirmed mobile and the
 * device limit before it opens it (src/lib/auth/marketingAccess.ts).
 * `rolesState` "missing" (platform_staff not created yet) keeps the
 * full-access line for every role.
 */
export function inviteWarningAr(
  role: StaffRole,
  rolesState: "ready" | "missing" | "error",
): { title: string; body: string } {
  const notReady =
    rolesState === "missing" ? " الأدوار تعمل بعد تطبيق تحديث قاعدة البيانات؛ حتى ذلك الحين يملك كل حساب «مدير» صلاحية كاملة." : "";
  if (role === "marketing") {
    return {
      title: "الدعوة تُنشئ حساب «تسويق»",
      body:
        "يطّلع العضو المدعو على صفحة حملات واتساب للمحامين وحدها، ولا يرى المستخدمين ولا أي بيانات أخرى في المنصة. " +
        "ولا يدخلها إلا بعد تفعيل التحقق بخطوتين وتأكيد رقم جواله عبر واتساب، ويُقيَّد حسابه بجهاز جوال واحد وجهاز حاسوب واحد." +
        notReady,
    };
  }
  return {
    title: "الدعوة تُنشئ حساب «مدير»",
    body:
      "العضو المدعو يطّلع على بيانات المنصة كلها، والدور الذي تختاره أدناه يحدد ما يستطيع تغييره من لوحة الإدارة. " +
      "المسمى الوظيفي والقسم وصف تنظيمي فقط ولا يُقيّدان شيئاً." +
      notReady,
  };
}

/** The role an invite gives when the body names none (controller ruling 1). */
export const DEFAULT_INVITE_ROLE: StaffRole = "operations";

/** 400: the change would leave the platform with no super admin. */
export const LAST_SUPER_ADMIN_AR = "لا يمكن إزالة آخر مشرف رئيسي";
/** 400: an admin tried to change their own role. */
export const OWN_ROLE_AR = "لا يمكنك تغيير دورك";
/** 400: a staffRole outside the five. */
export const INVALID_STAFF_ROLE_AR = "الدور غير صالح";
/** 400: a role was set on an account that is not an admin. */
export const NOT_STAFF_AR = "الأدوار تُمنح لأعضاء فريق نظامي فقط";
/** 503: public.platform_staff does not exist yet (20261019_30 not applied). */
export const STAFF_ROLES_NOT_READY_AR = "أدوار الفريق تعمل بعد تطبيق تحديث قاعدة البيانات";

/**
 * May this account leave the super_admin set? Only while another super admin
 * remains. Anyone who is not a super admin may always leave. A count that is
 * not a whole number of at least zero fails closed.
 */
export function canRemoveSuperAdmin({
  targetRole,
  superAdminCount,
}: {
  targetRole: StaffRole | null;
  superAdminCount: number;
}): boolean {
  if (targetRole !== "super_admin") return true;
  return Number.isInteger(superAdminCount) && superAdminCount > 1;
}

/**
 * The role a change takes away, for the last-super-admin rule: the target's
 * current role, but only while the target is an admin (a demoted admin's
 * leftover row grants nothing — public.staff_role() ignores it) and only when
 * the next role differs. `nextRole` null means the target leaves staff
 * (account-type change or deletion).
 */
export function effectiveRemovedRole({
  previousRole,
  targetIsAdmin,
  nextRole,
}: {
  previousRole: StaffRole | null;
  targetIsAdmin: boolean;
  nextRole: StaffRole | null;
}): StaffRole | null {
  if (!targetIsAdmin || previousRole === null || previousRole === nextRole) return null;
  return previousRole;
}

/**
 * The role an invite gives: absent (undefined, null or "") is operations;
 * anything else must be one of the five exactly, or it is null (a 400).
 */
export function inviteStaffRole(v: unknown): StaffRole | null {
  if (v === undefined || v === null || v === "") return DEFAULT_INVITE_ROLE;
  return toStaffRole(v);
}

/** The same account? UUIDs compare case-insensitively. */
export function isSameAccount(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}
