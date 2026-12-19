import type { AffiliationRole, BusinessRole } from "@/hooks/useUser";

type Rule<T extends string> = {
  path: string;
  match: "exact" | "prefix";
  label: string;
  allowedRoles: readonly T[];
};

export type EntityRouteDecision<T extends string> = {
  allowed: boolean;
  label?: string;
  allowedRoles?: readonly T[];
};

const ALL_BUSINESS_ROLES = [
  "owner",
  "legal_manager",
  "legal_staff",
  "compliance_officer",
  "seconded",
  "department_head",
  "hr_manager",
  "finance_manager",
  "employee",
] as const satisfies readonly BusinessRole[];

const BUSINESS_CASE_ROLES = ["owner", "legal_manager", "legal_staff", "compliance_officer", "seconded"] as const;
/** The company roles that may raise a request in the company's name (also the
 *  server gate of POST /api/v1/service-requests — l16 D-10). */
export const BUSINESS_REQUEST_ROLES = ["owner", "legal_manager", "legal_staff", "department_head", "hr_manager", "finance_manager", "employee"] as const;

export const BUSINESS_ROUTE_RULES: readonly Rule<BusinessRole>[] = [
  { path: "/dashboard/business", match: "exact", label: "لوحة الشركة", allowedRoles: ALL_BUSINESS_ROLES },
  // Owner item ٨ — خزنة وثائق المنشأة. Listed EXPLICITLY even though an
  // unlisted route defaults to allowed: this vault holds the company's
  // commercial register, articles and signatory list, and defaulting a
  // document store open because nobody wrote a rule is not a decision anyone
  // made. Scoped to the roles that can raise a request, since attaching to a
  // request is what the vault is for; `seconded` and `compliance_officer` are
  // deliberately outside it — an external seconded counsel is not the
  // company's document custodian.
  { path: "/dashboard/business/documents", match: "prefix", label: "خزنة وثائق الشركة", allowedRoles: BUSINESS_REQUEST_ROLES },
  { path: "/dashboard/business/cases/new", match: "prefix", label: "إنشاء قضية", allowedRoles: ["owner", "legal_manager", "seconded"] },
  { path: "/dashboard/business/cases", match: "prefix", label: "القضايا والنزاعات", allowedRoles: BUSINESS_CASE_ROLES },
  // Owner decision ٥ — «المواعيد»: the same roles as «القضايا», whose hearings it lists.
  { path: "/dashboard/business/hearings", match: "prefix", label: "المواعيد", allowedRoles: BUSINESS_CASE_ROLES },
  // Owner decision ٥ — «العقود»: each member sees the contracts linked to their own account.
  { path: "/dashboard/business/contracts", match: "prefix", label: "العقود", allowedRoles: ALL_BUSINESS_ROLES },
  { path: "/dashboard/business/circuits-emails", match: "prefix", label: "الدوائر والإيميلات", allowedRoles: ["owner", "legal_manager", "legal_staff", "seconded"] },
  { path: "/dashboard/business/departments", match: "prefix", label: "الأقسام", allowedRoles: ["owner", "legal_manager", "department_head"] },
  { path: "/dashboard/business/team", match: "prefix", label: "الفريق والدعوات", allowedRoles: ["owner", "legal_manager", "hr_manager"] },
  { path: "/dashboard/business/library-seats", match: "prefix", label: "مقاعد المكتبة", allowedRoles: ["owner"] }, // release 30 (track B)
  // Owner decision ٣٦. Every active member reads both; who may WRITE is the
  // server's answer (owner or registered delegate), not a role list — a
  // delegate can hold any role.
  { path: "/dashboard/business/company", match: "prefix", label: "بيانات الشركة", allowedRoles: ALL_BUSINESS_ROLES },
  { path: "/dashboard/business/delegations", match: "prefix", label: "التفويض", allowedRoles: ALL_BUSINESS_ROLES },
  { path: "/dashboard/business/employee-contracts", match: "prefix", label: "عقود الموظفين", allowedRoles: ["owner", "legal_manager", "hr_manager"] },
  { path: "/dashboard/business/reports", match: "prefix", label: "التقارير", allowedRoles: ["owner", "legal_manager", "compliance_officer", "hr_manager", "finance_manager"] },
  { path: "/dashboard/business/wallet", match: "prefix", label: "الفوترة والمحفظة", allowedRoles: ["owner", "finance_manager"] },
  { path: "/dashboard/business/governance", match: "prefix", label: "الحوكمة", allowedRoles: ["owner", "legal_manager", "compliance_officer"] },
  { path: "/dashboard/business/health-check", match: "prefix", label: "الفحص القانوني 360", allowedRoles: ["owner", "legal_manager", "compliance_officer"] },
  { path: "/dashboard/business/seconded-counsel", match: "prefix", label: "المستشار المنتدب", allowedRoles: ["owner", "legal_manager"] },
  { path: "/dashboard/business/marketplace", match: "prefix", label: "سوق الخدمات", allowedRoles: ["owner", "legal_manager"] },
  { path: "/dashboard/business/reviews/new", match: "prefix", label: "طلب مراجعة", allowedRoles: BUSINESS_REQUEST_ROLES },
  { path: "/dashboard/business/reviews", match: "prefix", label: "مراجعات الأقسام", allowedRoles: ["owner", "legal_manager", "legal_staff", "compliance_officer", "department_head", "seconded"] },
  { path: "/dashboard/business/requests", match: "prefix", label: "طلبات الشركة", allowedRoles: ALL_BUSINESS_ROLES },
  { path: "/dashboard/business/consultations", match: "prefix", label: "استشارات الشركة", allowedRoles: ALL_BUSINESS_ROLES },
  { path: "/dashboard/business/kanban", match: "prefix", label: "لوحة المهام", allowedRoles: ["owner", "legal_manager", "legal_staff", "department_head", "hr_manager", "employee"] },
  { path: "/dashboard/business/procedures-expert", match: "prefix", label: "المرشد القضائي", allowedRoles: BUSINESS_CASE_ROLES },
];

const ALL_FIRM_ROLES = [
  "managing_partner",
  "partner",
  "senior_lawyer",
  "lawyer",
  "trainee",
  "legal_secretary",
  "office_admin",
  "finance_manager",
  "hr_manager",
  "compliance_manager",
  "external_of_counsel",
  "legal_consultant",
  "in_house_counsel",
] as const satisfies readonly AffiliationRole[];

const FIRM_LEGAL_ROLES = ["managing_partner", "partner", "senior_lawyer", "lawyer", "legal_consultant", "in_house_counsel", "external_of_counsel"] as const;
// Art. 18 of نظام المحاماة (owner ١٧٣ / ٢١٩, N1.9): a legal consultant, an
// in-house counsel or an external of-counsel member does not plead or manage
// hearings — the line the database draws for consultants in
// 20261019_21_consultant_court_write_guard.sql. Only the court routes below
// use this list; every other legal rule keeps FIRM_LEGAL_ROLES.
const FIRM_LITIGATION_ROLES = ["managing_partner", "partner", "senior_lawyer", "lawyer"] as const;
// Q112 / file 05 #28 (20261202_80): which rows each of these roles sees on the
// case pages is the database's answer (firm_case_scoped_member and the admin
// setting firm_case_scope — src/lib/firm/firmCaseScope.ts): the secretary and,
// by default, the compliance manager see only their assigned cases. The
// trainee stays OUT of this list on purpose: it is also the SQL list of who may
// hand a case to a guest (tracking_link_maker_ok, 20261025_32, review
// 2026-10-25) and who reads the shared thinking spaces. Owner v9 (16 Dec 2026),
// rule ح٩: he opens the cases pages all the same (FIRM_CASE_PAGE_ROLES below),
// where the database lists and opens only the cases assigned to him.
/** The firm roles that open «قضايا المكتب» — also who reads colleagues' shared thinking spaces (ENH-15, thinkingSpace.ts). */
export const FIRM_CASE_VIEW_ROLES = [...FIRM_LEGAL_ROLES, "legal_secretary", "compliance_manager"] as const;
/** Who opens /dashboard/firm/cases and a case page: the list above, and the trainee for his assigned cases (rule ح٩). */
export const FIRM_CASE_PAGE_ROLES = [...FIRM_CASE_VIEW_ROLES, "trainee"] as const;
const FIRM_TEAM_ADMIN_ROLES = ["managing_partner", "office_admin", "hr_manager"] as const;
/** Owner v9 (16 Dec 2026), rule ح٨: who opens the office log; what a line says is by role (src/lib/activity/firmActivityDetail.ts). Also the API's list. */
export const FIRM_ACTIVITY_PAGE_ROLES = ["managing_partner", "partner", "senior_lawyer", "legal_secretary", "office_admin", "hr_manager", "compliance_manager"] as const;
// Owner v10 (19 Dec 2026), R30 Q15: the office's administrative manager «لا يرى
// المالية ولا الأتعاب ولا التقييمات» — the finance, fees, wallet and reviews
// pages are not his, by the menu or by their address. The database never gave
// him the office's money (can_read_firm_finance).
const FIRM_BILLING_ROLES = ["managing_partner", "partner", "finance_manager"] as const;

export const FIRM_ROUTE_RULES: readonly Rule<AffiliationRole>[] = [
  { path: "/dashboard/firm", match: "exact", label: "لوحة المكتب", allowedRoles: ALL_FIRM_ROLES },
  { path: "/dashboard/firm/cases/assign", match: "prefix", label: "توزيع القضايا", allowedRoles: ["managing_partner", "partner", "senior_lawyer"] },
  { path: "/dashboard/firm/cases", match: "prefix", label: "قضايا المكتب", allowedRoles: FIRM_CASE_PAGE_ROLES },
  // N3.11 — a read-only map of the same cases (RLS), so the same roles.
  { path: "/dashboard/firm/graph", match: "prefix", label: "خريطة قضايا المكتب", allowedRoles: FIRM_CASE_VIEW_ROLES },
  { path: "/dashboard/firm/hearings", match: "prefix", label: "جلسات المكتب", allowedRoles: [...FIRM_LITIGATION_ROLES, "trainee", "legal_secretary"] },
  { path: "/dashboard/firm/tasks", match: "prefix", label: "مهام الفريق", allowedRoles: [...FIRM_LEGAL_ROLES, "trainee", "legal_secretary"] },
  { path: "/dashboard/firm/activity", match: "prefix", label: "سجل النشاط", allowedRoles: FIRM_ACTIVITY_PAGE_ROLES },
  { path: "/dashboard/firm/contracts", match: "prefix", label: "العقود", allowedRoles: [...FIRM_LEGAL_ROLES, "legal_secretary"] },
  { path: "/dashboard/firm/templates", match: "prefix", label: "النماذج", allowedRoles: [...FIRM_LEGAL_ROLES, "trainee", "legal_secretary"] },
  { path: "/dashboard/firm/documents", match: "prefix", label: "المستندات", allowedRoles: [...FIRM_CASE_VIEW_ROLES, "trainee"] },
  { path: "/dashboard/firm/archive", match: "prefix", label: "الأرشيف", allowedRoles: [...FIRM_CASE_VIEW_ROLES, "trainee"] },
  { path: "/dashboard/firm/clients", match: "prefix", label: "العملاء", allowedRoles: [...FIRM_LEGAL_ROLES, "legal_secretary", "office_admin", "finance_manager"] },
  { path: "/dashboard/firm/consultations", match: "prefix", label: "الاستشارات", allowedRoles: [...FIRM_LEGAL_ROLES, "legal_secretary", "office_admin"] },
  { path: "/dashboard/firm/client-portal", match: "prefix", label: "بوابة العميل", allowedRoles: ["managing_partner", "partner", "office_admin"] },
  { path: "/dashboard/firm/branding", match: "prefix", label: "هوية البوابة", allowedRoles: ["managing_partner", "office_admin"] },
  // Owner decision ٢٥٦ (D4): the firm letterhead — the same two roles the
  // database lets manage the firm's vault (can_manage_branding_vault, 63).
  { path: "/dashboard/firm/letterhead", match: "prefix", label: "الورق المروّس", allowedRoles: ["managing_partner", "office_admin"] },
  { path: "/dashboard/firm/vault", match: "prefix", label: "الخزنة القانونية", allowedRoles: ["managing_partner", "office_admin"] },
  { path: "/dashboard/firm/team/roles", match: "prefix", label: "الأدوار والصلاحيات", allowedRoles: ["managing_partner", "office_admin"] },
  { path: "/dashboard/firm/team/timesheets", match: "prefix", label: "سجلات الساعات", allowedRoles: [...FIRM_TEAM_ADMIN_ROLES, "partner", "senior_lawyer"] },
  { path: "/dashboard/firm/team", match: "prefix", label: "فريق المكتب", allowedRoles: FIRM_TEAM_ADMIN_ROLES },
  { path: "/dashboard/firm/library-seats", match: "prefix", label: "مقاعد المكتبة", allowedRoles: ["managing_partner"] }, // release 30 (track B)
  { path: "/dashboard/firm/departments/permissions", match: "prefix", label: "صلاحيات الأقسام", allowedRoles: ["managing_partner", "office_admin", "compliance_manager"] },
  { path: "/dashboard/firm/departments", match: "prefix", label: "أقسام الممارسة", allowedRoles: ["managing_partner", "partner", "office_admin", "compliance_manager"] },
  { path: "/dashboard/firm/branches", match: "prefix", label: "فروع المكتب", allowedRoles: ["managing_partner", "office_admin"] },
  { path: "/dashboard/firm/compliance/walls", match: "prefix", label: "الجدران الصينية", allowedRoles: ["managing_partner", "compliance_manager"] },
  { path: "/dashboard/firm/compliance", match: "prefix", label: "الامتثال", allowedRoles: [...FIRM_LEGAL_ROLES, "compliance_manager"] },
  { path: "/dashboard/firm/governance", match: "prefix", label: "الحوكمة", allowedRoles: ["managing_partner", "partner", "senior_lawyer", "compliance_manager"] },
  { path: "/dashboard/firm/health-check", match: "prefix", label: "الفحص الشامل", allowedRoles: ["managing_partner", "partner", "senior_lawyer", "compliance_manager"] },
  { path: "/dashboard/firm/finance", match: "prefix", label: "مالية المكتب", allowedRoles: FIRM_BILLING_ROLES },
  { path: "/dashboard/firm/fees", match: "prefix", label: "الأتعاب", allowedRoles: FIRM_BILLING_ROLES },
  { path: "/dashboard/firm/wallet", match: "prefix", label: "محفظة المكتب", allowedRoles: FIRM_BILLING_ROLES },
  { path: "/dashboard/firm/analytics", match: "prefix", label: "التحليلات", allowedRoles: ["managing_partner", "partner", "senior_lawyer", "finance_manager", "hr_manager", "compliance_manager"] },
  { path: "/dashboard/firm/achievements", match: "prefix", label: "الإنجازات", allowedRoles: FIRM_TEAM_ADMIN_ROLES },
  { path: "/dashboard/firm/procedures-expert", match: "prefix", label: "المرشد القضائي", allowedRoles: FIRM_LITIGATION_ROLES },
  { path: "/dashboard/firm/circuits-emails", match: "prefix", label: "الدوائر والإيميلات", allowedRoles: [...FIRM_LEGAL_ROLES, "legal_secretary"] },
  { path: "/dashboard/firm/of-counsel", match: "prefix", label: "مستشارون خارجيون", allowedRoles: ["managing_partner", "partner"] },
  { path: "/dashboard/firm/secondment", match: "prefix", label: "إعارة محام", allowedRoles: ["managing_partner", "partner"] },
  { path: "/dashboard/firm/shared-rooms", match: "prefix", label: "الغرف المشتركة", allowedRoles: [...FIRM_LEGAL_ROLES, "legal_secretary"] },
  { path: "/dashboard/firm/marketplace", match: "prefix", label: "سوق المكتب", allowedRoles: ["managing_partner", "partner", "senior_lawyer"] },
  { path: "/dashboard/firm/referrals", match: "prefix", label: "الإحالات", allowedRoles: ["managing_partner", "partner", "office_admin"] },
  { path: "/dashboard/firm/reviews", match: "prefix", label: "التقييمات", allowedRoles: ["managing_partner", "partner"] },
];

function normalizePath(pathname: string): string {
  const pathOnly = pathname.split("?")[0] || "/";
  return pathOnly.length > 1 ? pathOnly.replace(/\/+$/, "") : pathOnly;
}

function matchesRule(pathname: string, rule: Rule<string>): boolean {
  if (rule.match === "exact") return pathname === rule.path;
  return pathname === rule.path || pathname.startsWith(`${rule.path}/`);
}

/**
 * `role: null` = no role is known for this user in this entity (no membership,
 * or the membership read failed). That is DENIED everywhere under the entity,
 * including paths no rule names — least privilege (owner ticket S4). A real
 * firm owner is not affected: his session carries `managing_partner` from the
 * owned-firm read (userSession.ts readEntityMemberships).
 */
function getRouteDecision<T extends string>(
  pathname: string,
  role: T | null,
  rules: readonly Rule<T>[],
  entityLabel: string,
): EntityRouteDecision<T> {
  const normalized = normalizePath(pathname);
  const rule = rules.find((candidate) => matchesRule(normalized, candidate));
  if (role === null) {
    return rule
      ? { allowed: false, label: rule.label, allowedRoles: rule.allowedRoles }
      : { allowed: false, label: entityLabel };
  }
  if (!rule) return { allowed: true };
  return {
    allowed: rule.allowedRoles.includes(role),
    label: rule.label,
    allowedRoles: rule.allowedRoles,
  };
}

export function getBusinessRouteDecision(pathname: string, role?: BusinessRole | null): EntityRouteDecision<BusinessRole> {
  return getRouteDecision(pathname, role ?? "employee", BUSINESS_ROUTE_RULES, "لوحة الشركة");
}

export function getFirmRouteDecision(pathname: string, role?: AffiliationRole | null): EntityRouteDecision<AffiliationRole> {
  return getRouteDecision(pathname, role ?? null, FIRM_ROUTE_RULES, "لوحة المكتب");
}

export type EntityGuardInput = {
  scope: "business" | "firm";
  pathname: string;
  /** The REAL session is an admin. */
  isAdmin: boolean;
  businessRole?: BusinessRole | null;
  firmRole?: AffiliationRole | null;
  /** The firm role an admin previews with «محاكاة القيود» on (the firm layout's prop); null/absent otherwise. */
  simulatedRole?: AffiliationRole | null;
};

export type EntityGuardDecision = EntityRouteDecision<BusinessRole | AffiliationRole> & {
  /** The role the page was decided for (named in the refusal); absent when the admin passes. */
  role?: BusinessRole | AffiliationRole;
};

/**
 * What EntityRouteGuard decides for one page (l26 Task 5).
 *   - A real account: its own role, exactly as before. `simulatedRole` is
 *     ignored — a preview never changes a real account's answer.
 *   - An admin: every page, as before — unless he previews a firm role with
 *     «محاكاة القيود» on; then a firm page is decided for that role, as for a
 *     real member (whom the server refuses anyway: /api/v1/firm/fee-statements
 *     answers 403). This only narrows what the admin sees.
 */
export function getEntityGuardDecision(input: EntityGuardInput): EntityGuardDecision {
  const previewRole = input.isAdmin && input.scope === "firm" ? input.simulatedRole ?? null : null;
  if (input.isAdmin && !previewRole) return { allowed: true };
  if (input.scope === "business") {
    return { ...getBusinessRouteDecision(input.pathname, input.businessRole), role: input.businessRole ?? undefined };
  }
  const role = previewRole ?? input.firmRole ?? undefined;
  return { ...getFirmRouteDecision(input.pathname, role), role };
}
