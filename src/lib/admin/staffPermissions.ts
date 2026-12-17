/**
 * The super admin's switches for one staff member (owner package v9,
 * OWN16-02): the words the screen shows, and the two lists
 * public.staff_permissions_change() stores (20270118_10).
 *
 * The screen sends the actions that are ON. What is stored is the difference
 * from the member's role, so a later change to a role's own row still reaches
 * the members nobody switched.
 *
 * Pure, relative imports only — `node --test` loads it.
 */
import {
  STAFF_MATRIX,
  SWITCHABLE_ACTIONS,
  SWITCHABLE_ROLES,
  staffCan,
  type StaffAccess,
  type StaffAction,
  type StaffRole,
} from "../auth/staffRoles.ts";

/** Every switch, in the groups the screen draws. */
export const PERMISSION_GROUPS: ReadonlyArray<{
  title: string;
  items: ReadonlyArray<{ action: StaffAction; label: string; hint?: string }>;
}> = [
  {
    title: "العمل اليومي",
    items: [
      { action: "orders.manage", label: "الطلبات والمذكرات" },
      { action: "tickets.manage", label: "تذاكر الدعم" },
      { action: "verifications.decide", label: "اعتماد الرخص والتوثيق" },
      { action: "community.moderate", label: "الإشراف على المجتمع" },
      { action: "reviews.moderate", label: "اعتماد التقييمات أو إخفاؤها" },
    ],
  },
  {
    title: "الحسابات والباقات",
    items: [
      { action: "users.suspend", label: "إيقاف الحسابات وإعادتها" },
      { action: "users.change_type", label: "تغيير نوع الحساب وبياناته" },
      { action: "subscriptions.write", label: "تعديل الباقات والاشتراكات", hint: "تفعيل باقة أو رفعها أو تمديدها يحتاج أيضاً «منح باقة أو مكتبة مجاناً»." },
      { action: "entitlements.decide", label: "البتّ في طلبات الترقية" },
      { action: "entitlements.grant", label: "منح باقة أو مكتبة مجاناً" },
      { action: "credits.adjust", label: "تعديل رصيد النقاط" },
    ],
  },
  {
    title: "المال",
    items: [
      { action: "payments.read", label: "الاطلاع على المدفوعات", hint: "الاسترداد والإشعار الدائن للمشرف الرئيسي وحده." },
      { action: "payment_links.write", label: "روابط السداد المباشرة" },
    ],
  },
  {
    title: "الإعدادات والمحتوى",
    items: [
      { action: "settings.write", label: "إعدادات المنصة والأسعار والعروض والكوبونات" },
      { action: "coupons.delete", label: "حذف الكوبونات" },
      { action: "content.delete", label: "المقالات والمجلة التشريعية" },
      { action: "broadcasts.send", label: "إرسال الرسائل الجماعية" },
      { action: "outreach.manage", label: "حملات واتساب للمحامين" },
    ],
  },
  {
    title: "المكتبة القانونية",
    items: [
      { action: "library.admin", label: "فتح إدارة المكتبة" },
      { action: "library.lock_lift", label: "رفع إيقاف القراءة", hint: "يحتاج «فتح إدارة المكتبة»." },
      { action: "library.delete", label: "حذف مواد من المكتبة", hint: "يحتاج «فتح إدارة المكتبة»." },
    ],
  },
];

export function rolePermissionsSwitchable(role: StaffRole | null): role is StaffRole {
  return role !== null && SWITCHABLE_ROLES.includes(role);
}

/** The switches that are on for this member. */
export function permissionsOn(access: StaffAccess): StaffAction[] {
  return SWITCHABLE_ACTIONS.filter((a) => staffCan(access, a));
}

/** The two stored lists for a member of this role with exactly these switches on. */
export function permissionLists(role: StaffRole, on: readonly StaffAction[]): { extra: StaffAction[]; revoked: StaffAction[] } {
  const base = STAFF_MATRIX[role];
  return {
    extra: SWITCHABLE_ACTIONS.filter((a) => on.includes(a) && !base.has(a)),
    revoked: SWITCHABLE_ACTIONS.filter((a) => !on.includes(a) && base.has(a)),
  };
}

export interface PermissionsInput {
  userId: string;
  role: StaffRole;
  on: StaffAction[];
  version: string | null;
  reason: string;
}

/**
 * The PUT body, or null. `role` is the role the screen drew the switches for:
 * the route refuses when the member's role is another one by now, because the
 * stored lists are a difference from the role.
 */
export function parsePermissionsBody(input: unknown): PermissionsInput | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const b = input as Record<string, unknown>;
  const reason = typeof b.reason === "string" ? b.reason.trim() : "";
  if (reason.length < 10 || reason.length > 300) return null;
  if (typeof b.userId !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(b.userId)) return null;
  const role = SWITCHABLE_ROLES.find((r) => r === b.role);
  if (!role) return null;
  if (!(b.version === null || (typeof b.version === "string" && Number.isFinite(Date.parse(b.version))))) return null;
  if (!Array.isArray(b.on) || !b.on.every((a) => SWITCHABLE_ACTIONS.includes(a))) return null;
  return { userId: b.userId, role, on: SWITCHABLE_ACTIONS.filter((a) => (b.on as unknown[]).includes(a)), version: b.version, reason };
}

/** What each answer of staff_permissions_change() means to the super admin. */
export const PERMISSIONS_ANSWER: Readonly<Record<string, { status: number; error: string }>> = Object.freeze({
  invalid: { status: 400, error: "بيانات غير مكتملة: اكتب سبباً من ١٠ أحرف على الأقل." },
  self: { status: 400, error: "لا يمكنك تغيير صلاحياتك." },
  not_authorized: { status: 403, error: "تغيير الصلاحيات للمشرف الرئيسي بعد تأكيد الدخول بتطبيق المصادقة." },
  not_staff: { status: 404, error: "هذا الحساب ليس عضواً في فريق نظامي." },
  fixed_role: { status: 409, error: "صلاحيات هذا الدور ثابتة ولا تُخصَّص." },
  stale: { status: 409, error: "تغيّرت صلاحيات العضو أو دوره منذ فتحت الصفحة. أعد تحميلها ثم احفظ." },
});
