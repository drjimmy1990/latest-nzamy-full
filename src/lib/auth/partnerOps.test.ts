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
  licenceDecisionRefundMonitor,
  LICENCE_REJECT_REFUND_REASON_AR,
  notifiesSuperAdmins,
  partnerMoneyNotice,
  PARTNER_ROLE_AR,
} from "./partnerOpsNoticeText.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MIN_OVERRIDE_REASON_CHARS } from "../payments/refundEligibility.ts";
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

test("TC-18: only partner_ops money actions notify the super admins; the notice is Arabic and leaks no role code", () => {
  assert.equal(notifiesSuperAdmins("partner_ops"), true);
  for (const role of ["super_admin", "operations", "auditor", null, undefined, "Partner_Ops"]) {
    assert.equal(notifiesSuperAdmins(role), false, String(role));
  }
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

// ── l21 fixer (review M1): a licence decision by partner_ops never refunds silently ──
// NEGATIVE CONTROL (run, FAILED as expected): the route's founder call without
// `, refundMonitor)` → "the verifications route sends every refund it triggers
// down the monitored path" fails.
test("M1: a partner's licence decision that refunds records the reason automatically; other roles unchanged", () => {
  assert.deepEqual(licenceDecisionRefundMonitor("partner_ops", "reject", null), { role: "partner_ops", reason: "رفض توثيق الرخصة" });
  assert.deepEqual(licenceDecisionRefundMonitor("partner_ops", "reject", "  صورة   غير واضحة "),
    { role: "partner_ops", reason: "رفض توثيق الرخصة: صورة غير واضحة" });
  assert.equal(licenceDecisionRefundMonitor("partner_ops", "approve", "")?.reason.startsWith("اعتماد توثيق الرخصة"), true);
  for (const role of ["super_admin", "operations", "auditor", null, undefined]) {
    assert.equal(licenceDecisionRefundMonitor(role, "reject", "x"), null, String(role));
  }
  // the automatic reason passes the monitored path's own length rule (else the refund would 400 and wait)
  assert.ok(LICENCE_REJECT_REFUND_REASON_AR.length >= MIN_OVERRIDE_REASON_CHARS);
});

test("M1: the verifications route sends every refund it triggers down the monitored path, then tells the super admins", () => {
  const src = (rel: string) => readFileSync(join(import.meta.dirname, "..", "..", rel), "utf8");
  const route = src("app/api/v1/admin/verifications/[id]/route.ts");
  assert.ok(route.includes('const refundMonitor = licenceDecisionRefundMonitor(gate.role, action === "approve" ? "approve" : "reject", reason);'));
  assert.ok(route.includes('settleFounderSeatAfterDecision(adminClient, gate.userId, userId, action === "approve" ? "approve" : "reject", refundMonitor)'));
  assert.ok(route.includes('settleHeldPlansAfterDecision(adminClient, gate.userId, userId, action === "approve" ? "approve" : "reject", true, "own", refundMonitor)'));
  assert.ok(route.includes("settleFirmMembersHeldPlansAfterApproval(adminClient, gate.userId, updatedFirmId, userId, refundMonitor)"));
  assert.ok(route.includes('await notifySuperAdminsOfPartnerAction(gate.role, { kind: "refund", orderId, totalHalalas: null, reason: refundMonitor.reason });'));
  for (const rel of ["lib/membership/founderVerificationServer.ts", "lib/payments/heldPlanActivationServer.ts"]) {
    assert.ok(src(rel).includes("monitored ? { monitored } : {},"), rel);
  }
  // the firm members' release passes it through as well
  assert.ok(src("lib/payments/heldPlanActivationServer.ts").includes('settleHeldPlansAfterDecision(admin, actorId, memberId, "approve", true, "firm", monitored)'));
});
