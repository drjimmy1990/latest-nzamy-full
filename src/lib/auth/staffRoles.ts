/**
 * What each internal staff role may do in the admin console (owner answer
 * ٢١٠, option a). There are five roles: super_admin may do everything,
 * operations runs the day-to-day queues, auditor only reads, partner_ops
 * (owner package v4.5, file 01, batch l21) runs operations and monitored
 * money work but never the library administration, coupons, free grants,
 * points, staff, settings, deletion, account-type changes or broadcasts, and
 * marketing (outreach, 2026-12-07) runs the lawyer WhatsApp campaigns and
 * nothing else — not even `read`. At the database a marketing account is NOT
 * an admin: migration 20261230_10 leaves it out of public.is_admin(), so no
 * admin RLS policy lets it read another user's row.
 *
 * Pure, with no imports, so `node --test` can load it through a relative `.ts`
 * import and every route gate and the admin nav share one matrix.
 *
 * The matrix is read-only at runtime, not just in its type. Each row is a
 * `FrozenSet`, a frozen wrapper around a private Set, so no caller can add an
 * action to a role. `Set.prototype.add.call(row, …)` throws as well, because a
 * row is not a real Set (`row instanceof Set` is false). A row also cannot
 * cross from a Server Component to a Client Component as a prop, so a client
 * file should import this module rather than receive rows.
 */
export type StaffRole = "super_admin" | "operations" | "auditor" | "partner_ops" | "marketing";

export type StaffAction =
  | "users.delete"
  | "users.change_type"
  | "users.suspend"
  /** S2 «عرض كمستخدم»: read one user's own data, audited (super_admin only). */
  | "users.view_as"
  | "staff.manage"
  | "settings.write"
  | "library.delete"
  | "library.lock_lift"
  | "content.delete"
  | "coupons.delete"
  | "subscriptions.write"
  | "entitlements.grant"
  | "entitlements.decide"
  | "credits.adjust"
  | "orders.manage"
  | "payments.read"
  | "payments.refund"
  | "verifications.decide"
  | "community.moderate"
  | "tickets.manage"
  | "broadcasts.send"
  /**
   * l21 (owner file 01 §1): the library administration area. Every
   * /api/v1/admin/library* and graph-* handler and every library admin page
   * needs it ON TOP of its own action (requireStaff's `area: "library"`).
   * Held by every role that had the area before; never by partner_ops.
   */
  | "library.admin"
  /** l21 (owner file 01 §2): list, create, sync and cancel a direct payment link. */
  | "payment_links.write"
  /** l21 (owner file 01 §2): approve or hide a verified review before it shows. */
  | "reviews.moderate"
  /** Outreach (2026-12-07): the lawyer WhatsApp campaigns page and every /api/v1/admin/outreach handler. */
  | "outreach.manage"
  | "read";

/** A Record over the union, so tsc rejects a missing or an extra action. */
const EVERY_ACTION: Readonly<Record<StaffAction, true>> = {
  "users.delete": true,
  "users.change_type": true,
  "users.suspend": true,
  "users.view_as": true,
  "staff.manage": true,
  "settings.write": true,
  "library.delete": true,
  "library.lock_lift": true,
  "content.delete": true,
  "coupons.delete": true,
  "subscriptions.write": true,
  "entitlements.grant": true,
  "entitlements.decide": true,
  "credits.adjust": true,
  "orders.manage": true,
  "payments.read": true,
  "payments.refund": true,
  "verifications.decide": true,
  "community.moderate": true,
  "tickets.manage": true,
  "broadcasts.send": true,
  "library.admin": true,
  "payment_links.write": true,
  "reviews.moderate": true,
  "outreach.manage": true,
  read: true,
};

/**
 * A read-only view of a Set. The real Set sits in a private field, the
 * instance and the prototype are frozen, and `forEach` hands its callback this
 * view rather than the Set inside it. The ES2025 set methods return new Sets,
 * which the caller may change without touching the row.
 */
class FrozenSet<T> implements ReadonlySet<T> {
  readonly #inner: Set<T>;

  constructor(values: Iterable<T>) {
    this.#inner = new Set(values);
    Object.freeze(this);
  }

  get size(): number {
    return this.#inner.size;
  }

  has(value: T): boolean {
    return this.#inner.has(value);
  }

  forEach(
    callbackfn: (value: T, value2: T, set: ReadonlySet<T>) => void,
    thisArg?: unknown,
  ): void {
    for (const value of this.#inner) callbackfn.call(thisArg, value, value, this);
  }

  entries(): SetIterator<[T, T]> {
    return this.#inner.entries();
  }

  keys(): SetIterator<T> {
    return this.#inner.keys();
  }

  values(): SetIterator<T> {
    return this.#inner.values();
  }

  [Symbol.iterator](): SetIterator<T> {
    return this.#inner.values();
  }

  union<U>(other: ReadonlySetLike<U>): Set<T | U> {
    return this.#inner.union(other);
  }

  intersection<U>(other: ReadonlySetLike<U>): Set<T & U> {
    return this.#inner.intersection(other);
  }

  difference<U>(other: ReadonlySetLike<U>): Set<T> {
    return this.#inner.difference(other);
  }

  symmetricDifference<U>(other: ReadonlySetLike<U>): Set<T | U> {
    return this.#inner.symmetricDifference(other);
  }

  isSubsetOf(other: ReadonlySetLike<unknown>): boolean {
    return this.#inner.isSubsetOf(other);
  }

  isSupersetOf(other: ReadonlySetLike<unknown>): boolean {
    return this.#inner.isSupersetOf(other);
  }

  isDisjointFrom(other: ReadonlySetLike<unknown>): boolean {
    return this.#inner.isDisjointFrom(other);
  }
}
Object.freeze(FrozenSet.prototype);
Object.freeze(FrozenSet);

export const STAFF_MATRIX: Readonly<Record<StaffRole, ReadonlySet<StaffAction>>> =
  Object.freeze({
    super_admin: new FrozenSet(Object.keys(EVERY_ACTION) as StaffAction[]),
    operations: new FrozenSet<StaffAction>([
      "orders.manage",
      "verifications.decide",
      "community.moderate",
      "tickets.manage",
      "entitlements.decide",
      // q372: «يحق للمشرف الأعلى وفريق العمليات رفعه» — lifting a library
      // security lock only; opening one and the monitor's settings stay
      // settings.write.
      "library.lock_lift",
      "read",
      "payments.read",
      "library.admin",
    ]),
    auditor: new FrozenSet<StaffAction>(["read", "payments.read", "library.admin"]),
    // l21 (owner package v4.5, file 01 §2, his list). His users.read,
    // subscriptions.read and entitlements.read are the existing `read`; his
    // coupons.write is settings.write. Everything else is refused (403),
    // including library.admin (the whole library administration),
    // library.lock_lift and entitlements.decide (operations holds those two;
    // the owner did not list them), entitlements.grant, credits.adjust,
    // coupons.delete, subscriptions.write, staff.manage, settings.write,
    // users.delete, users.change_type, users.view_as, content.delete and
    // broadcasts.send.
    partner_ops: new FrozenSet<StaffAction>([
      "verifications.decide",
      "orders.manage",
      "tickets.manage",
      "community.moderate",
      "reviews.moderate",
      "read",
      "payments.read",
      "payment_links.write",
      // v9 ح٢١ reserves refunds and credit notes to super_admin.
      "users.suspend",
    ]),
    // Outreach (reports/outreach-PLAN.md, "Role and navigation"): the
    // campaigns page only. No `read`, so no user list, no admin home and no
    // other admin page; /dashboard/admin sends it to /dashboard/admin/outreach.
    marketing: new FrozenSet<StaffAction>(["outreach.manage"]),
  });

/**
 * Marketing role unlock (2026-12-07): which roles act as platform staff
 * OUTSIDE the admin console — the paid library, staff AI runs, a client
 * request's files, test-mode payments, the admins' notifications and every
 * other place that has always read profiles.user_type 'admin' as "staff".
 * Every role that had that reach keeps it; marketing does not: outside the
 * console it is an ordinary signed-in account. A Record over the union, so
 * tsc makes a new role decide. The one server check that reads it is
 * staffMayActAsPlatformStaff() (src/lib/access-control.ts), through
 * platformStaffStanding() (./platformStaff.ts).
 */
export const ACTS_AS_PLATFORM_STAFF: Readonly<Record<StaffRole, boolean>> = Object.freeze({
  super_admin: true,
  operations: true,
  auditor: true,
  partner_ops: true,
  marketing: false,
});

/**
 * Exact match only: 'Super_Admin', ' operations', a prototype key such as
 * 'constructor', and anything that is not a string all give null.
 */
export function toStaffRole(v: unknown): StaffRole | null {
  return v === "super_admin" || v === "operations" || v === "auditor" || v === "partner_ops" || v === "marketing"
    ? v
    : null;
}

/**
 * What a staff member keeps when their role could not be read (a failed
 * platform_staff read): only what EVERY role below super_admin may do, so an
 * outage never lends one role another's reach. l21: the auditor's
 * library.admin is not lent to a partner_ops whose row failed to read.
 *
 * Outreach ruling R2 (2026-12-07): marketing is in the list. It holds only
 * outreach.manage, so the intersection is now EMPTY — a failed read gives
 * every staff member staffDecision's 503 «أعد المحاولة» instead of lending
 * `read`. An outage must never lend a marketing account the auditor's read of
 * all users. (A staff account with NO platform_staff row is a different case
 * and still reads as auditor, as it always did: staffDecision's
 * `toStaffRole(...) ?? "auditor"`.)
 *
 * Reconsidered with the marketing role unlock (2026-12-07): KEPT. A failed
 * read cannot tell a marketing account from an auditor, so lending `read`
 * would lend it to marketing too. The shared check outside the console
 * (./platformStaff.ts, staffMayActAsPlatformStaff) follows the same rule: an
 * unread role is "unavailable", never staff, and assertRole answers it 503.
 */
export function leastStaffCan(action: StaffAction): boolean {
  return (["operations", "auditor", "partner_ops", "marketing"] as const).every((r) => STAFF_MATRIX[r].has(action));
}

/**
 * Owner package v9 (OWN16-02): the super admin may widen or narrow ONE
 * member's permissions on top of their role («قابلة للتخصيص»). These are the
 * actions that can be switched; everything else follows the role alone:
 *   - `payments.refund`, `staff.manage` — v9 ح٢١: refunds, credit notes, other
 *     members' permissions and the general override are the super admin's only;
 *   - `users.delete`, `users.view_as` — not reversible / another user's eyes;
 *   - `read` — the console itself; a member who may not read is disabled.
 * The same list is in the CHECK constraint of 20270118_10 (staffAccess.test.ts
 * compares the two).
 */
export const SWITCHABLE_ACTIONS: readonly StaffAction[] = Object.freeze([
  "orders.manage",
  "tickets.manage",
  "verifications.decide",
  "community.moderate",
  "reviews.moderate",
  "users.suspend",
  "users.change_type",
  "payments.read",
  "payment_links.write",
  "subscriptions.write",
  "entitlements.decide",
  "entitlements.grant",
  "credits.adjust",
  "settings.write",
  "coupons.delete",
  "content.delete",
  "broadcasts.send",
  "outreach.manage",
  "library.admin",
  "library.lock_lift",
  "library.delete",
] as const);

/**
 * The roles whose permissions can be switched. super_admin always holds
 * everything, and marketing is confined to its page by the database too
 * (public.is_admin() leaves it out), so a switch would promise what the
 * database refuses.
 */
export const SWITCHABLE_ROLES: readonly StaffRole[] = Object.freeze(["operations", "partner_ops", "auditor"] as const);

/** One member's role with what the super admin added to it or took from it. */
export interface StaffAccess {
  readonly role: StaffRole;
  readonly extra: readonly StaffAction[];
  readonly revoked: readonly StaffAction[];
}

/** Whoever a permission question is about: a role alone, or a member's access. */
export type StaffWho = StaffRole | StaffAccess | null | undefined;

const NO_ACTIONS: readonly StaffAction[] = Object.freeze([]);

/** The switchable actions in a stored list, in SWITCHABLE_ACTIONS order; anything else is dropped. */
export function switchableActions(v: unknown): readonly StaffAction[] {
  if (!Array.isArray(v) || v.length === 0) return NO_ACTIONS;
  return Object.freeze(SWITCHABLE_ACTIONS.filter((a) => v.includes(a)));
}

/**
 * A member's access from what the database holds. A role that cannot be
 * switched, missing columns (20270118_10 has not run) and any value that is
 * not a list read as the role alone. An action in both lists is revoked.
 */
export function toStaffAccess(role: unknown, extra?: unknown, revoked?: unknown): StaffAccess | null {
  const known = toStaffRole(role);
  if (known === null) return null;
  if (!SWITCHABLE_ROLES.includes(known)) return Object.freeze({ role: known, extra: NO_ACTIONS, revoked: NO_ACTIONS });
  const off = switchableActions(revoked);
  const on = switchableActions(extra).filter((a) => !off.includes(a));
  return Object.freeze({ role: known, extra: Object.freeze(on), revoked: off });
}

/** The role inside either form. */
export function staffRoleOf(who: StaffWho): StaffRole | null {
  return toStaffRole(typeof who === "object" && who !== null ? who.role : who);
}

/**
 * Fails closed. No role, a role outside the union and an action outside the
 * union all give false, super_admin included. A member's access is the role's
 * matrix row, plus what was added, minus what was taken; only a switchable
 * action of a switchable role can differ from the matrix.
 */
export function staffCan(who: StaffWho, action: StaffAction): boolean {
  const known = staffRoleOf(who);
  if (known === null) return false;
  const byRole = STAFF_MATRIX[known].has(action);
  if (typeof who !== "object" || who === null) return byRole;
  if (!SWITCHABLE_ROLES.includes(known) || !SWITCHABLE_ACTIONS.includes(action)) return byRole;
  if (who.revoked.includes(action)) return false;
  return byRole || who.extra.includes(action);
}
