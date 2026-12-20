/**
 * adminRouteGates.test.ts — owner answer ٢١٠ (Task 3.3): every destructive
 * admin write needs the right staff role, and each successful one leaves one
 * row in public.admin_audit_events.
 *
 * Two halves:
 *   1. The pure role decision (./staffDecision.ts) and the audit row builder
 *      (./adminAuditRow.ts), executed.
 *   2. Source pins on the route handlers. The routes import `next/server` and
 *      the Supabase clients, so `node --test` cannot import and run them; the
 *      technique is the one src/app/api/v1/admin/entitlements/grant/route.test.ts
 *      uses. Comments are stripped first, so prose that names `requireAdmin`
 *      or `admin_audit_events` neither satisfies nor breaks a pin.
 *
 * RUN: npx -y node@22 --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/auth/adminRouteGates.test.ts
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { STAFF_MATRIX, type StaffAction, type StaffRole } from "./staffRoles.ts";
import {
  STAFF_CHECK_UNAVAILABLE_AR,
  STAFF_ONLY_AR,
  isMissingStaffTable,
  staffDecision,
  usersPatchActions,
} from "./staffDecision.ts";
import { buildAdminAuditRow, isMissingAuditColumn } from "./adminAuditRow.ts";

const SRC = join(import.meta.dirname, "..", "..");
const ADMIN_API = join(SRC, "app", "api", "v1", "admin");

const ALL_ACTIONS = [...STAFF_MATRIX.super_admin] as StaffAction[];
// l21: library.admin is the library administration AREA (a read of its
// screens for the auditor), not a write — the auditor holds it.
const WRITE_ACTIONS = ALL_ACTIONS.filter((a) => a !== "read" && a !== "payments.read" && a !== "library.admin");

// ─── 1. The pure role decision ────────────────────────────────────────────────

test("the refusal copy is the brief's, verbatim", () => {
  assert.equal(STAFF_ONLY_AR, "هذا الإجراء لقيادة المنصة فقط");
  assert.equal(STAFF_CHECK_UNAVAILABLE_AR, "تعذّر التحقق من صلاحيتك الآن — أعد المحاولة");
});

test("a role that may not is a 403 with the brief's copy", () => {
  const d = staffDecision({ isAdmin: true, role: "operations", tableMissing: false }, "users.delete");
  assert.deepEqual(d, { allowed: false, role: "operations", status: 403, error: STAFF_ONLY_AR });
  const none = staffDecision({ isAdmin: true, role: null, tableMissing: false }, "settings.write");
  assert.deepEqual(none, { allowed: false, role: "auditor", status: 403, error: STAFF_ONLY_AR });
});

test("a failed staff read is a 503 for every action, never a 403 (outreach ruling R2)", () => {
  // Before outreach, `read` and `payments.read` still passed as auditor. Since
  // marketing (which holds neither) joined leastStaffCan, a failed read lends
  // nothing: an outage must never give a marketing account the auditor's read.
  for (const action of ALL_ACTIONS) {
    const d = staffDecision({ isAdmin: true, role: null, tableMissing: false, readFailed: true }, action);
    assert.deepEqual(d, { allowed: false, role: null, status: 503, error: STAFF_CHECK_UNAVAILABLE_AR }, action);
  }
  assert.deepEqual(
    staffDecision({ isAdmin: true, role: null, tableMissing: false, readFailed: true }, "read"),
    { allowed: false, role: null, status: 503, error: STAFF_CHECK_UNAVAILABLE_AR },
  );
  // a missing row (not a failed read) is still an auditor: read passes
  assert.deepEqual(staffDecision({ isAdmin: true, role: null, tableMissing: false }, "read"), { allowed: true, role: "auditor", access: { role: "auditor", extra: [], revoked: [] } });
  // a missing table still wins (today's rule); a non-admin is still refused
  assert.equal(
    staffDecision({ isAdmin: true, role: null, tableMissing: true, readFailed: true }, "users.delete").allowed,
    true,
  );
  assert.equal(
    staffDecision({ isAdmin: false, role: "super_admin", tableMissing: false, readFailed: true }, "read").allowed,
    false,
  );
});

test("a non-admin is refused every action, even with the table missing or a super_admin row", () => {
  for (const action of ALL_ACTIONS) {
    for (const tableMissing of [true, false]) {
      for (const role of ["super_admin", "operations", "auditor", "partner_ops", "marketing", null]) {
        const d = staffDecision({ isAdmin: false, role, tableMissing }, action);
        assert.equal(d.allowed, false, `${action} / tableMissing=${tableMissing} / role=${role}`);
      }
    }
  }
});

test("an admin with no platform_staff row is an auditor: read only (fail-closed)", () => {
  const read = staffDecision({ isAdmin: true, role: null, tableMissing: false }, "read");
  assert.deepEqual(read, { allowed: true, role: "auditor", access: { role: "auditor", extra: [], revoked: [] } });
  for (const action of WRITE_ACTIONS) {
    const d = staffDecision({ isAdmin: true, role: null, tableMissing: false }, action);
    assert.equal(d.allowed, false, action);
    assert.equal(d.role, "auditor");
  }
});

test("a role value outside the union reads as auditor, never as a wider role", () => {
  for (const role of ["Super_Admin", " super_admin", "owner", "admin", "", 1, {}, undefined]) {
    for (const action of WRITE_ACTIONS) {
      const d = staffDecision({ isAdmin: true, role, tableMissing: false }, action);
      assert.equal(d.allowed, false, `${String(role)} → ${action}`);
    }
    assert.equal(staffDecision({ isAdmin: true, role, tableMissing: false }, "read").allowed, true);
  }
});

test("before 20261019_30 runs (table missing) every admin keeps today's access", () => {
  for (const action of ALL_ACTIONS) {
    const d = staffDecision({ isAdmin: true, role: null, tableMissing: true }, action);
    assert.deepEqual(d, { allowed: true, role: "super_admin", access: { role: "super_admin", extra: [], revoked: [] } }, action);
  }
});

test("a row's role decides exactly by the matrix", () => {
  for (const role of ["super_admin", "operations", "auditor", "partner_ops", "marketing"] as StaffRole[]) {
    for (const action of ALL_ACTIONS) {
      const d = staffDecision({ isAdmin: true, role, tableMissing: false }, action);
      assert.equal(d.allowed, STAFF_MATRIX[role].has(action), `${role} → ${action}`);
      assert.equal(d.role, role);
    }
  }
});

test("42P01 and PGRST205 mean the staff table is missing; nothing else does", () => {
  assert.equal(isMissingStaffTable("42P01"), true);
  assert.equal(isMissingStaffTable("PGRST205"), true);
  for (const code of ["42703", "PGRST204", "42501", "PGRST116", "", undefined]) {
    assert.equal(isMissingStaffTable(code), false, String(code));
  }
});

test("users PATCH: each field needs its own action; nothing recognised needs nothing", () => {
  assert.deepEqual(usersPatchActions({ user_type: "lawyer" }), ["users.change_type"]);
  assert.deepEqual(usersPatchActions({ user_type: "admin" }), ["users.change_type"]);
  assert.deepEqual(usersPatchActions({ status: "suspended" }), ["users.suspend"]);
  assert.deepEqual(usersPatchActions({ verified: true }), ["verifications.decide"]);
  assert.deepEqual(usersPatchActions({ verified: false }), ["verifications.decide"]);
  assert.deepEqual(usersPatchActions({ metadata: { a: 1 } }), ["users.change_type"]);
  assert.deepEqual(
    usersPatchActions({ user_type: "firm", metadata: {}, status: "suspended", verified: true }),
    ["users.change_type", "users.suspend", "verifications.decide"],
  );
  // TODO 3.5: lifting a suspension ("active") is the same staff action as
  // suspending; any other status is not a write the route performs
  assert.deepEqual(usersPatchActions({ status: "active" }), ["users.suspend"]);
  assert.deepEqual(usersPatchActions({ status: "banned" }), []);
  assert.deepEqual(usersPatchActions({}), []);
  assert.deepEqual(usersPatchActions(null), []);
  assert.deepEqual(usersPatchActions("x"), []);
  assert.deepEqual(usersPatchActions([]), []);
});

// ─── 1b. The audit row ────────────────────────────────────────────────────────

test("the audit row maps before/after to before_state/after_state as an admin actor", () => {
  const row = buildAdminAuditRow(
    {
      actorId: "a1",
      action: "user_deleted",
      targetType: "profile",
      targetId: "u1",
      before: { user_type: "lawyer" },
      after: null,
      metadata: { reason: "x" },
    },
    null,
  );
  assert.deepEqual(row, {
    actor_id: "a1",
    actor_type: "admin",
    action: "user_deleted",
    target_type: "profile",
    target_id: "u1",
    before_state: { user_type: "lawyer" },
    after_state: null,
    metadata: { reason: "x" },
  });
});

test("metadata is never null (the column is NOT NULL); a missing before/after is null", () => {
  const row = buildAdminAuditRow(
    { actorId: "a1", action: "setting_updated", targetType: "platform_setting", targetId: null },
    null,
  );
  assert.deepEqual(row.metadata, {});
  assert.equal(row.before_state, null);
  assert.equal(row.after_state, null);
  assert.equal(row.target_id, null);
});

test("actor_email is sent only when there is one (a central route sends a new column only when non-null)", () => {
  const base = { actorId: "a1", action: "x", targetType: "t", targetId: "1" };
  assert.equal("actor_email" in buildAdminAuditRow(base, null), false);
  assert.equal("actor_email" in buildAdminAuditRow(base, ""), false);
  assert.equal("actor_email" in buildAdminAuditRow(base, "   "), false);
  assert.equal(buildAdminAuditRow(base, "admin@example.com").actor_email, "admin@example.com");
});

test("42703 and PGRST204 mean actor_email is missing (retry without it); nothing else does", () => {
  assert.equal(isMissingAuditColumn("42703"), true);
  assert.equal(isMissingAuditColumn("PGRST204"), true);
  for (const code of ["42P01", "PGRST205", "42501", "", undefined]) {
    assert.equal(isMissingAuditColumn(code), false, String(code));
  }
});

// ─── 2. Source pins ───────────────────────────────────────────────────────────

/** The source with comment lines dropped (JSDoc, block and line comments). */
function codeOnly(source: string): string {
  return source
    .split(/\r?\n/)
    .filter((line) => {
      const t = line.trimStart();
      return !t.startsWith("*") && !t.startsWith("/*") && !t.startsWith("//");
    })
    .join("\n");
}

function routeCode(file: string): string {
  return codeOnly(readFileSync(join(ADMIN_API, ...file.split("/")), "utf8"));
}

/** One exported handler: from `export async function METHOD(` to the next export or EOF. */
function handler(file: string, method: string): string {
  const code = routeCode(file);
  const start = code.indexOf(`export async function ${method}(`);
  assert.ok(start > -1, `${file} has no ${method} handler`);
  const next = code.indexOf("\nexport ", start + 1);
  return code.slice(start, next === -1 ? code.length : next);
}

const WRITE_MARKERS = [
  ".insert(",
  ".update(",
  ".delete(",
  ".upsert(",
  ".rpc(",
  "auth.admin.deleteUser(",
  "auth.admin.createUser(",
  "auth.admin.updateUserById(",
  "grantEntitlement(",
  "grantLibraryAccess(",
  "fanOutBroadcast(",
  "dispatchOrderNotice(",
  "adjustPointsWith(",
  "refundOrderWith(", "recordProviderRefundReasonWith(",
  // r33 (owner v10 R30 Q19): the provider's share of a receipt (receiptShare.ts)
  "classifyReceiptWith(",
  "freezeAccountWith(",
  "cancelAccountFreezeWith(",
  "purgeAccountWith(",
  "purgeNowWith(",
  // release 29 E5: the ban with its purge claim, and the lift (accountBanServer.ts)
  "banAndClaimWith(",
  "liftAccountBanWith(",
  // P3 Task 10 (R24): the founder retry re-runs fulfilment through the resume path
  "fulfillOrder(",
  // l13 journal: building an issue, and e-mailing one batch of an approved issue
  "buildIssue(",
  "sendIssueBatch(",
  // l15: the admin's test WhatsApp code (an outside send, audited)
  "sendAdminTestCode(",
  // l19: the admin's test e-mail (an outside send, audited)
  "sendEmailDetailed(",
  // l20 (L20-08): a payment link — the row and the Moyasar invoice (paymentLinksCore.ts)
  "createPaymentLinkWith(",
  "syncPaymentLinkWith(",
  "cancelPaymentLinkWith(",
  // outreach (2026-12-07): a Storage upload (the campaign header image, outreach/media)
  ".upload(",
];

function firstWriteAt(body: string): number {
  const hits = WRITE_MARKERS.map((m) => body.indexOf(m)).filter((i) => i > -1);
  return hits.length ? Math.min(...hits) : -1;
}

function countOf(body: string, needle: string): number {
  return body.split(needle).length - 1;
}

/**
 * The route → action table (the brief's research table plus controller ruling
 * P13). `logs` is the least number of logAdminAction calls the handler holds —
 * one per arm that answers success after a write.
 */
const GATES: Array<{ file: string; method: string; action: StaffAction | "per-field"; logs: number }> = [
  { file: "payments/orders/[id]/refund/route.ts", method: "POST", action: "payments.refund", logs: 0 },
  // release 32 (owner v10): why a refund made at the provider was made; its library writes the audit row
  { file: "payments/provider-refunds/[id]/route.ts", method: "POST", action: "payments.refund", logs: 0 },
  // l7: issues a missing credit note (idempotent; the audit row only for a new one)
  { file: "payments/orders/[id]/credit-note/route.ts", method: "POST", action: "payments.refund", logs: 1 },
  { file: "users/[id]/route.ts", method: "DELETE", action: "users.delete", logs: 1 },
  { file: "users/[id]/route.ts", method: "PATCH", action: "per-field", logs: 1 },
  // release 29 E5 (owner v9, decision 5): lifting a permanent ban. The database
  // function writes the audit row itself (account_ban_lift, 20270117_50).
  { file: "account-bans/[id]/lift/route.ts", method: "POST", action: "users.delete", logs: 0 },
  // release 32: preparing an account, and the lift that follows «فك الإيقاف وتوثيق الجوال معًا»
  { file: "team-controls/route.ts", method: "POST", action: "staff.manage", logs: 2 },
  { file: "teams/route.ts", method: "POST", action: "staff.manage", logs: 1 },
  { file: "subscriptions/route.ts", method: "POST", action: "subscriptions.write", logs: 1 },
  { file: "subscriptions/[id]/route.ts", method: "PATCH", action: "subscriptions.write", logs: 1 },
  { file: "subscriptions/[id]/route.ts", method: "DELETE", action: "subscriptions.write", logs: 1 },
  { file: "entitlements/grant/route.ts", method: "POST", action: "entitlements.grant", logs: 1 },
  // reject arm, plan approve arm, library approve arm (approveLibraryRequest sits below PATCH)
  { file: "entitlements/requests/[id]/route.ts", method: "PATCH", action: "entitlements.decide", logs: 3 },
  { file: "credits/route.ts", method: "POST", action: "credits.adjust", logs: 1 },
  { file: "settings/route.ts", method: "PATCH", action: "settings.write", logs: 1 },
  // Batch l15: «أرسل رمزًا تجريبيًا إلى جوالي» — super admin, audited.
  { file: "phone-otp/test-send/route.ts", method: "POST", action: "settings.write", logs: 1 },
  // Batch l19 (LIVE-18): «أرسل بريدًا تجريبيًا إلى بريدي» — super admin, audited.
  { file: "email/test-send/route.ts", method: "POST", action: "settings.write", logs: 1 },
  { file: "library/route.ts", method: "DELETE", action: "library.delete", logs: 1 },
  { file: "library/route.ts", method: "PATCH", action: "settings.write", logs: 1 },
  { file: "articles/[id]/route.ts", method: "DELETE", action: "content.delete", logs: 1 },
  { file: "coupons/route.ts", method: "POST", action: "settings.write", logs: 1 },
  { file: "coupons/[id]/route.ts", method: "PATCH", action: "settings.write", logs: 1 },
  { file: "coupons/[id]/route.ts", method: "DELETE", action: "coupons.delete", logs: 1 },
  { file: "corporates/route.ts", method: "PATCH", action: "entitlements.grant", logs: 1 },
  // resend_whatsapp arm, assign arm, publish_open/unpublish_open arm (owner ٢٣), claim/deliver/cancel arm
  { file: "service-orders/[id]/route.ts", method: "PATCH", action: "orders.manage", logs: 4 },
  { file: "verifications/[id]/route.ts", method: "PATCH", action: "verifications.decide", logs: 1 },
  { file: "community/moderation/[id]/route.ts", method: "PATCH", action: "community.moderate", logs: 1 },
  { file: "community/settings/route.ts", method: "PATCH", action: "settings.write", logs: 1 },
  // l12 Q130a: the open market — approve/reject a lawyer's ask; assign a lawyer / hide; the settings
  { file: "marketplace/acceptances/[id]/route.ts", method: "PATCH", action: "orders.manage", logs: 1 },
  { file: "marketplace/requests/[id]/route.ts", method: "PATCH", action: "orders.manage", logs: 2 },
  { file: "marketplace/settings/route.ts", method: "PATCH", action: "settings.write", logs: 1 },
  // l16 س٢٣: the Nezamy priority window (minutes + working hours).
  { file: "marketplace/priority/route.ts", method: "PATCH", action: "settings.write", logs: 1 },
  { file: "community/reports/[id]/route.ts", method: "PATCH", action: "community.moderate", logs: 1 },
  // l21 (owner file 04 §2): publish / refuse a verified platform review — reviews.moderate (super_admin and
  // partner_ops only; l21 fixer, review money L4)
  { file: "platform-reviews/[id]/route.ts", method: "PATCH", action: "reviews.moderate", logs: 1 },
  // l21 counter (owner file 04 §1 ب): the counter settings, super admin only
  { file: "library-counter/route.ts", method: "PATCH", action: "settings.write", logs: 1 },
  { file: "broadcasts/route.ts", method: "POST", action: "broadcasts.send", logs: 1 },
  { file: "broadcasts/[id]/route.ts", method: "PATCH", action: "broadcasts.send", logs: 1 },
  // Controller ruling on concern 3: the auditor is read-only, so every other
  // admin write is gated with the closest existing action.
  { file: "articles/route.ts", method: "POST", action: "content.delete", logs: 1 },
  { file: "articles/[id]/route.ts", method: "PATCH", action: "content.delete", logs: 1 },
  { file: "feature-requests/[id]/route.ts", method: "PATCH", action: "tickets.manage", logs: 1 },
  { file: "library-invitations/route.ts", method: "POST", action: "entitlements.grant", logs: 1 },
  // owner note ١٨ C04: revoke / end change of a library grant (one rpc, one audit row)
  { file: "library-grants/[id]/route.ts", method: "PATCH", action: "entitlements.grant", logs: 1 },
  { file: "library-issue-reports/[id]/route.ts", method: "PATCH", action: "tickets.manage", logs: 1 },
  // library fortress (30-Oct package): an admin opens or lifts a library security lock (one audit row each)
  { file: "library-security-locks/route.ts", method: "POST", action: "settings.write", logs: 1 },
  // q372: super admin and operations lift (library.lock_lift); opening a lock stays settings.write
  { file: "library-security-locks/[id]/lift/route.ts", method: "POST", action: "library.lock_lift", logs: 1 },
  { file: "library-monitor/settings/route.ts", method: "PUT", action: "settings.write", logs: 1 },
  // Batch l11 (O18 / O19): the scrape-protection settings, switch-on audited under its own action.
  { file: "library-monitor/protection/route.ts", method: "PUT", action: "settings.write", logs: 1 },
  // Batch l12 rules (Q100a): the non-subscriber list cap (OFF), switch-on audited under its own action.
  { file: "library-monitor/list-cap/route.ts", method: "PUT", action: "settings.write", logs: 1 },
  // l8 owner item 9: the library per account type and per-account exceptions (one audit row each)
  { file: "library-access/route.ts", method: "PUT", action: "settings.write", logs: 1 },
  { file: "library-access/route.ts", method: "POST", action: "settings.write", logs: 1 },
  { file: "library-access/route.ts", method: "DELETE", action: "settings.write", logs: 1 },
  { file: "library-monitor/flags/[id]/clear/route.ts", method: "POST", action: "settings.write", logs: 1 },
  { file: "library-monitor/user-limits/route.ts", method: "POST", action: "settings.write", logs: 1 },
  { file: "library-monitor/user-limits/[userId]/route.ts", method: "DELETE", action: "settings.write", logs: 1 },
  // owner ٤٢٧ (20261108_20): the device-limit switch and number; a user's «إعادة تعيين الأجهزة»
  { file: "library-monitor/devices/route.ts", method: "PUT", action: "settings.write", logs: 1 },
  { file: "users/[id]/library-devices/route.ts", method: "POST", action: "library.lock_lift", logs: 1 },
  // S3 (20261125_50): the demo flag
  { file: "users/[id]/demo/route.ts", method: "PATCH", action: "users.change_type", logs: 1 },
  // l16 (owner س٢١٥): rejecting an appeal against a suspension.
  { file: "users/[id]/suspension-appeal/route.ts", method: "PATCH", action: "users.suspend", logs: 1 },
  // l16 C14: the account-type converter. The audit row is written by the SQL function itself, in the
  // same transaction as the conversion (20261206_80), so the route holds no logAdminAction.
  { file: "users/[id]/account-type/route.ts", method: "POST", action: "users.change_type", logs: 0 },
  // The RPC records the audit event in the same transaction as confirmation.
  { file: "users/[id]/verify-phone/route.ts", method: "POST", action: "staff.manage", logs: 0 },
  // release 30 (owner v9 OWN15-02): the account's role in the team, from its own page
  { file: "users/[id]/staff-role/route.ts", method: "PATCH", action: "staff.manage", logs: 1 },
  // r30 M3: a lost authenticator; staff_authenticator_reset (20270119_51) writes the audit row in its own transaction
  { file: "users/[id]/authenticator/route.ts", method: "POST", action: "staff.manage", logs: 0 },
  // r30 OWN16-23: an entity's verified legal department; entity_full_answers_set (20270119_55) writes the audit row itself
  { file: "users/[id]/full-answers/route.ts", method: "POST", action: "verifications.decide", logs: 0 },
  { file: "receipts/route.ts", method: "POST", action: "orders.manage", logs: 1 },
  // r33 (owner v10 R30 Q19): the provider's share of a receipt issued before, or its correction
  { file: "receipts/route.ts", method: "PATCH", action: "orders.manage", logs: 1 },
  { file: "tickets/route.ts", method: "POST", action: "tickets.manage", logs: 1 },
  { file: "tickets/[id]/route.ts", method: "PATCH", action: "tickets.manage", logs: 1 },
  // l9 row 53: delete a (fake) ticket, the whole row kept in the audit log
  { file: "tickets/[id]/route.ts", method: "DELETE", action: "tickets.manage", logs: 1 },
  // l9 row 53: the support reply
  { file: "tickets/[id]/reply/route.ts", method: "POST", action: "tickets.manage", logs: 1 },
  // r33 (owner v10, A 2.16 + 2.27): the team's reply to a founder's note
  { file: "founder-notes/[id]/reply/route.ts", method: "POST", action: "tickets.manage", logs: 1 },
  { file: "teams/route.ts", method: "PATCH", action: "staff.manage", logs: 1 },
  // v9 OWN16-02: one member's switches; staff_permissions_change writes the audit row in its own transaction
  { file: "teams/permissions/route.ts", method: "PUT", action: "staff.manage", logs: 0 },
  // P3 Task 10: «حملة المؤسس» — pause / resume and capacity (R2), and the R24 retry
  { file: "founder/sale/route.ts", method: "PATCH", action: "settings.write", logs: 1 },
  { file: "founder/orders/[id]/activate/route.ts", method: "POST", action: "settings.write", logs: 1 },
  // l7 decision 3: «تحرير المقاعد التجريبية» (founder_revoke per test seat, one audit row)
  { file: "founder/test-seats/route.ts", method: "POST", action: "settings.write", logs: 1 },
  // r30 (owner v9, 16 Dec 2026): the client / company founder campaigns' pause, seats and dates
  { file: "founder/plans/route.ts", method: "PATCH", action: "settings.write", logs: 1 },
  // settings.write AND role super_admin (founderPlansAdmin.test.ts); the database functions write the audit row themselves (20270119_10)
  { file: "founder/plans/manual/route.ts", method: "POST", action: "settings.write", logs: 0 },
  { file: "founder/plans/manual/route.ts", method: "DELETE", action: "settings.write", logs: 0 },
  // r33 (owner v10 R30 Q2): subscriptions.write AND role super_admin; founder_bank_renewal writes the audit row itself
  { file: "founder/plans/renewal/route.ts", method: "POST", action: "subscriptions.write", logs: 0 },
  // S6-T7 (R18): an admin edits one client-catalogue price row (one audited update)
  { file: "pricing-catalog/[serviceId]/route.ts", method: "PATCH", action: "settings.write", logs: 1 },
  // Legal GraphRAG admin controls: switch_model, trigger_sync, set_feqh_vectors (3 audited arms)
  { file: "graph-rag/route.ts", method: "POST", action: "settings.write", logs: 3 },
  // l8 (owner item 5): offers — create, and edit / «إيقاف فوري» (one audit row each)
  { file: "offers/route.ts", method: "POST", action: "settings.write", logs: 1 },
  { file: "offers/[id]/route.ts", method: "PATCH", action: "settings.write", logs: 1 },
  // owner v9 OWN16-04: a grant to chosen accounts — settings.write, then the grant's own action (targetedOffers.test.ts);
  // offer_targeted_create writes one audit row per account in its own transaction (20270119_30)
  { file: "offers/targeted/route.ts", method: "POST", action: "settings.write", logs: 0 },
  // l9 testinfra (owner file 19 §1ج): move a test account to a batch; «مسح دفعة الاختبار» (super admin + fresh TOTP)
  { file: "test-batches/route.ts", method: "POST", action: "settings.write", logs: 1 },
  { file: "test-batches/purge/route.ts", method: "POST", action: "users.delete", logs: 1 },
  // l13 (owner Q190–Q195): «المجلة التشريعية» — entries are content.delete (as the blog), issues broadcasts.send
  { file: "journal/entries/route.ts", method: "POST", action: "content.delete", logs: 1 },
  { file: "journal/entries/[id]/route.ts", method: "PATCH", action: "content.delete", logs: 1 },
  { file: "journal/entries/[id]/route.ts", method: "DELETE", action: "content.delete", logs: 1 },
  // l22: the owner's «اعتماد / حذف كل المسودات» — the single approve's action; approve arm + delete arm
  { file: "journal/entries/bulk/route.ts", method: "POST", action: "content.delete", logs: 2 },
  { file: "journal/issues/route.ts", method: "POST", action: "broadcasts.send", logs: 1 },
  // send arm + approve / unapprove arm
  { file: "journal/issues/[id]/route.ts", method: "PATCH", action: "broadcasts.send", logs: 2 },
  // l16 (owner س٢٠٣): the administration lifts a legal hold on a request file
  { file: "documents/[id]/hold/route.ts", method: "PATCH", action: "orders.manage", logs: 1 },
  // l16 (owner س٢١٦): break-glass steps run as the admin's own session; the
  // database functions write the audit rows themselves (20261206_12)
  { file: "restricted-cases/access/route.ts", method: "POST", action: "staff.manage", logs: 0 },
  // l20 (L20-08): payment links — super admin only (payments.refund + superAdminOnlyRefusal)
  // l21 (owner file 01 §2): payment_links.write + role super_admin or partner_ops
  { file: "payment-links/route.ts", method: "POST", action: "payment_links.write", logs: 1 },
  { file: "payment-links/[id]/sync/route.ts", method: "POST", action: "payment_links.write", logs: 1 },
  { file: "payment-links/[id]/cancel/route.ts", method: "POST", action: "payment_links.write", logs: 1 },
  // l23 sayegh (owner س١٢): «نصوص المراحل» — settings.write AND role super_admin (aiPromptsAdmin.test.ts)
  { file: "ai-prompts/route.ts", method: "POST", action: "settings.write", logs: 1 },
  { file: "ai-prompts/[id]/route.ts", method: "PATCH", action: "settings.write", logs: 1 },
  // outreach (2026-12-07): lawyer WhatsApp campaigns — outreach.manage (super_admin, marketing)
  // builder B (campaigns, media, replies):
  { file: "outreach/campaigns/route.ts", method: "POST", action: "outreach.manage", logs: 1 },
  // one message per call; each row carries sent_by, so no audit row per send
  { file: "outreach/campaigns/[id]/send-next/route.ts", method: "POST", action: "outreach.manage", logs: 0 },
  { file: "outreach/campaigns/[id]/pause/route.ts", method: "POST", action: "outreach.manage", logs: 1 },
  { file: "outreach/campaigns/[id]/resume/route.ts", method: "POST", action: "outreach.manage", logs: 1 },
  { file: "outreach/campaigns/[id]/cancel/route.ts", method: "POST", action: "outreach.manage", logs: 1 },
  // mirrors Zernio's statuses only
  { file: "outreach/campaigns/[id]/refresh-status/route.ts", method: "POST", action: "outreach.manage", logs: 0 },
  { file: "outreach/media/route.ts", method: "POST", action: "outreach.manage", logs: 1 },
  { file: "outreach/replies/[id]/route.ts", method: "PATCH", action: "outreach.manage", logs: 1 },
  // builder A (import, contacts, settings):
  { file: "outreach/import/start/route.ts", method: "POST", action: "outreach.manage", logs: 1 },
  // each chunk merges by phone into the import row's counts; start and finish carry the audit rows
  { file: "outreach/import/[id]/chunk/route.ts", method: "POST", action: "outreach.manage", logs: 0 },
  { file: "outreach/import/[id]/finish/route.ts", method: "POST", action: "outreach.manage", logs: 1 },
  { file: "outreach/contacts/route.ts", method: "POST", action: "outreach.manage", logs: 1 },
  // a read (outreach_search) sent as a POST because the filters are a body
  { file: "outreach/contacts/pick/route.ts", method: "POST", action: "outreach.manage", logs: 0 },
  // the contact list's search (review M2): a POST so the search text never rides in a URL
  { file: "outreach/contacts/search/route.ts", method: "POST", action: "outreach.manage", logs: 0 },
  { file: "outreach/contacts/[id]/route.ts", method: "PATCH", action: "outreach.manage", logs: 1 },
  { file: "outreach/settings/route.ts", method: "PUT", action: "outreach.manage", logs: 1 },
];

for (const { file, method, action, logs } of GATES) {
  test(`${file} ${method}: ${action} before any write, then one audit row`, () => {
    const body = handler(file, method);
    const writeAt = firstWriteAt(body);
    assert.ok(writeAt > -1, "no write found — the pin table is stale");

    // l21: a library administration handler adds the library area to its gate.
    const gateNeedle = action === "per-field"
      ? "await requireStaff("
      : isLibraryAdminFile(file)
        ? `await requireStaff("${action}", { area: "library" })`
        : `await requireStaff("${action}")`;
    const gateAt = body.indexOf(gateNeedle);
    assert.ok(gateAt > -1, `${gateNeedle} is missing`);
    assert.ok(gateAt < writeAt, "the staff gate must run before the first write");

    const logAt = body.indexOf("logAdminAction(");
    if (logs > 0) assert.ok(logAt > writeAt, "logAdminAction must come after the write it records");
    assert.ok(
      countOf(body, "logAdminAction(") >= logs,
      `expected at least ${logs} logAdminAction call(s), one per successful arm`,
    );

    assert.equal(body.includes("requireAdmin("), false, "a gated write handler must not keep requireAdmin()");
    assert.equal(body.includes("assertRole("), false, "a gated write handler must not keep assertRole()");
    assert.equal(body.includes("auth.getUser("), false, "the inline admin check must be gone — requireStaff does it");
    assert.equal(body.includes('from("admin_audit_events")'), false, "audit rows go through logAdminAction only");
  });
}

test("founder/overview GET: any staff role may read, gated before the first query, no inline admin check", () => {
  const body = handler("founder/overview/route.ts", "GET");
  const gateAt = body.indexOf('await requireStaff("read")');
  assert.ok(gateAt > -1, 'await requireStaff("read") is missing');
  const firstQuery = Math.min(...[".from(", ".rpc("].map((m) => body.indexOf(m)).filter((i) => i > -1));
  assert.ok(Number.isFinite(firstQuery) && gateAt < firstQuery, "the staff gate must run before the first query");
  assert.equal(body.includes("requireAdmin("), false);
  assert.equal(body.includes("auth.getUser("), false);
  for (const write of [".insert(", ".update(", ".delete(", ".upsert("]) {
    assert.equal(body.includes(write), false, `the overview only reads (found ${write})`);
  }
});

test("pricing-catalog GET (S6-T7): any staff role may read, gated before the first query, never writes", () => {
  const body = handler("pricing-catalog/route.ts", "GET");
  const gateAt = body.indexOf('await requireStaff("read")');
  assert.ok(gateAt > -1, 'await requireStaff("read") is missing');
  const firstQuery = body.indexOf(".from(");
  assert.ok(firstQuery > -1 && gateAt < firstQuery, "the staff gate must run before the first query");
  assert.equal(body.includes("requireAdmin("), false);
  assert.equal(body.includes("auth.getUser("), false);
  for (const write of [".insert(", ".update(", ".delete(", ".upsert(", ".rpc("]) {
    assert.equal(body.includes(write), false, `the price list only reads (found ${write})`);
  }
  assert.ok(body.includes('"تعذّر تحميل قائمة الأسعار."'), "a failed read is the 500 copy, never an empty list");
  assert.equal(/data:\s*\[\]/.test(body), false, "a failed read must not answer { data: [] }");
  const code = routeCode("pricing-catalog/route.ts");
  assert.equal(/export (?:async function|const) (POST|PUT|PATCH|DELETE)\b/.test(code), false, "no create/delete: rows come from migrations");
});

test("pricing-catalog PATCH (S6-T7): reads the row, decides via catalogRowUpdate, conditional on updated_at", () => {
  const body = handler("pricing-catalog/[serviceId]/route.ts", "PATCH");
  const gateAt = body.indexOf('await requireStaff("settings.write")');
  const readAt = body.indexOf('.from("admin_pricing_catalog")');
  const decideAt = body.indexOf("catalogRowUpdate(row, body)");
  const writeAt = body.indexOf(".update(");
  assert.ok(gateAt > -1 && gateAt < readAt, "the gate runs before the first query");
  assert.ok(readAt < decideAt && decideAt < writeAt, "read the current row, decide, then write");
  assert.ok(body.includes('.eq("updated_at", row.updated_at)'), "the write is conditional on the row that was read");
  assert.ok(body.includes("status: 409"), "a concurrent edit is a 409");
  assert.ok(body.includes('action: "pricing_catalog_updated"'));
  assert.ok(body.includes('targetType: "pricing_catalog"'));
  assert.equal(body.includes("metadata: {}"), false, "the row's metadata is never blindly replaced");
});

/** Every POST/PUT/PATCH/DELETE handler under /api/v1/admin, as "file METHOD" → its code. */
function adminWriteHandlers(): Map<string, string> {
  const found = new Map<string, string>();
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name === "route.ts") {
        const rel = relative(ADMIN_API, p).split(sep).join("/");
        const code = codeOnly(readFileSync(p, "utf8"));
        for (const m of code.matchAll(/export (?:async function|const) (POST|PUT|PATCH|DELETE)\b/g)) {
          found.set(`${rel} ${m[1]}`, handler(rel, m[1]));
        }
      }
    }
  };
  walk(ADMIN_API);
  return found;
}

test("every admin write handler calls requireStaff — nothing slips through again", () => {
  const handlers = adminWriteHandlers();
  assert.ok(handlers.size >= GATES.length, "the walk found fewer write handlers than the pin table");
  const missing = [...handlers].filter(([, code]) => !code.includes("await requireStaff(")).map(([k]) => k);
  assert.deepEqual(missing, [], "admin write handlers without requireStaff()");
});

test("every admin write handler has a pinned action (and every pin still exists)", () => {
  const handlers = adminWriteHandlers();
  const gated = new Set(GATES.map((g) => `${g.file} ${g.method}`));
  const unpinned = [...handlers.keys()].filter((k) => !gated.has(k));
  assert.deepEqual(unpinned, [], "add each new admin write handler to GATES with its action");
  for (const key of gated) assert.ok(handlers.has(key), `${key} is pinned but no longer exists`);
});

test("users PATCH: the gate covers each field's action, and 'admin' is refused on the server", () => {
  const body = handler("users/[id]/route.ts", "PATCH");
  const writeAt = firstWriteAt(body);
  const actionsAt = body.indexOf("usersPatchActions(");
  assert.ok(actionsAt > -1 && actionsAt < writeAt, "the actions come from usersPatchActions(body)");
  const loopAt = body.indexOf("await requireStaff(action)");
  assert.ok(loopAt > actionsAt && loopAt < writeAt, "every derived action is checked before the write");

  const refusalAt = body.indexOf('"لا يمكن منح صلاحية المشرف من هنا"');
  assert.ok(refusalAt > -1, "the server-side refusal of user_type 'admin' is missing");
  assert.ok(refusalAt < writeAt, "the refusal must come before the write");
  const refusal = body.slice(body.lastIndexOf("if (", refusalAt), body.indexOf(");", refusalAt));
  assert.ok(refusal.includes('=== "admin"'), "the refusal is keyed on user_type === \"admin\"");
  assert.ok(body.slice(refusalAt, refusalAt + 200).includes("status: 403"), "the refusal is a 403");
  assert.ok(body.includes("isAssignableUserType("), "any other user_type must be one the database allows");
  assert.ok(
    body.includes('return NextResponse.json({ error: "لا توجد حقول للتحديث" }, { status: 400 })'),
    "a body with nothing the route writes is a 400, not a silent success",
  );
});

test("users DELETE: an admin cannot delete their own account from the console", () => {
  const body = handler("users/[id]/route.ts", "DELETE");
  const gateAt = body.indexOf('await requireStaff("users.delete")');
  const refusalAt = body.indexOf('"لا يمكنك حذف حسابك من لوحة الإدارة"');
  const deleteAt = body.indexOf("auth.admin.deleteUser(");
  assert.ok(refusalAt > -1, "the self-delete refusal is missing");
  assert.ok(gateAt < refusalAt && refusalAt < deleteAt, "gate, then the self-delete refusal, then the delete");
  const guard = body.slice(body.lastIndexOf("if (", refusalAt), refusalAt);
  assert.ok(
    guard.includes("userId.toLowerCase() === gate.userId.toLowerCase()"),
    "the refusal compares the target with the caller case-insensitively (an upper-cased UUID is the same account)",
  );
  assert.ok(body.slice(refusalAt, refusalAt + 80).includes("status: 400"), "the refusal is a 400");
});

test("users PATCH: a suspension's audit row records what its writes really did (owner ٢٥: a freeze, never a cancel)", () => {
  const body = handler("users/[id]/route.ts", "PATCH");
  assert.equal(body.includes('.from("subscriptions")'), false, "a suspension no longer cancels subscriptions");
  assert.equal(body.includes('tier: "free"'), false, "a suspension no longer resets the auth tier");
  const freezeAt = body.indexOf("await freezeEntitlementsWith(adminClient,");
  assert.ok(freezeAt > -1, "the suspension freezes what is live");

  // the ban's failure → 500 «تعذّر إكمال الإيقاف», recorded as a failed suspension, never as done
  const helperAt = body.indexOf("const suspensionFailed = async");
  assert.ok(helperAt > -1 && helperAt < freezeAt, "one failure path, defined before the writes");
  const helper = body.slice(helperAt, freezeAt);
  assert.ok(helper.includes('"user_suspension_failed"'), "a failed suspension is recorded as failed");
  const msgAt = helper.indexOf('"تعذّر إكمال الإيقاف"');
  assert.ok(msgAt > -1 && helper.slice(msgAt, msgAt + 80).includes("status: 500"), "the failure answers 500 «تعذّر إكمال الإيقاف»");
  assert.ok(helper.indexOf("logAdminAction(") < msgAt, "the failed row is written, then the 500");
  assert.equal(countOf(body, "return suspensionFailed("), 1, "the ban returns through the failure path");

  // success records what the freeze and the lift really did
  assert.ok(body.includes("after.freeze = freeze.state"), "the success row carries the freeze outcome");
  assert.ok(body.includes("after.freeze = thaw.state"), "the lift row carries the thaw outcome");
  assert.ok(body.includes("after.extended_days = thaw.extendedDays"), "the lift row carries the days given back");
});

test("deleting a row that does not exist is a 404 and writes no audit row", () => {
  const routes: Array<[string, string]> = [
    ["articles/[id]/route.ts", "DELETE"],
    ["coupons/[id]/route.ts", "DELETE"],
    ["library/route.ts", "DELETE"],
  ];
  for (const [file, method] of routes) {
    const body = handler(file, method);
    const deleteAt = body.indexOf(".delete()");
    assert.ok(deleteAt > -1, `${file}: no delete`);
    const call = body.slice(deleteAt, body.indexOf(";", deleteAt));
    assert.ok(/\.select\(/.test(call), `${file}: the delete must return what it removed`);
    const notFoundAt = body.indexOf('"غير موجود"', deleteAt);
    const logAt = body.indexOf("logAdminAction(", deleteAt);
    assert.ok(notFoundAt > deleteAt && notFoundAt < logAt, `${file}: the 404 comes after the delete and before the audit row`);
    assert.ok(body.slice(notFoundAt, notFoundAt + 60).includes("status: 404"), `${file}: zero rows deleted is a 404`);
    const guard = body.slice(body.lastIndexOf("if (", notFoundAt), notFoundAt);
    assert.ok(/\.length === 0/.test(guard), `${file}: the 404 is keyed on zero deleted rows`);
  }
});

test("the community and verification routes keep their audit labels and metadata", () => {
  const moderation = handler("community/moderation/[id]/route.ts", "PATCH");
  // owner ٤٢: one label per decision and kind (moderationDecision, src/lib/community/review.ts)
  assert.ok(moderation.includes("action: decision.audit,"));
  assert.ok(moderation.includes("metadata: { reason: body.reason ?? null, action: rawAction }"));
  assert.ok(moderation.includes('targetType: kind === "post" ? "community_post" : "community_answer"'));

  const reports = handler("community/reports/[id]/route.ts", "PATCH");
  assert.ok(reports.includes('STATUS_TO_AUDIT_ACTION[newStatus] ?? "community_report_triaged"'));
  assert.ok(reports.includes("metadata: { status: newStatus }"));
  assert.ok(reports.includes('targetType: "community_report"'));

  const verifications = handler("verifications/[id]/route.ts", "PATCH");
  assert.ok(verifications.includes('action === "approve" ? "verification_approved" : "verification_rejected"'));
  assert.ok(verifications.includes("metadata: { reason: reason ?? null }"));
  assert.ok(verifications.includes("targetType: updatedType"));
});

test("nothing outside adminAudit.ts inserts into admin_audit_events (one row per action)", () => {
  // onboarding/account-type records a USER's own claim (actor_type "user");
  // logAdminAction writes actor_type "admin" only, so that writer stays.
  // l7: refundCore writes the founder-refund override row ITSELF, built by
  // buildAdminAuditRow, BEFORE any money moves, and refuses the refund when the
  // write fails — logAdminAction never throws, so it cannot be the gate there.
  // payments/minTopup.ts (batch l7, decision 5) records a BUYER's refused top-up
  // below his type's minimum (actor_type "user") — not an admin action either.
  // payments/couponRedeemCore.ts (l16 review) records a USER's own code
  // redemption (actor_type "user", coupon_redeemed), the minTopup pattern.
  // l18: that writer moved to payments/freeActivationCore.ts (auditRedemption),
  // shared by the code box and the 0 SAR checkout activation (ق٢٦-١١).
  // passwordReset/whatsappResetServer.ts (batch l17) records a USER's own
  // password reset by a WhatsApp code (actor_type "user", password_reset_whatsapp).
  // l20 (L20-09): payments/couponRedeemCore.ts again records a USER's own library-days /
  // bundle code redemption (actor_type "user", coupon_redeemed — auditAccountRedemption).
  // payments/providerRefunds.ts (release 32, owner v10): the reason of a refund made at the
  // provider IS the audit row, so a failed write must be told to the super admin.
  const ALLOWED = new Set(["lib/auth/adminAudit.ts", "app/api/v1/onboarding/account-type/route.ts", "lib/payments/refundCore.ts", "lib/payments/providerRefunds.ts", "lib/payments/minTopup.ts", "lib/payments/freeActivationCore.ts", "lib/passwordReset/whatsappResetServer.ts", "lib/payments/couponRedeemCore.ts"]);
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) {
        walk(p);
        continue;
      }
      if (!/\.(ts|tsx)$/.test(name) || /\.test\.ts$/.test(name)) continue;
      const rel = relative(SRC, p).split(sep).join("/");
      const code = codeOnly(readFileSync(p, "utf8"));
      for (const m of code.matchAll(/from\("admin_audit_events"\)/g)) {
        const tail = code.slice(m.index, m.index + 120);
        if (/^from\("admin_audit_events"\)\s*\.(insert|upsert|update|delete)\(/.test(tail) && !ALLOWED.has(rel)) {
          offenders.push(rel);
        }
      }
    }
  };
  walk(SRC);
  assert.deepEqual(offenders, []);
  const onboarding = codeOnly(readFileSync(join(SRC, "app/api/v1/onboarding/account-type/route.ts"), "utf8"));
  assert.ok(onboarding.includes('actor_type: "user"'), "the allow-listed onboarding writer must be a user actor");
  const minTopup = codeOnly(readFileSync(join(SRC, "lib/payments/minTopup.ts"), "utf8"));
  assert.ok(minTopup.includes('actor_type: "user"'), "the allow-listed min top-up writer must be a user actor");
  const redeem = codeOnly(readFileSync(join(SRC, "lib/payments/freeActivationCore.ts"), "utf8"));
  assert.ok(redeem.includes('actor_type: "user"'), "the allow-listed coupon redemption writer must be a user actor");
  const pwReset = codeOnly(readFileSync(join(SRC, "lib/passwordReset/whatsappResetServer.ts"), "utf8"));
  assert.ok(pwReset.includes('actor_type: "user"'), "the allow-listed password-reset writer must be a user actor");
});

test("requireStaff: requireAdmin first, the role from platform_staff with the service client, fail-closed", () => {
  const src = codeOnly(readFileSync(join(SRC, "lib/access-control.ts"), "utf8"));
  const start = src.indexOf("export async function requireStaff(action: StaffAction, opts: StaffGateOptions = {})");
  assert.ok(start > -1, "requireStaff(action: StaffAction, opts: StaffGateOptions = {}) is missing");
  const end = src.indexOf("\nexport ", start + 1);
  const fn = src.slice(start, end === -1 ? src.length : end);
  assert.ok(fn.indexOf("await requireAdmin()") > -1, "requireStaff must call requireAdmin()");
  assert.ok(
    fn.includes("{ error: adminCheck.error") && fn.includes("status: adminCheck.status"),
    "requireAdmin's 503/401/403 pass through unchanged",
  );
  assert.ok(fn.includes("staffDecision("), "the decision is the pure staffDecision()");
  assert.ok(fn.includes("action, opts)"), "the area option reaches the decision");
  assert.ok(
    fn.includes("{ error: decision.error, code: FORBIDDEN_FOR_ROLE_CODE }, { status: 403 }"),
    "l21: a role refusal (403) carries code forbidden_for_role",
  );
  assert.ok(fn.includes('decision.role === "partner_ops"') && fn.includes('action: "staff_action_refused"'),
    "l21: a partner_ops refusal is written to the audit log");
  assert.ok(
    fn.includes("{ error: decision.error }, { status: decision.status }"),
    "a refusal answers the decision's 403 (role) or 503 (read failed)",
  );
  assert.match(fn, /const staff = await readStaffRole\(userId\);\s+const decision = staffDecision\(\{ isAdmin: true, \.\.\.staff \}, action, opts\);/,
    "the whole read (role, tableMissing, readFailed, the member's switches) reaches the decision");

  // the reader — since the marketing role unlock it is readStaffRoleWith() in
  // lib/auth/platformStaff.ts (executed in platformStaff.test.ts), shared with
  // the platform-staff check outside the console; requireStaff's
  // readStaffRole() hands it the service client.
  const reader = codeOnly(readFileSync(join(SRC, "lib/auth/platformStaff.ts"), "utf8"));
  const readerFn = reader.slice(reader.indexOf("export async function readStaffRoleWith("));
  assert.ok(readerFn.includes('.from("platform_staff")'), "the role is read from platform_staff");
  assert.ok(readerFn.includes('.select("*")'), "the role and the member's switches; a named column would fail every check before 20270118_10");
  assert.ok(readerFn.includes("isMissingStaffTable(error.code)"), "42P01 / PGRST205 keep today's rule");
  const rsr = src.slice(src.indexOf("export async function readStaffRole("), src.indexOf("export async function platformStaffStandingOf("));
  assert.ok(rsr.includes("readStaffRoleWith(await createServiceClient(), userId)"), "the role is read with the service client");
});

test("logAdminAction: service-role insert, actor_email looked up, retried without it, never throws", () => {
  const src = codeOnly(readFileSync(join(SRC, "lib/auth/adminAudit.ts"), "utf8"));
  assert.ok(src.includes("export async function logAdminAction(input: AdminActionInput): Promise<void>"));
  assert.ok(src.includes("createServiceClient()"));
  assert.ok(src.includes('.from("admin_audit_events")'));
  assert.ok(src.includes("auth.admin.getUserById("), "actor_email comes from auth.users");
  assert.ok(src.includes("isMissingAuditColumn(error.code)"), "42703 / PGRST204 retry without actor_email");
  assert.ok(src.includes("buildAdminAuditRow(input, null)"), "the retry drops actor_email");
  assert.ok(/\}\s*catch\s*\(/.test(src), "every failure is caught and logged");
  assert.equal(/\bthrow\b/.test(src), false, "logAdminAction never throws");
});

test("users DELETE (D6, owner ٢٩٨): freeze by default, restore, and purge only for a super admin with the typed phrase", () => {
  const body = handler("users/[id]/route.ts", "DELETE");
  const gateAt = body.indexOf('await requireStaff("users.delete")');
  const modeAt = body.indexOf('request.nextUrl.searchParams.get("mode") ?? "freeze"');
  assert.ok(modeAt > gateAt, "the mode defaults to freeze, read after the gate");
  const superAt = body.indexOf('mode === "purge" && gate.role !== "super_admin"');
  assert.ok(superAt > modeAt, "purge is refused to anyone but a super admin");
  assert.ok(body.slice(superAt, superAt + 160).includes("status: 403"), "as a 403");

  const freezeAt = body.indexOf("freezeAccountWith(");
  const cancelAt = body.indexOf("cancelAccountFreezeWith(");
  const purgeAt = body.indexOf("purgeNowWith(");
  const claimAt = body.indexOf('.rpc("account_purge_claim_user"');
  const phraseAt = body.indexOf("phraseMatches(body?.confirm, ADMIN_PURGE_CONFIRM_AR)");
  const lastSuperAt = body.indexOf("checkStaffRoleChange(");
  assert.ok(freezeAt > -1 && cancelAt > -1 && purgeAt > -1, "the three modes go through the shared library");
  assert.ok(phraseAt > freezeAt && phraseAt < lastSuperAt, "the typed phrase is checked on the purge arm, before anything else there");
  assert.ok(lastSuperAt < claimAt && claimAt < purgeAt, "last-super-admin rule, then the claim, then the cron's purge");

  // the bare deleteUser survives only on the arm where 20261026_70 is missing
  const deleteAt = body.indexOf("auth.admin.deleteUser(");
  const legacy = body.slice(body.lastIndexOf("if (claimError)", deleteAt), deleteAt);
  assert.ok(legacy.includes("if (claimError)"), "deleteUser is reached only when the claim function is missing");
  assert.equal(countOf(body, "auth.admin.deleteUser("), 1, "one legacy deleteUser, nowhere else");

  // an admin account is not frozen
  const adminFreeze = body.slice(body.indexOf('if (mode === "freeze")'), freezeAt);
  assert.ok(adminFreeze.includes('target.user_type === "admin"'), "an admin target is refused before the freeze");
  for (const action of ['"user_deletion_requested"', '"user_deletion_cancelled"', '"user_deletion_blocked"', '"user_deleted"']) {
    assert.ok(body.includes(action), `the audit row ${action}`);
  }
});

test("users.delete is a super_admin action only (the freeze and the purge both need it)", () => {
  for (const role of Object.keys(STAFF_MATRIX) as StaffRole[]) {
    assert.equal(STAFF_MATRIX[role].has("users.delete"), role === "super_admin", role);
  }
});

// ─── 3. l21: partner_ops (owner package v4.5, file 01; TC-16 / TC-17) ───────────

/** A route of the library administration: its first segment starts with library or graph-. */
function isLibraryAdminFile(file: string): boolean {
  const first = file.split("/")[0];
  return first.startsWith("library") || first.startsWith("graph-");
}

/** Every exported handler under /api/v1/admin, GET included, as "file METHOD" → its code. */
function allAdminHandlers(): Map<string, string> {
  const found = new Map<string, string>();
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name === "route.ts") {
        const rel = relative(ADMIN_API, p).split(sep).join("/");
        const code = codeOnly(readFileSync(p, "utf8"));
        for (const m of code.matchAll(/export (?:async function|const) (GET|POST|PUT|PATCH|DELETE)\b/g)) {
          found.set(`${rel} ${m[1]}`, handler(rel, m[1]));
        }
      }
    }
  };
  walk(ADMIN_API);
  return found;
}

test("l21: every library administration handler, GET included, gates with the library area", () => {
  const library = [...allAdminHandlers()].filter(([key]) => isLibraryAdminFile(key.split(" ")[0]));
  assert.ok(library.length >= 30, `only ${library.length} library handlers found — the walk is stale`);
  const bad: string[] = [];
  for (const [key, code] of library) {
    const calls = code.match(/await requireStaff\([^)]*\)/g) ?? [];
    if (calls.length === 0) bad.push(`${key}: no requireStaff`);
    for (const call of calls) if (!call.includes('{ area: "library" }')) bad.push(`${key}: ${call}`);
    if (code.includes("requireAdmin(")) bad.push(`${key}: requireAdmin`);
  }
  assert.deepEqual(bad, [], "a library administration handler without the library area lets partner_ops in");
});

const asPartner = (action: StaffAction, library: boolean) =>
  staffDecision({ isAdmin: true, role: "partner_ops", tableMissing: false }, action, library ? { area: "library" } : {});

test("l21: the library area — partner_ops refused whatever the route's action; the others as before", () => {
  // tickets.manage alone: partner_ops yes; with the library area: no (library issue reports)
  assert.equal(asPartner("tickets.manage", false).allowed, true);
  assert.deepEqual(asPartner("tickets.manage", true), { allowed: false, role: "partner_ops", status: 403, error: STAFF_ONLY_AR });
  assert.equal(asPartner("read", true).allowed, false);
  for (const role of ["super_admin", "operations"] as StaffRole[]) {
    assert.equal(staffDecision({ isAdmin: true, role, tableMissing: false }, "tickets.manage", { area: "library" }).allowed, true, role);
  }
  assert.equal(staffDecision({ isAdmin: true, role: "auditor", tableMissing: false }, "read", { area: "library" }).allowed, true);
  assert.equal(staffDecision({ isAdmin: true, role: "auditor", tableMissing: false }, "tickets.manage", { area: "library" }).allowed, false);
  // no row (auditor): the library screens read as before
  assert.equal(staffDecision({ isAdmin: true, role: null, tableMissing: false }, "read", { area: "library" }).allowed, true);
  // a failed role read never lends the library area (it could be a partner's)
  assert.deepEqual(
    staffDecision({ isAdmin: true, role: null, tableMissing: false, readFailed: true }, "read", { area: "library" }),
    { allowed: false, role: null, status: 503, error: STAFF_CHECK_UNAVAILABLE_AR },
  );
  // outreach ruling R2: nor `read` outside the library (it could be marketing's)
  assert.equal(staffDecision({ isAdmin: true, role: null, tableMissing: false, readFailed: true }, "read").allowed, false);
  // before 20261019_30: today's rule (everything)
  assert.equal(staffDecision({ isAdmin: true, role: null, tableMissing: true }, "read", { area: "library" }).allowed, true);
  // a non-admin: never
  assert.equal(staffDecision({ isAdmin: false, role: "super_admin", tableMissing: false }, "read", { area: "library" }).allowed, false);
});

/** The pinned gate of a write handler, as the route holds it (GATES). */
function pinnedAction(file: string, method: string): StaffAction {
  const g = GATES.find((x) => x.file === file && x.method === method);
  assert.ok(g && g.action !== "per-field", `${file} ${method} is not pinned with one action`);
  return g.action as StaffAction;
}

test("l21 TC-17: partner_ops is refused (403) on every route the owner forbids", () => {
  const forbidden: Array<[string, string]> = [
    ["coupons/route.ts", "POST"], ["coupons/[id]/route.ts", "PATCH"], ["coupons/[id]/route.ts", "DELETE"],
    ["entitlements/grant/route.ts", "POST"], ["library-invitations/route.ts", "POST"], ["library-grants/[id]/route.ts", "PATCH"],
    ["credits/route.ts", "POST"],
    ["payments/orders/[id]/refund/route.ts", "POST"], ["payments/orders/[id]/credit-note/route.ts", "POST"],
    ["payments/provider-refunds/[id]/route.ts", "POST"],
    ["team-controls/route.ts", "POST"], ["teams/route.ts", "POST"], ["teams/route.ts", "PATCH"], ["teams/permissions/route.ts", "PUT"],
    ["users/[id]/authenticator/route.ts", "POST"],
    ["settings/route.ts", "PATCH"], ["pricing-catalog/[serviceId]/route.ts", "PATCH"], ["offers/route.ts", "POST"],
    ["users/[id]/route.ts", "DELETE"], ["account-bans/[id]/lift/route.ts", "POST"], ["users/[id]/account-type/route.ts", "POST"], ["users/[id]/demo/route.ts", "PATCH"],
    ["broadcasts/route.ts", "POST"], ["broadcasts/[id]/route.ts", "PATCH"], ["journal/issues/route.ts", "POST"],
    ["library/route.ts", "DELETE"], ["library/route.ts", "PATCH"], ["library-access/route.ts", "PUT"],
    ["library-issue-reports/[id]/route.ts", "PATCH"], ["library-security-locks/[id]/lift/route.ts", "POST"],
    ["library-monitor/settings/route.ts", "PUT"], ["graph-rag/route.ts", "POST"],
    ["users/[id]/library-devices/route.ts", "POST"], ["subscriptions/route.ts", "POST"],
    ["test-batches/purge/route.ts", "POST"], ["restricted-cases/access/route.ts", "POST"],
  ];
  for (const [file, method] of forbidden) {
    const d = asPartner(pinnedAction(file, method), isLibraryAdminFile(file));
    assert.equal(d.allowed, false, `${file} ${method}`);
    assert.equal(!d.allowed && d.status, 403, `${file} ${method}`);
  }
  // users PATCH: changing the account type or the record is refused
  for (const body of [{ user_type: "lawyer" }, { metadata: {} }]) {
    assert.ok(usersPatchActions(body).some((a) => !asPartner(a, false).allowed), JSON.stringify(body));
  }
  // every library administration GET (a read of its screens) is refused too
  const libraryGets = [...allAdminHandlers().keys()].filter((k) => k.endsWith(" GET") && isLibraryAdminFile(k.split(" ")[0]));
  assert.ok(libraryGets.length >= 15, `only ${libraryGets.length} library GETs`);
  for (const key of libraryGets) assert.equal(asPartner("read", true).allowed, false, key);
});

test("l21 TC-16 / TC-18: partner_ops passes the operational and the monitored money routes", () => {
  const allowed: Array<[string, string]> = [
    ["verifications/[id]/route.ts", "PATCH"], ["service-orders/[id]/route.ts", "PATCH"],
    ["marketplace/requests/[id]/route.ts", "PATCH"], ["marketplace/acceptances/[id]/route.ts", "PATCH"],
    ["receipts/route.ts", "POST"], ["documents/[id]/hold/route.ts", "PATCH"],
    ["tickets/route.ts", "POST"], ["tickets/[id]/route.ts", "PATCH"], ["tickets/[id]/reply/route.ts", "POST"],
    ["feature-requests/[id]/route.ts", "PATCH"],
    ["community/moderation/[id]/route.ts", "PATCH"], ["community/reports/[id]/route.ts", "PATCH"],
    ["users/[id]/suspension-appeal/route.ts", "PATCH"],
    ["payment-links/route.ts", "POST"], ["payment-links/[id]/sync/route.ts", "POST"], ["payment-links/[id]/cancel/route.ts", "POST"],
  ];
  for (const [file, method] of allowed) {
    assert.equal(asPartner(pinnedAction(file, method), false).allowed, true, `${file} ${method}`);
  }
  for (const body of [{ status: "suspended" }, { status: "active" }, { verified: true }]) {
    for (const a of usersPatchActions(body)) assert.equal(asPartner(a, false).allowed, true, JSON.stringify(body));
  }
  // the read screens outside the library: users, subscriptions, payments, entitlements
  assert.equal(asPartner("read", false).allowed, true);
  assert.equal(asPartner("payments.read", false).allowed, true);
});

test("l21 TC-18: the payment-link and refund handlers notify the super admins of a partner's action", () => {
  for (const [file, method] of [["payment-links/route.ts", "POST"], ["payment-links/[id]/cancel/route.ts", "POST"], ["payments/orders/[id]/refund/route.ts", "POST"]]) {
    const body = handler(file, method);
    assert.ok(body.includes("notifySuperAdminsOfPartnerAction(gate.role"), `${file} ${method}`);
  }
  const refund = handler("payments/orders/[id]/refund/route.ts", "POST");
  assert.ok(refund.includes("monitored: { role: gate.role"), "a partner's refund is a monitored refund (reason + audit before the claim)");
});

// ── l21 fixer ───────────────────────────────────────────────────────────────
// NEGATIVE CONTROLS (run, FAILED as expected): the journal entries GET back to
// requireStaff("read") → "money L2" fails; the moderation PATCH without
// `p_seen_at: seenAt` → "money L3 / L4" fails.
test("l21 fixer (money L2): the journal admin GETs and the library-devices GET carry the library area — partner_ops refused", () => {
  for (const [file, method] of [
    ["journal/entries/route.ts", "GET"],
    ["journal/issues/route.ts", "GET"],
    ["journal/entries/bulk/route.ts", "GET"],
    ["users/[id]/library-devices/route.ts", "GET"],
  ] as const) {
    assert.ok(handler(file, method).includes('await requireStaff("read", { area: "library" })'), `${file} ${method}`);
  }
  assert.equal(staffDecision({ isAdmin: true, role: "partner_ops", tableMissing: false }, "read", { area: "library" }).allowed, false);
  for (const role of ["super_admin", "operations", "auditor"] as const) {
    assert.equal(staffDecision({ isAdmin: true, role, tableMissing: false }, "read", { area: "library" }).allowed, true, role);
  }
});

test("l21 fixer (money L3 / L4): review moderation is reviews.moderate (super_admin, partner_ops) and binds to the text seen", () => {
  const patch = handler("platform-reviews/[id]/route.ts", "PATCH");
  assert.ok(patch.includes('await requireStaff("reviews.moderate")'));
  assert.ok(patch.includes("p_seen_at: seenAt"), "the decision carries the updated_at the moderator saw");
  assert.ok(patch.includes('if (data === "changed")') && /code: "review_changed" \}, \{ status: 409 \}/.test(patch));
  assert.ok(handler("platform-reviews/route.ts", "GET").includes('await requireStaff("reviews.moderate")'));
  for (const role of ["super_admin", "partner_ops"] as const) {
    assert.equal(staffDecision({ isAdmin: true, role, tableMissing: false }, "reviews.moderate").allowed, true, role);
  }
  for (const role of ["operations", "auditor"] as const) {
    assert.equal(staffDecision({ isAdmin: true, role, tableMissing: false }, "reviews.moderate").allowed, false, role);
  }
  const sql = readFileSync(join(ADMIN_API, "..", "..", "..", "..", "..", "supabase", "migrations", "20261220_41_platform_reviews.sql"), "utf8");
  assert.ok(sql.includes("where id = p_id and updated_at = p_seen_at;"));
  assert.ok(sql.includes("drop function if exists public.platform_review_moderate(uuid, uuid, text, text);"));
});
