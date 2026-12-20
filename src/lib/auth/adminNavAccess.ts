/**
 * Which admin pages each staff role is offered (owner answer ٢١٠, Task 3.4):
 * the admin console shows each role only its own tools.
 *
 * ADMIN_PAGE_ACTION says what each admin page exists to do, as a StaffAction.
 * An item is shown when the role may do that action (STAFF_MATRIX):
 *   - `read` — a page for looking (overview, revenue, the users list, the
 *     audit log…). Every role sees it; a write button on it is refused by the
 *     server, and the users list hides its delete affordance (staffMaySee).
 *   - any other action — a page that exists to do that write (settings, team,
 *     pricing, coupons, grants…). Only a role holding the action sees it.
 * So super_admin sees everything, operations its day-to-day queues plus the
 * read pages, and auditor only the read pages. marketing (outreach,
 * 2026-12-07) holds no `read`: it sees the outreach page alone, and
 * adminHomeFor sends it there from the console root.
 *
 * An admin page missing from the table is shown to super admins only, so a new
 * item cannot default open (adminNavByRole.test.ts also fails until it is
 * classified). A page outside /dashboard/admin (the admin's own /settings) is
 * not an admin tool and is always shown.
 *
 * A null role means the browser could not read one — before 20261019_30 runs
 * public.staff_role() does not exist, and any read error looks the same. The
 * nav then stays as it is today (everything); the server enforces the real
 * rule (requireStaff), including "an admin with no row is an auditor".
 *
 * Both admin navs use this: src/components/admin/adminNavByRole.ts (the
 * console sidebar) and ADMIN_SIDEBAR (src/constants/navigation.sidebars.primary.ts).
 * Pure, with only a relative import, so `node --test` can load it.
 */
import { staffCan, type StaffAction, type StaffWho } from "./staffRoles.ts";

export const ADMIN_PAGE_ACTION: Readonly<Record<string, StaffAction>> = Object.freeze({
  // ── Read pages ─────────────────────────────────────────────────────────────
  "/dashboard/admin": "read",
  "/dashboard/admin/revenue": "payments.read",
  "/dashboard/admin/users": "read",
  "/dashboard/admin/business": "read",
  "/dashboard/admin/subscriptions": "read",
  "/dashboard/admin/subscriptions/orders": "payments.read",
  "/dashboard/admin/subscriptions/payments": "read",
  "/dashboard/admin/ai-usage": "read",
  // Legal Graph Explorer: GET /api/v1/admin/graph-explorer is requireStaff("read").
  "/dashboard/admin/graph-explorer": "read",
  // l14 «تغطية الإحالات»: GET /api/v1/admin/library-links-coverage is requireStaff("read").
  "/dashboard/admin/library-links-coverage": "read",
  "/dashboard/admin/ai-usage/credits": "read",
  "/dashboard/admin/ai-usage/reports": "read",
  // l21 fixer (review money L4, owner file 01 / 04 §2): the moderators only — super_admin and partner_ops
  "/dashboard/admin/reviews": "reviews.moderate",
  "/dashboard/admin/platform": "read",
  "/dashboard/admin/audit-log": "read",
  "/dashboard/admin/reports": "read",
  // P3 Task 10: «حملة المؤسس» — the overview is requireStaff("read"); pause /
  // capacity / retry activation are settings.write on the server.
  "/dashboard/admin/founder": "read",
  // l8 (owner item 5): «العروض» — the list and stats are requireStaff("read");
  // create / edit / stop are settings.write on the server.
  "/dashboard/admin/offers": "read",
  // l9 testinfra (owner file 19 §1ج): «دفعات الاختبار» — its purge is users.delete (super admin)
  "/dashboard/admin/test-batches": "users.delete",
  // l16 (C33): pages that were not classified. «المشاهير» and its two
  // sub-pages are «قيد التفعيل» screens with no write.
  "/dashboard/admin/celebrities": "read",
  "/dashboard/admin/celebrities/referrals": "read",
  "/dashboard/admin/celebrities/upgrade": "read",

  // ── Operations' day-to-day queues ──────────────────────────────────────────
  "/dashboard/admin/provider-verification": "verifications.decide",
  "/dashboard/admin/provider-verification/firms": "verifications.decide",
  "/dashboard/admin/entitlements/requests": "entitlements.decide",
  "/dashboard/admin/service-orders": "orders.manage",
  // l21 memo (owner v4.5 file 03 §5): «استهلاك المذكرات» shows phones / e-mails — orders.manage
  "/dashboard/admin/memo-usage": "orders.manage",
  "/dashboard/admin/marketplace/orders": "orders.manage",
  "/dashboard/admin/disputes": "orders.manage",
  "/dashboard/admin/tickets": "tickets.manage",
  "/dashboard/admin/feature-requests": "tickets.manage",
  "/dashboard/admin/founder-notes": "tickets.manage",
  "/dashboard/admin/library-issue-reports": "tickets.manage",
  // q372: operations lift library locks («قفل المكتبة» tab). The page's other
  // writes (opening a lock, the monitor's numbers) stay settings.write on the
  // server, and the locks panel hides the lock form from operations.
  "/dashboard/admin/security": "library.lock_lift",
  "/dashboard/admin/community/moderation": "community.moderate",
  "/dashboard/admin/community/reports": "community.moderate",

  // ── Super admin tools ──────────────────────────────────────────────────────
  "/dashboard/admin/team": "staff.manage",
  "/dashboard/admin/users/roles": "staff.manage",
  "/dashboard/admin/users/new": "users.change_type",
  "/dashboard/admin/settings": "settings.write",
  "/dashboard/admin/pricing": "settings.write",
  "/dashboard/admin/features": "settings.write",
  "/dashboard/admin/system": "settings.write",
  "/dashboard/admin/system/backup": "settings.write",
  "/dashboard/admin/sector-profiles": "settings.write",
  "/dashboard/admin/subscriptions/coupons": "settings.write",
  "/dashboard/admin/content/laws": "settings.write",
  "/dashboard/admin/content/articles": "content.delete",
  // l13 (owner Q194/Q195): «المجلة التشريعية» — entry writes are content.delete,
  // building / approving / sending an issue broadcasts.send (both super admin today).
  "/dashboard/admin/journal": "content.delete",
  "/dashboard/admin/entitlements": "entitlements.grant",
  "/dashboard/admin/library-invitations": "entitlements.grant",
  "/dashboard/admin/library-subscriptions": "entitlements.grant",
  // l8 owner item 9: the library per account type (its PUT is settings.write)
  "/dashboard/admin/library-access": "settings.write",
  "/dashboard/admin/broadcasts": "broadcasts.send",
  "/dashboard/admin/payouts": "subscriptions.write",
  // l20 (L20-08) «روابط السداد المباشرة»; l21 (owner file 01 §2): every route is
  // payment_links.write + role super_admin or partner_ops.
  "/dashboard/admin/payment-links": "payment_links.write",
  // l23 sayegh (owner س١٢): «الصائغ القانوني v2: نصوص المراحل» — the super_admin alone (its API adds role === super_admin)
  "/dashboard/admin/sayegh": "settings.write",
  // r33 (owner v10, OWN19-01): «معاينة الورك فلوز والأدوات» — the same check
  "/dashboard/admin/ai-preview": "settings.write",

  // ── Outreach (2026-12-07) ──────────────────────────────────────────────────
  // «حملات واتساب للمحامين»: every /api/v1/admin/outreach handler is
  // requireStaff("outreach.manage") — super_admin and marketing.
  "/dashboard/admin/outreach": "outreach.manage",
});

/**
 * l21 (owner file 01 §1): the library administration pages. Each needs
 * library.admin ON TOP of its own action (partner_ops never sees them), as
 * every /api/v1/admin/library* and graph-* handler does on the server.
 * `/dashboard/admin/library` and every page whose first segment starts with
 * "library", plus the graph explorer, the laws content editor and the
 * security page (its tabs are library locks and monitoring).
 */
export function isLibraryAdminPath(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "");
  const m = /^\/dashboard\/admin\/([^/]+)/.exec(path);
  if (!m) return false;
  const first = m[1];
  if (first.startsWith("library") || first.startsWith("graph-")) return true;
  if (first === "security") return true;
  return path === "/dashboard/admin/content/laws" || path.startsWith("/dashboard/admin/content/laws/");
}

/** The action an unclassified admin page falls back to: super admins only. */
const UNCLASSIFIED: StaffAction = "staff.manage";

/**
 * May this role be shown a tool for this action? A null/undefined role (not
 * readable in the browser) is shown everything — the server decides.
 */
export function staffMaySee(role: StaffWho, action: StaffAction): boolean {
  if (role === null || role === undefined) return true;
  return staffCan(role, action);
}

/**
 * l16 (C33): the action an admin PAGE needs, for the console's page guard
 * (src/app/dashboard/admin/AdminPageGuard.tsx). The exact path first, then
 * the longest classified parent (`/dashboard/admin/users/<id>` is a users
 * page; `/dashboard/admin/subscriptions/orders/<id>/invoice` an orders
 * page), with one rule for ids: `/dashboard/admin/users/<id>/view-as` is
 * `users.view_as` (its API is super admin only). The console root matches itself only, so
 * an unclassified page falls back to super admins (as in the nav).
 */
export function adminPageAction(pathname: string): StaffAction {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path !== "/dashboard/admin" && !path.startsWith("/dashboard/admin/")) return "read";
  if (Object.hasOwn(ADMIN_PAGE_ACTION, path)) return ADMIN_PAGE_ACTION[path];
  if (/^\/dashboard\/admin\/users\/[^/]+\/view-as$/.test(path)) return "users.view_as";
  let best: string | null = null;
  for (const key of Object.keys(ADMIN_PAGE_ACTION)) {
    if (key === "/dashboard/admin") continue;
    if (path.startsWith(`${key}/`) && (best === null || key.length > best.length)) best = key;
  }
  return best === null ? UNCLASSIFIED : ADMIN_PAGE_ACTION[best];
}

/** May this role open this admin page? A null role (unreadable) may — the server decides. */
export function adminPageAllowed(pathname: string, role: StaffWho): boolean {
  if (isLibraryAdminPath(pathname) && !staffMaySee(role, "library.admin")) return false;
  return staffMaySee(role, adminPageAction(pathname));
}

/**
 * Where the console root sends this role. A role that may `read` (or an
 * unreadable role — the server decides) stays on /dashboard/admin; a role
 * without `read` that holds outreach.manage (marketing) lands on the outreach
 * page instead of a refusal; any other role gets null (the guard refuses).
 */
export function adminHomeFor(role: StaffWho): string | null {
  if (staffMaySee(role, "read")) return "/dashboard/admin";
  if (staffMaySee(role, "outreach.manage")) return "/dashboard/admin/outreach";
  return null;
}

/** Is this nav href shown to this role? */
export function adminHrefVisible(href: string, role: StaffWho): boolean {
  if (href !== "/dashboard/admin" && !href.startsWith("/dashboard/admin/")) return true;
  if (isLibraryAdminPath(href) && !staffMaySee(role, "library.admin")) return false;
  const action = Object.hasOwn(ADMIN_PAGE_ACTION, href) ? ADMIN_PAGE_ACTION[href] : UNCLASSIFIED;
  return staffMaySee(role, action);
}

/**
 * The groups with only the items this role is shown; a group left empty is
 * dropped. Every other field of a group and an item is kept as it is, and the
 * input is never changed.
 */
export function filterNavGroupsByRole<G extends { items: ReadonlyArray<{ href: string }> }>(
  groups: readonly G[],
  role: StaffWho,
): G[] {
  if (role === null || role === undefined) return [...groups];
  return groups.flatMap((group) => {
    const items = group.items.filter((item) => adminHrefVisible(item.href, role));
    if (items.length === 0) return [];
    return items.length === group.items.length ? [group] : [{ ...group, items }];
  });
}
