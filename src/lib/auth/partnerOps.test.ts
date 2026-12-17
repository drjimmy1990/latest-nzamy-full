/**
 * partnerOps.test.ts — batch l21, owner package v4.5, file 01 «partner_ops»:
 * what the executive partner is shown in the admin console (TC-16 / TC-17 on
 * the screen side) and the notice the super admins get for his money actions
 * (TC-18). The server gates are adminRouteGates.test.ts; the database is
 * supabase/tests/rls/l21_partner_ops_role.test.sql and
 * l21_partner_ops_refund.test.sql.
 *
 * NEGATIVE CONTROL: drop the `isLibraryAdminPath(...)` line from
 * adminHrefVisible in ./adminNavAccess.ts — "the library administration is
 * hidden from partner_ops" fails (library-links-coverage is a `read` page).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/auth/partnerOps.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { ADMIN_NAV_SECTIONS } from "../../constants/adminNavItems.ts";
import { ADMIN_PAGE_ACTION, adminHrefVisible, adminPageAllowed, filterNavGroupsByRole, isLibraryAdminPath } from "./adminNavAccess.ts";
import {
  notifiesSuperAdmins,
  partnerMoneyNotice,
  PARTNER_ROLE_AR,
} from "./partnerOpsNoticeText.ts";
import { paymentLinksRoleRefusal } from "../payments/paymentLinksGate.ts";
import { STAFF_ROLE_LABELS_AR, STAFF_ROLE_SUMMARY_AR, STAFF_ROLES_IN_ORDER } from "./staffManagement.ts";

test("the library administration is hidden from partner_ops, page and nav (owner file 01 §1)", () => {
  const library = Object.keys(ADMIN_PAGE_ACTION).filter((p) => isLibraryAdminPath(p));
  assert.ok(library.length >= 8, `only ${library.length} library pages classified`);
  for (const path of library) {
    assert.equal(adminHrefVisible(path, "partner_ops"), false, path);
    assert.equal(adminPageAllowed(path, "partner_ops"), false, path);
    assert.equal(adminPageAllowed(`${path}/some-id`, "partner_ops"), false, `${path}/<id>`);
  }
  for (const path of ["/dashboard/admin/library-links-coverage", "/dashboard/admin/graph-explorer", "/dashboard/admin/library-issue-reports",
    "/dashboard/admin/library-access", "/dashboard/admin/content/laws", "/dashboard/admin/security", "/dashboard/admin/library"]) {
    assert.equal(isLibraryAdminPath(path), true, path);
    assert.equal(adminPageAllowed(path, "partner_ops"), false, path);
  }
  // the reader's library is not the administration
  for (const path of ["/laws", "/laws/x", "/dashboard/admin/users", "/dashboard/admin/journal", "/dashboard/admin/tickets"]) {
    assert.equal(isLibraryAdminPath(path), false, path);
  }
});

test("the other roles keep the library pages exactly as before", () => {
  assert.equal(adminHrefVisible("/dashboard/admin/library-links-coverage", "auditor"), true);
  assert.equal(adminHrefVisible("/dashboard/admin/library-links-coverage", "operations"), true);
  assert.equal(adminHrefVisible("/dashboard/admin/library-issue-reports", "operations"), true);
  assert.equal(adminHrefVisible("/dashboard/admin/library-access", "super_admin"), true);
  assert.equal(adminHrefVisible("/dashboard/admin/library-access", "operations"), false); // settings.write, as before
  // a role the browser could not read: the server decides (as before)
  assert.equal(adminHrefVisible("/dashboard/admin/library-access", null), true);
});

test("TC-16: partner_ops sees verification, orders, tickets, community, users, payments and payment links", () => {
  for (const path of [
    "/dashboard/admin/provider-verification",
    "/dashboard/admin/service-orders",
    "/dashboard/admin/marketplace/orders",
    "/dashboard/admin/tickets",
    "/dashboard/admin/community/moderation",
    "/dashboard/admin/users",
    "/dashboard/admin/subscriptions",
    "/dashboard/admin/subscriptions/orders",
    "/dashboard/admin/subscriptions/payments",
    "/dashboard/admin/revenue",
    "/dashboard/admin/reviews",
    "/dashboard/admin/payment-links",
  ]) {
    assert.equal(adminPageAllowed(path, "partner_ops"), true, path);
  }
});

test("TC-17: partner_ops does not see coupons, grants, points, staff, settings, broadcasts, the journal's writes or account-type tools", () => {
  for (const path of [
    "/dashboard/admin/subscriptions/coupons",
    "/dashboard/admin/entitlements",
    "/dashboard/admin/entitlements/requests",
    "/dashboard/admin/library-invitations",
    "/dashboard/admin/team",
    "/dashboard/admin/users/roles",
    "/dashboard/admin/users/new",
    "/dashboard/admin/settings",
    "/dashboard/admin/pricing",
    "/dashboard/admin/system/backup",
    "/dashboard/admin/broadcasts",
    "/dashboard/admin/journal",
    "/dashboard/admin/test-batches",
    "/dashboard/admin/users/abc/view-as",
  ]) {
    assert.equal(adminPageAllowed(path, "partner_ops"), false, path);
  }
  // the whole console nav for partner_ops holds no forbidden page
  const nav = filterNavGroupsByRole(ADMIN_NAV_SECTIONS, "partner_ops").flatMap((g) => g.items.map((i) => i.href));
  assert.ok(nav.length > 5);
  for (const href of nav) {
    assert.equal(isLibraryAdminPath(href), false, href);
    assert.ok(!["/dashboard/admin/team", "/dashboard/admin/settings", "/dashboard/admin/broadcasts", "/dashboard/admin/subscriptions/coupons"].includes(href), href);
  }
  assert.ok(nav.includes("/dashboard/admin/payment-links"));
});

test("payment links: super_admin and partner_ops only", () => {
  assert.equal(paymentLinksRoleRefusal("partner_ops"), null);
  assert.equal(paymentLinksRoleRefusal("super_admin"), null);
  assert.equal(paymentLinksRoleRefusal("operations")?.status, 403);
});

// Release 30 (L2): the super admin can give «روابط السداد» to any member by name
// (owner v9, OWN16-02), so the money notice is no longer the partner's alone.
test("TC-18: every member's money action but the super admin's notifies the super admins; the notice is Arabic and leaks no role code", () => {
  for (const role of ["partner_ops", "operations", "auditor"]) assert.equal(notifiesSuperAdmins(role), true, role);
  for (const role of ["super_admin", null, undefined, "Partner_Ops"]) {
    assert.equal(notifiesSuperAdmins(role), false, String(role));
  }
  const link = { kind: "payment_link_created", referenceCode: "PL-7", customerName: "عميل", totalHalalas: 100, testMode: false } as const;
  assert.equal(partnerMoneyNotice(link, "operations").title, "عضو الفريق (عمليات) أنشأ رابط دفع PL-7");
  assert.equal(partnerMoneyNotice(link, "partner_ops").title, `${PARTNER_ROLE_AR} أنشأ رابط دفع PL-7`);
  const created = partnerMoneyNotice({ kind: "payment_link_created", referenceCode: "PL-1001", customerName: "عميل", totalHalalas: 115000, testMode: true });
  assert.ok(created.title.includes(PARTNER_ROLE_AR) && created.title.includes("PL-1001") && created.title.includes("تجريبية"));
  assert.ok(created.body.includes("١٬١٥٠ ر.س"), created.body);
  assert.equal(created.href, "/dashboard/admin/payment-links");
  const canceled = partnerMoneyNotice({ kind: "payment_link_canceled", referenceCode: "PL-1001", totalHalalas: null });
  assert.ok(canceled.title.includes("ألغى") && canceled.body.includes("—"));
  const refund = partnerMoneyNotice({ kind: "refund", orderId: "0123456789abcdef", totalHalalas: null, reason: "  طلب   العميل  " });
  assert.equal(refund.body, "العملية 01234567 — السبب: طلب العميل");
  assert.equal(refund.href, "/dashboard/admin/subscriptions/orders");
  for (const n of [created, canceled, refund]) {
    assert.equal(/partner_ops|n8n|super_admin/i.test(`${n.title} ${n.body}`), false);
  }
});

test("the team pages list five roles; the partner's label and summary are Arabic", () => {
  // 4 since l21 (partner_ops); 5 since outreach (marketing, 2026-12-07)
  assert.equal(STAFF_ROLES_IN_ORDER.length, 5);
  assert.equal(STAFF_ROLE_LABELS_AR.partner_ops, "شريك تنفيذي");
  assert.match(STAFF_ROLE_SUMMARY_AR.partner_ops, /لا يدير المكتبة/);
  assert.equal(/partner_ops/.test(STAFF_ROLE_SUMMARY_AR.partner_ops), false);
});

// The licence decision: since owner v9 ح٢١ (16 Dec 2026) no member but the super admin
// causes a refund, so the partner's monitored refund is gone — src/lib/admin/refundWaiting.test.ts.
