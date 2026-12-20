/**
 * adminNavByRole.test.ts — owner answer ٢١٠ (Task 3.4): the admin console shows
 * each staff role only its own tools.
 *
 * One table (src/lib/auth/adminNavAccess.ts) says what each admin page exists
 * to do, as a StaffAction; an item is shown when the role may do that action
 * (src/lib/auth/staffRoles.ts). Both admin navs use it: the console's own
 * sidebar (./adminNavByRole.ts, rendered by AdminSidebar.tsx) and ADMIN_SIDEBAR
 * (src/constants/navigation.sidebars.primary.ts, which SharedSidebar and
 * GlobalSearch reach through getSidebarByUserType).
 *
 * A null role (the client could not read one: before 20261019_30 runs, or any
 * read error) shows everything, today's behaviour; the server enforces the
 * real rule (requireStaff).
 *
 * RUN: npx -y node@22 --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/admin/adminNavByRole.test.ts
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { ADMIN_NAV_ICON_NAMES, NAV, adminNavForRole } from "./adminNavByRole.ts";
import {
  ADMIN_PAGE_ACTION,
  adminHomeFor,
  adminHrefVisible,
  adminPageAllowed,
  filterNavGroupsByRole,
  staffMaySee,
} from "../../lib/auth/adminNavAccess.ts";
import { STAFF_MATRIX, type StaffRole } from "../../lib/auth/staffRoles.ts";
import { ADMIN_SIDEBAR, adminSidebarForRole } from "../../constants/navigation.sidebars.primary.ts";
import { getSidebarByUserType } from "../../constants/navigation.sidebars.ts";
import { readFileSync } from "node:fs";
import { ADMIN_NAV_SECTIONS } from "../../constants/adminNavItems.ts";

type Group = { items: ReadonlyArray<{ href: string }> };

const hrefsOf = (groups: readonly Group[]): string[] => groups.flatMap((g) => g.items.map((i) => i.href));
const ROLES: StaffRole[] = ["super_admin", "operations", "auditor"];

/** The pages operations and auditor must never be offered (the brief's list). */
const SUPER_ONLY = [
  "/dashboard/admin/settings",
  "/dashboard/admin/team",
  "/dashboard/admin/pricing",
  "/dashboard/admin/users/roles",
];

// ─── The console's own sidebar (AdminSidebar.tsx) ─────────────────────────────

test("super_admin sees all 45 items of the console sidebar (l16: − the four invented or closed pages; l20: + روابط السداد; l21: + استهلاك المذكرات, التقييمات الموثّقة; l23: + نصوص المراحل; outreach: + حملات واتساب للمحامين; r33: + معاينة الورك فلوز والأدوات, ملاحظات المؤسسين)", () => {
  const all = hrefsOf(NAV);
  // l9 row 54: one list for both navs — 37, plus إضافة مستخدم, الأدوار والصلاحيات,
  // سجل المدفوعات and إدارة الأسعار from the old ADMIN_SIDEBAR, minus the
  // «قريباً» page «إعدادات النظام» (/dashboard/admin/system); + دفعات الاختبار (l9 testinfra);
  // + المجلة التشريعية (l13); + تغطية الإحالات (l14 links); − إضافة مستخدم (l14: the page created nothing, now «قيد التفعيل»)
  // = 42; − التقييمات, شركات المحاماة, بروفيلات القطاعات, أكواد دعوة المكتبة (l16 C01–C03, C18) = 38;
  // + روابط السداد المباشرة (l20 L20-08, super admin only) = 39.
  // + استهلاك المذكرات (l21 memo, orders.manage) = 40;
  // + التقييمات الموثّقة (l21 counter: real platform reviews, owner file 04 §2) = 41;
  // + الصائغ القانوني: نصوص المراحل (l23 sayegh, owner س١٢, settings.write: super admin only) = 42;
  // + حملات واتساب للمحامين (outreach 2026-12-07, outreach.manage: super admin and marketing) = 43;
  // + معاينة الورك فلوز والأدوات (r33, owner v10 OWN19-01, settings.write: super admin only),
  // + ملاحظات المؤسسين (r33, owner v10 A 2.16 + 2.27, tickets.manage) = 45.
  assert.equal(all.length, 45, "the console sidebar has 45 items");
  assert.equal(new Set(all).size, all.length, "no href is listed twice");
  assert.deepEqual(adminNavForRole("super_admin"), NAV);
});

test("a null role (not readable yet) sees every item: today's behaviour", () => {
  assert.deepEqual(adminNavForRole(null), NAV);
});

test("operations sees no settings, team or pricing items", () => {
  const seen = hrefsOf(adminNavForRole("operations"));
  for (const href of SUPER_ONLY) assert.equal(seen.includes(href), false, href);
  for (const href of [
    "/dashboard/admin/system",
    "/dashboard/admin/features",
    "/dashboard/admin/subscriptions/coupons",
    "/dashboard/admin/entitlements",
    "/dashboard/admin/broadcasts",
    "/dashboard/admin/library-invitations",
    "/dashboard/admin/library-subscriptions",
  ]) {
    assert.equal(seen.includes(href), false, `${href} is a super_admin tool`);
  }
});

test("operations keeps its own day-to-day tools and the read pages", () => {
  const seen = hrefsOf(adminNavForRole("operations"));
  for (const href of [
    "/dashboard/admin",
    "/dashboard/admin/users",
    "/dashboard/admin/provider-verification",
    "/dashboard/admin/entitlements/requests",
    "/dashboard/admin/service-orders",
    "/dashboard/admin/tickets",
    "/dashboard/admin/feature-requests",
    "/dashboard/admin/founder-notes",
    "/dashboard/admin/library-issue-reports",
    "/dashboard/admin/community/moderation",
    "/dashboard/admin/community/reports",
    "/dashboard/admin/marketplace/orders",
    "/dashboard/admin/audit-log",
  ]) {
    assert.ok(seen.includes(href), href);
  }
});

test("q372: the security page (its «قفل المكتبة» tab) is offered to operations to lift locks, not to the auditor", () => {
  assert.equal(ADMIN_PAGE_ACTION["/dashboard/admin/security"], "library.lock_lift");
  for (const nav of [hrefsOf(adminNavForRole("operations")), hrefsOf(adminSidebarForRole("operations"))]) {
    assert.ok(nav.includes("/dashboard/admin/security"), "operations");
  }
  assert.ok(hrefsOf(adminNavForRole("super_admin")).includes("/dashboard/admin/security"), "super_admin");
  for (const nav of [hrefsOf(adminNavForRole("auditor")), hrefsOf(adminSidebarForRole("auditor"))]) {
    assert.equal(nav.includes("/dashboard/admin/security"), false, "auditor");
  }
});

test("q372: on the security page operations is offered lifting only — every settings.write control is hidden from it", () => {
  const read = (f: string) => readFileSync(new URL(`../../app/dashboard/admin/security/${f}`, import.meta.url), "utf8");
  const locks = read("LibraryLocksPanel.tsx");
  assert.ok(locks.includes('const canLift = staffMaySee(staffAccess, "library.lock_lift");'));
  assert.ok(locks.includes('const canCreate = staffMaySee(staffAccess, "settings.write");'));
  assert.ok(locks.includes("{canCreate && ("), "the open-a-lock form");
  assert.ok(locks.includes("{r.active && canLift && ("), "the lift controls");
  const activity = read("LibraryActivityPanel.tsx");
  assert.ok(activity.includes('const canWrite = staffMaySee(staffAccess, "settings.write");'));
  for (const gate of [
    'canWrite && r.userType !== "admin" && (', // special limit / lock this reader
    "f.open && canWrite && (", // close a review flag
    "<fieldset disabled={!canWrite}", // the monitor's numbers
  ]) {
    assert.ok(activity.includes(gate), gate);
  }
  // The limit form, removing a limit and saving the settings: each behind canWrite.
  assert.ok((activity.match(/\{canWrite && \(/g) ?? []).length >= 3);
  assert.equal(staffMaySee("operations", "settings.write"), false);
  assert.equal(staffMaySee("operations", "library.lock_lift"), true);
});

test("auditor sees no write pages: only the read items", () => {
  const seen = hrefsOf(adminNavForRole("auditor"));
  const reads = hrefsOf(NAV).filter((h) => ["read", "payments.read"].includes(ADMIN_PAGE_ACTION[h]));
  assert.deepEqual(seen, reads);
  assert.ok(seen.length > 0, "the auditor still has pages to read");
  for (const href of seen) assert.ok(["read", "payments.read"].includes(ADMIN_PAGE_ACTION[href]), href);
  for (const href of [...SUPER_ONLY, "/dashboard/admin/tickets", "/dashboard/admin/provider-verification"]) {
    assert.equal(seen.includes(href), false, href);
  }
});

test("each role sees exactly the items whose action its matrix row holds", () => {
  for (const role of ROLES) {
    const expected = hrefsOf(NAV).filter((h) => STAFF_MATRIX[role].has(ADMIN_PAGE_ACTION[h]));
    assert.deepEqual(hrefsOf(adminNavForRole(role)), expected, role);
  }
});

test("a section left with no item is dropped, not rendered empty", () => {
  for (const role of ROLES) {
    for (const group of adminNavForRole(role)) assert.ok(group.items.length > 0, `${role}: ${group.section}`);
  }
  const filtered = filterNavGroupsByRole([{ title: "write only", items: [{ href: "/dashboard/admin/settings" }] }], "auditor");
  assert.deepEqual(filtered, [], "an emptied section disappears");
});

test("the filter never changes the source nav", () => {
  const before = JSON.stringify(hrefsOf(NAV));
  adminNavForRole("auditor");
  adminNavForRole("operations");
  assert.equal(JSON.stringify(hrefsOf(NAV)), before);
});

// l16 (§٨-2): the founder campaign moved from next to «الأمان» into the
// owner's section ٣ «الاشتراكات والفوترة والأسعار», with the coupons and offers.
test("«حملة المؤسس» sits after «العروض» in the billing section of both navs, and is a read page", () => {
  const FOUNDER = "/dashboard/admin/founder";
  assert.equal(ADMIN_PAGE_ACTION[FOUNDER], "read", "the overview is requireStaff(\"read\"); its writes are gated on the server");
  for (const groups of [NAV.map((g) => ({ title: g.section, items: g.items })), ADMIN_SIDEBAR] as ReadonlyArray<ReadonlyArray<{ title?: string; items: ReadonlyArray<{ href: string; label: string }> }>>) {
    const group = groups.find((g) => g.items.some((i) => i.href === FOUNDER));
    assert.ok(group, "the founder item is listed");
    assert.equal(group.title, "الاشتراكات والفوترة والأسعار");
    const at = group.items.findIndex((i) => i.href === FOUNDER);
    assert.equal(group.items[at - 1]?.href, "/dashboard/admin/offers", "next to the offers item");
    assert.equal(group.items[at].label, "حملة المؤسس");
  }
  for (const role of ROLES) assert.ok(hrefsOf(adminNavForRole(role)).includes(FOUNDER), role);
});

// ─── l16 (owner package 25 Nov): the six sections, the delisted pages ────────

test("l16 §٨-2: the console nav is the owner's six sections, in his order", () => {
  assert.deepEqual(NAV.map((g) => g.section), [
    "لوحة القيادة والتحليلات",
    "العملاء والمنشآت",
    "الاشتراكات والفوترة والأسعار",
    "العمليات والدعم والسوق",
    "المعرفة والمحتوى والذكاء",
    "الحوكمة والأمان والنظام",
  ]);
  for (const g of NAV) assert.ok(g.items.length > 0, g.section);
});

test("l16 C01–C03/C18: the invented and closed pages are offered in no admin nav", () => {
  const navs = [hrefsOf(NAV), hrefsOf(ADMIN_SIDEBAR)];
  for (const role of ROLES) navs.push(hrefsOf(adminNavForRole(role)), hrefsOf(adminSidebarForRole(role)));
  for (const nav of navs) {
    // l21 counter: /dashboard/admin/reviews moderates the real verified reviews now (owner file 04 §2)
    for (const gone of [
      "/dashboard/admin/provider-verification/firms",
      "/dashboard/admin/sector-profiles",
      "/dashboard/admin/library-invitations",
    ]) {
      assert.equal(nav.includes(gone), false, gone);
    }
  }
});

test("l16 C01–C03: the three invented pages say «قيد التفعيل» and keep no invented rows", () => {
  // l21 counter: reviews/page.tsx left this list — it moderates real platform reviews now.
  for (const rel of ["provider-verification/firms/page.tsx", "sector-profiles/page.tsx"]) {
    const page = readFileSync(new URL(`../../app/dashboard/admin/${rel}`, import.meta.url), "utf8");
    assert.match(page, /<DashboardComingSoon/, rel);
    const code = page.replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(code, /useAdminSettings|localStorage|SSO pending|F-00\d|G-00\d|const REVIEWS/, rel);
  }
});

test("l16 C23: every nav item names an icon the console can draw (no silent ChartBar fallback)", () => {
  for (const s of ADMIN_NAV_SECTIONS) {
    for (const i of s.items) assert.ok(ADMIN_NAV_ICON_NAMES.includes(i.icon), `${i.href}: ${i.icon}`);
  }
});

// ─── The classification table ─────────────────────────────────────────────────

test("every admin href in both navs is classified (a new item cannot default open)", () => {
  const admin = [...hrefsOf(NAV), ...hrefsOf(ADMIN_SIDEBAR)].filter((h) => h.startsWith("/dashboard/admin"));
  const missing = [...new Set(admin)].filter((h) => !Object.hasOwn(ADMIN_PAGE_ACTION, h));
  assert.deepEqual(missing, [], "add each new admin page to ADMIN_PAGE_ACTION");
});

test("every classified action is one the matrix knows", () => {
  for (const [href, action] of Object.entries(ADMIN_PAGE_ACTION)) {
    assert.ok(STAFF_MATRIX.super_admin.has(action), `${href}: ${action}`);
  }
});

test("an unclassified admin page is for super admins only; a page outside the console is for everyone", () => {
  assert.equal(adminHrefVisible("/dashboard/admin/brand-new-tool", "super_admin"), true);
  assert.equal(adminHrefVisible("/dashboard/admin/brand-new-tool", "operations"), false);
  assert.equal(adminHrefVisible("/dashboard/admin/brand-new-tool", "auditor"), false);
  assert.equal(adminHrefVisible("/dashboard/admin/brand-new-tool", null), true);
  for (const role of [...ROLES, null]) assert.equal(adminHrefVisible("/settings", role), true, String(role));
  // a prototype key is not a classification
  assert.equal(adminHrefVisible("/dashboard/admin/constructor", "operations"), false);
});

test("staffMaySee: a null role may see everything; a known role follows the matrix", () => {
  assert.equal(staffMaySee(null, "users.delete"), true);
  assert.equal(staffMaySee(undefined, "users.delete"), true);
  assert.equal(staffMaySee("super_admin", "users.delete"), true);
  assert.equal(staffMaySee("operations", "users.delete"), false);
  assert.equal(staffMaySee("auditor", "users.delete"), false);
  assert.equal(staffMaySee("operations", "tickets.manage"), true);
  assert.equal(staffMaySee("auditor", "read"), true);
});

test("filterNavGroupsByRole keeps the group's own fields", () => {
  const groups = [
    { title: "A", items: [{ href: "/dashboard/admin/settings", label: "s" }, { href: "/dashboard/admin", label: "o" }] },
    { title: "B", items: [{ href: "/dashboard/admin/team", label: "t" }] },
  ];
  assert.deepEqual(filterNavGroupsByRole(groups, "operations"), [
    { title: "A", items: [{ href: "/dashboard/admin", label: "o" }] },
  ]);
});

// ─── ADMIN_SIDEBAR (SharedSidebar / GlobalSearch) ─────────────────────────────

// l9 row 54: ADMIN_SIDEBAR is the console list (45 since r33) plus the personal /settings.
test("ADMIN_SIDEBAR: super_admin and a null role see all 46 items", () => {
  assert.equal(hrefsOf(ADMIN_SIDEBAR).length, 46, "ADMIN_SIDEBAR has 46 items");
  assert.deepEqual(adminSidebarForRole("super_admin"), ADMIN_SIDEBAR);
  assert.deepEqual(adminSidebarForRole(null), ADMIN_SIDEBAR);
});

test("ADMIN_SIDEBAR: operations sees no settings, team, roles or pricing item; the personal /settings stays", () => {
  const seen = hrefsOf(adminSidebarForRole("operations"));
  for (const href of SUPER_ONLY) assert.equal(seen.includes(href), false, href);
  assert.ok(seen.includes("/settings"), "the admin's own account settings are not an admin tool");
  assert.ok(seen.includes("/dashboard/admin/tickets"));
});

test("ADMIN_SIDEBAR: auditor sees only read pages (plus the personal /settings)", () => {
  for (const href of hrefsOf(adminSidebarForRole("auditor"))) {
    if (href === "/settings") continue;
    assert.ok(["read","payments.read"].includes(ADMIN_PAGE_ACTION[href]), href);
  }
  for (const group of adminSidebarForRole("auditor")) assert.ok(group.items.length > 0);
});

test("getSidebarByUserType hands an admin's staff role to the filter", () => {
  const sidebar = (role: StaffRole | null | undefined) =>
    hrefsOf(getSidebarByUserType("admin", "full", null, [], null, null, null, false, "SA", null, role));
  assert.equal(sidebar("operations").includes("/dashboard/admin/pricing"), false);
  assert.equal(sidebar("auditor").includes("/dashboard/admin/tickets"), false);
  assert.ok(sidebar("super_admin").includes("/dashboard/admin/pricing"));
  assert.ok(sidebar(null).includes("/dashboard/admin/pricing"), "null: today's full nav");
  assert.ok(sidebar(undefined).includes("/dashboard/admin/pricing"), "an older caller without the argument: today's full nav");
});

// ─── File 15 row 54 (l9): one admin list ─────────────────────────────────────

test("row 54: both admin navs list the same pages, the companies list included, no mock payouts or disputes", () => {
  const consoleNav = hrefsOf(NAV);
  const shared = hrefsOf(ADMIN_SIDEBAR).filter((h) => h !== "/settings");
  assert.deepEqual(shared, consoleNav);
  for (const nav of [consoleNav, shared]) {
    assert.ok(nav.includes("/dashboard/admin/business"), "the real companies list");
    for (const mock of ["/dashboard/admin/payouts", "/dashboard/admin/disputes"]) assert.equal(nav.includes(mock), false, mock);
  }
  for (const g of ADMIN_SIDEBAR) for (const i of g.items) assert.notEqual(i.badge, "جديد", i.href);
});

test("«إضافة مستخدم» is not offered while the page cannot create an account (live check row 30)", () => {
  assert.equal(hrefsOf(NAV).includes("/dashboard/admin/users/new"), false);
  const page = readFileSync(new URL("../../app/dashboard/admin/users/new/page.tsx", import.meta.url), "utf8");
  assert.match(page, /<DashboardComingSoon/);
  const code = page.replace(/\/\/.*$/gm, ""); // comments quote what was removed
  assert.doesNotMatch(code, /تم إنشاء الحساب|setSubmitted/);
});

// ─── Outreach (2026-12-07): marketing ─────────────────────────────────────────

test("outreach: the page is outreach.manage, next to the broadcasts, with an icon both navs draw", () => {
  assert.equal(ADMIN_PAGE_ACTION["/dashboard/admin/outreach"], "outreach.manage");
  const items = ADMIN_NAV_SECTIONS.flatMap((s) => s.items as ReadonlyArray<{ href: string; label: string; icon: string }>);
  const i = items.findIndex((x) => x.href === "/dashboard/admin/outreach");
  assert.ok(i > 0, "the outreach item is in the console nav");
  assert.equal(items[i].label, "حملات واتساب للمحامين");
  assert.equal(items[i - 1].href, "/dashboard/admin/broadcasts");
  assert.ok((ADMIN_NAV_ICON_NAMES as readonly string[]).includes(items[i].icon), items[i].icon);
});

test("outreach: marketing is offered the outreach page alone; operations, auditor and partner_ops never", () => {
  assert.deepEqual(hrefsOf(adminNavForRole("marketing")), ["/dashboard/admin/outreach"]);
  assert.deepEqual(hrefsOf(adminSidebarForRole("marketing")).sort(), ["/dashboard/admin/outreach", "/settings"]);
  for (const role of ["operations", "auditor", "partner_ops"] as const) {
    assert.equal(hrefsOf(adminNavForRole(role)).includes("/dashboard/admin/outreach"), false, role);
    assert.equal(adminPageAllowed("/dashboard/admin/outreach", role), false, role);
  }
  assert.ok(hrefsOf(adminNavForRole("super_admin")).includes("/dashboard/admin/outreach"));
});

test("outreach: marketing opens no other admin page by its address", () => {
  assert.equal(adminPageAllowed("/dashboard/admin/outreach", "marketing"), true);
  assert.equal(adminPageAllowed("/dashboard/admin/outreach/", "marketing"), true);
  for (const href of hrefsOf(NAV)) {
    if (href === "/dashboard/admin/outreach") continue;
    assert.equal(adminPageAllowed(href, "marketing"), false, href);
  }
  assert.equal(adminPageAllowed("/dashboard/admin/users/00000000-0000-0000-0000-000000000001", "marketing"), false);
  assert.equal(adminPageAllowed("/dashboard/admin/unclassified-page", "marketing"), false);
});

test("outreach: the console root sends marketing to its page; the other roles stay; a null role stays (the server decides)", () => {
  assert.equal(adminHomeFor("marketing"), "/dashboard/admin/outreach");
  for (const role of ["super_admin", "operations", "auditor", "partner_ops"] as const) {
    assert.equal(adminHomeFor(role), "/dashboard/admin", role);
  }
  assert.equal(adminHomeFor(null), "/dashboard/admin");
  assert.equal(adminHomeFor(undefined), "/dashboard/admin");
  assert.equal(adminHomeFor("nobody" as StaffRole), null);
});

test("outreach: AdminPageGuard redirects the console root with router.replace to adminHomeFor's page", () => {
  const guard = readFileSync(new URL("../../app/dashboard/admin/AdminPageGuard.tsx", import.meta.url), "utf8");
  assert.ok(guard.includes("const home = adminHomeFor(staffAccess);"));
  assert.ok(guard.includes('=== "/dashboard/admin"'), "only the console root redirects");
  assert.ok(guard.includes("router.replace(redirectTo)"));
  assert.ok(guard.includes("if (allowed) return <>{children}</>;"), "an allowed page renders as before");
});
