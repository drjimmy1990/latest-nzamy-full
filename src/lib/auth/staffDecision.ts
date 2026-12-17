/**
 * The pure half of requireStaff() (src/lib/access-control.ts), owner answer
 * ٢١٠: may this admin perform this staff action?
 *
 * Pure, with only a relative import, so `node --test` can load it
 * (src/lib/auth/adminRouteGates.test.ts executes it).
 */
import {
  leastStaffCan,
  staffCan,
  toStaffAccess,
  toStaffRole,
  type StaffAccess,
  type StaffAction,
  type StaffRole,
} from "./staffRoles.ts";

/** The 403 a refused staff role gets (Task 3.3 brief, verbatim). */
export const STAFF_ONLY_AR = "هذا الإجراء لقيادة المنصة فقط";

/**
 * The 503 when the staff role could not be read (controller ruling on Task
 * 3.3), so an outage is not misread as a permission problem.
 */
export const STAFF_CHECK_UNAVAILABLE_AR = "تعذّر التحقق من صلاحيتك الآن — أعد المحاولة";

/**
 * l21 (owner file 01 §3): the machine code of a role refusal, sent with the
 * 403 so a client can tell "your role may not" from any other refusal.
 */
export const FORBIDDEN_FOR_ROLE_CODE = "forbidden_for_role";

/**
 * l21 (owner file 01 §1): an admin area that needs its own action on top of
 * the route's action. "library" is the library administration
 * (/api/v1/admin/library*, /api/v1/admin/graph-*, the library admin pages):
 * every handler there passes `{ area: "library" }`, so a role without
 * library.admin (partner_ops) is refused whatever the route's own action is.
 */
export type StaffArea = "library";

export interface StaffGateOptions {
  area?: StaffArea;
  /**
   * v9 OWN16-02: the permission a list belongs to. A member the super admin
   * took it from may not read the list either. A role that never held it (the
   * auditor) reads as before.
   */
  view?: StaffAction;
}

/** Every action a gate needs: the route's own, plus its area's. */
export function requiredStaffActions(action: StaffAction, opts: StaffGateOptions = {}): StaffAction[] {
  if (opts.area === "library" && action !== "library.admin") return [action, "library.admin"];
  return [action];
}

export interface StaffDecisionInput {
  /** requireAdmin() said yes: signed in and profiles.user_type = 'admin'. */
  isAdmin: boolean;
  /**
   * platform_staff.staff_role as read for this admin, or null when there is no
   * row. Anything outside the five roles reads as auditor.
   */
  role: unknown;
  /** platform_staff does not exist yet: 20261019_30 has not run here. */
  tableMissing: boolean;
  /** The platform_staff read errored for any other reason (or threw). */
  readFailed?: boolean;
  /**
   * What the super admin added to / took from this member's role
   * (platform_staff.extra_actions / revoked_actions, 20270118_10). Absent
   * before the migration: the role alone decides.
   */
  extra?: unknown;
  revoked?: unknown;
}

export type StaffDecision =
  | { allowed: true; role: StaffRole; access: StaffAccess }
  | { allowed: false; role: StaffRole | null; status: 403 | 503; error: string };

function roleAlone(role: StaffRole): StaffAccess {
  return { role, extra: [], revoked: [] };
}

/**
 * - A non-admin is refused everything, whatever the table or a leftover row
 *   says (a staff role holds only while the account is an admin).
 * - Table missing (the migration has not run): today's rule, so every admin
 *   may do everything, as super_admin. That is no wider than production
 *   today, and a wrong run order cannot 403 every admin action.
 * - Read failed: only what EVERY role below super_admin may do passes
 *   (leastStaffCan). Since outreach ruling R2 (marketing, which holds only
 *   outreach.manage) that set is empty, so every action is a 503 «تعذّر
 *   التحقق من صلاحيتك الآن — أعد المحاولة», never the 403 that means "your
 *   role may not".
 * - Otherwise the row's role decides through the matrix, with what the super
 *   admin switched for this member (v9 OWN16-02); no row, or a value outside
 *   the union, is an auditor and a refusal is the 403.
 */
export function staffDecision(
  input: StaffDecisionInput,
  action: StaffAction,
  opts: StaffGateOptions = {},
): StaffDecision {
  const needed = requiredStaffActions(action, opts);
  if (input.isAdmin !== true) {
    return { allowed: false, role: null, status: 403, error: STAFF_ONLY_AR };
  }
  if (input.tableMissing === true) return { allowed: true, role: "super_admin", access: roleAlone("super_admin") };
  if (input.readFailed === true) {
    // Task 3.3 let a failed read through for what every role below
    // super_admin may do (`read`, `payments.read`). Outreach ruling R2
    // (2026-12-07): marketing holds neither, so leastStaffCan is now false
    // for every action and a failed read is always the 503 — an outage must
    // never lend a marketing account the auditor's read of all users. The
    // `role: "auditor"` branch stays for a future action every role holds.
    return needed.every(leastStaffCan)
      ? { allowed: true, role: "auditor", access: roleAlone("auditor") }
      : { allowed: false, role: null, status: 503, error: STAFF_CHECK_UNAVAILABLE_AR };
  }
  const role = toStaffRole(input.role) ?? "auditor";
  // No row (or an unknown role) is the auditor's row alone: nothing was switched for it.
  const access = toStaffAccess(input.role, input.extra, input.revoked) ?? roleAlone("auditor");
  const viewTaken = opts.view !== undefined && access.revoked.includes(opts.view);
  return !viewTaken && needed.every((a) => staffCan(access, a))
    ? { allowed: true, role, access }
    : { allowed: false, role, status: 403, error: STAFF_ONLY_AR };
}

/**
 * PostgREST/Postgres codes meaning "public.platform_staff is not there yet":
 * the relation is missing (42P01) or not in PostgREST's schema cache
 * (PGRST205).
 */
export function isMissingStaffTable(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205";
}

/**
 * The staff actions one PATCH /api/v1/admin/users/[id] body needs, in a fixed
 * order without repeats. Each field the route writes needs its own action:
 *   user_type        → users.change_type
 *   metadata         → users.change_type (editing the account record)
 *   status suspended → users.suspend
 *   status active    → users.suspend (lifting a suspension, TODO 3.5)
 *   verified         → verifications.decide
 * A body with none of them needs nothing — and the route writes nothing.
 */
export function usersPatchActions(body: unknown): StaffAction[] {
  // Writing another staff member's record needs staff.manage on top:
  // staffRecordNeedsStaffManage() below, asked once the account is read.
  if (typeof body !== "object" || body === null || Array.isArray(body)) return [];
  const b = body as Record<string, unknown>;
  const actions: StaffAction[] = [];
  if (b.user_type !== undefined || b.metadata !== undefined) actions.push("users.change_type");
  if (b.status === "suspended" || b.status === "active") actions.push("users.suspend");
  if (b.verified !== undefined) actions.push("verifications.decide");
  return actions;
}

/**
 * v9 OWN16-02 (review H1): users.change_type can be switched on for a member,
 * and writing `user_type` on a staff account takes it out of the staff — that is
 * managing the team, the super admin's alone (staff.manage, never switchable).
 */
export function staffRecordNeedsStaffManage(existingType: unknown, body: { user_type?: unknown; metadata?: unknown; [field: string]: unknown }): boolean {
  return existingType === "admin" && (body.user_type !== undefined || body.metadata !== undefined);
}

/**
 * v9 OWN16-02 (review M1): does this write GIVE a plan? Then it needs
 * entitlements.grant («منح باقة أو مكتبة مجاناً») on top of subscriptions.write.
 * Cancelling, going down to the free plan, auto_renew and a value that does not
 * change give nothing. `before` is null for a new subscription.
 */
export function subscriptionChangeGrants(
  before: { tier?: unknown; plan_id?: unknown; status?: unknown } | null,
  change: { tier?: unknown; plan_id?: unknown; status?: unknown; period_months?: unknown; [field: string]: unknown },
): boolean {
  if (change.period_months) return true;
  if (change.status && change.status !== "cancelled" && change.status !== before?.status) return true;
  // Two fields, asked apart: a «free» tier beside a paid plan's id still gives that plan.
  const givesTier = Boolean(change.tier) && change.tier !== "free" && change.tier !== before?.tier;
  const givesPlan = Boolean(change.plan_id) && change.plan_id !== before?.plan_id && !/(^|-)free$/.test(String(change.plan_id));
  return givesTier || givesPlan;
}
