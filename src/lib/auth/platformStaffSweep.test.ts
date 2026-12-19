/**
 * platformStaffSweep.test.ts — marketing role unlock (2026-12-07).
 *
 * Every server file (src/app/api, src/lib, src/proxy.ts) that compares
 * something with 'admin' is listed here, each with the reason it is safe for
 * a `marketing` account — an admin by profiles.user_type that holds only
 * outreach.manage. A new comparison fails this test until it is listed: either
 * it goes through the shared check (src/lib/auth/platformStaff.ts, server half
 * in src/lib/access-control.ts) or the reason it need not is written down.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/auth/platformStaffSweep.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, posix, sep } from "node:path";

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");

const ADMIN_COMPARISON =
  /[!=]==\s*['"]admin['"]|['"]admin['"]\s*[!=]==|case\s+['"]admin['"]|\.eq\(\s*['"]user_type['"]\s*,\s*['"]admin['"]\s*\)|includes\(\s*['"]admin['"]\s*\)/;

/** Names that mean "this file asks the shared check". */
const SHARED_CHECK =
  /staffMayActAsPlatformStaff\(|platformStaffStandingOf\(|requestFilesStandingOf\(|staffAwareUserTypeOf\(|staffAwareUserTypeWith\(|platformStaffStanding\(|roleGateOutcome\(/;

type Why = { shared: true; note: string } | { shared: false; reason: string };
const S = (note: string): Why => ({ shared: true, note });
const R = (reason: string): Why => ({ shared: false, reason });

const ASSERT_ROLE_TYPE = "the userType assertRole/assertCaseWorker returns: '' for a marketing account, so no admin branch";
const CONSOLE_TARGET = "inside the admin console behind requireStaff(<action>); compares the TARGET account's type, not the caller's";

const INVENTORY: Record<string, Why> = {
  // ── the shared check itself and the sites that use it ──
  "src/lib/auth/platformStaff.ts": S("the shared check"),
  "src/lib/access-control.ts": S("requireAdmin (the console's sign-in gate a marketing account must pass for requireStaff) + the server half of the shared check"),
  "src/lib/auth/assertRole.ts": S("MFA on the raw type, then roleGateOutcome: marketing → '', an unread role → 503"),
  "src/app/api/v1/attachments/zip/route.ts": S("requestFilesStandingOf before any listing"),
  "src/app/api/v1/service-requests/route.ts": S("internal notes + the rate-limit exemption"),
  "src/app/api/v1/service-requests/[id]/route.ts": S("internal notes + the any-status change"),
  "src/app/api/v1/admin/service-orders/[id]/route.ts": S("the routed assignee must act as platform staff"),
  "src/app/api/v1/ext/ai/runs/route.ts": S("staffAwareUserTypeOf; an exempt admin is quoted 0, so no price is held against his run"),
  "src/app/api/v1/ext/ai/runs/quote/route.ts": S("staffAwareUserTypeOf before the free/staff tool decision"),
  "src/lib/ai/toolStatus.ts": S("staffAwareUserTypeWith, as the run path"),
  "src/lib/ai/pointsStanding.ts": S("the points exemption is platform staff only"),
  "src/lib/payments/testModeAccess.ts": S("platformStaffStanding over the role read"),
  "src/lib/library/accountAccessServer.ts": S("staffAwareUserTypeWith on the fallback before library_access_for"),

  // ── take a type a staff-aware caller already resolved ──
  "src/lib/ai/runCore.ts": R("actor.userType from ai/runs + ext/ai/runs, both staffAwareUserTypeOf"),
  "src/lib/ai/aiToolsConfig.ts": R("actor.userType from the staff-aware run routes / toolStatus"),
  "src/lib/library/accountAccess.ts": R("pure decision over the staff-aware type accountAccessServer passes"),
  "src/lib/auth/assertCaseWorker.ts": R(ASSERT_ROLE_TYPE),
  "src/lib/auth/assertFirmCourtWrites.ts": R(ASSERT_ROLE_TYPE),
  "src/lib/auth/verifiedProvider.ts": R("pure decision over a passed type (assertCaseWorker / staff-aware run routes)"),
  "src/lib/auth/verifiedProviderRead.ts": R("type passed by ai/runs + tool-status (staff-aware) and licenceGate (checkout plans by type; no admin plan)"),
  "src/lib/auth/verifiedProviderServer.ts": R("requireVerifiedProvider(user.id, auth.userType) after assertCaseWorker / assertRole(['lawyer','firm'])"),
  "src/app/api/v1/deadline-rules/[id]/route.ts": R(ASSERT_ROLE_TYPE),
  "src/app/api/v1/firm/activity/route.ts": R(ASSERT_ROLE_TYPE),
  "src/app/api/v1/firm/cases/[id]/assign/route.ts": R(ASSERT_ROLE_TYPE),
  "src/app/api/v1/firm/members/route.ts": R(ASSERT_ROLE_TYPE),
  "src/app/api/v1/firm/members/workload/route.ts": R(ASSERT_ROLE_TYPE),

  // ── inside the console: the target's type ──
  "src/app/api/v1/admin/teams/route.ts": R(CONSOLE_TARGET),
  "src/app/api/v1/admin/offers/targeted/route.ts": R("requireStaff(settings.write); refuses a grant to any admin account, marketing included"),
  "src/app/api/v1/admin/users/[id]/route.ts": R(CONSOLE_TARGET),
  "src/app/api/v1/admin/users/[id]/demo/route.ts": R(CONSOLE_TARGET),
  "src/app/api/v1/admin/users/[id]/staff-role/route.ts": R(CONSOLE_TARGET),
  "src/app/api/v1/admin/users/[id]/authenticator/route.ts": R(CONSOLE_TARGET),
  "src/app/api/v1/admin/ai-cost/route.ts": R("requireStaff; classifies runs by their owner's type for the cost table"),

  // ── recipient lists that already name a role ──
  "src/lib/marketplace/marketSettingsServer.ts": R("recipients filtered by staffCan(role, 'orders.manage'): marketing excluded"),
  "src/lib/journal/journalAutoServer.ts": R("platform_staff rows of role super_admin only"),
  "src/lib/auth/staffDecision.ts": R("staffRecordNeedsStaffManage: the TARGET account's type, asked by users PATCH behind requireStaff"),
  "src/lib/auth/partnerOpsNotice.ts": R("platform_staff rows of role super_admin only"),
  "src/lib/auth/platformStaffServer.ts": R("counts super_admin rows only"),
  "src/lib/testAccounts/testAccountIds.ts": R("keeps a listed admin's own numbers in the KPIs; grants nothing"),

  // ── own account, labels and UI ──
  "src/app/api/v1/auth/session/route.ts": R("the staff new-login alert for the caller's own sign-in (marketing included, as an admin)"),
  "src/lib/auth/staffMfaRoute.ts": R("the caller's own MFA status: the admin MFA rule applies to marketing too"),
  "src/lib/testAccounts/isTestAccount.ts": R("restrictive: an admin is never treated as a test account"),
  "src/lib/ai/runVisibility.ts": R("the viewer's OWN legacy 'review' rows; review mode is retired and no marketing account predates it"),
  "src/lib/auth/accountFreeze.ts": R("a label (who asked for the freeze), not the caller's type"),
  "src/lib/auth/accountTypeClaim.ts": R("refuses 'admin' as a self-picked account type"),
  "src/lib/auth/userTypes.ts": R("type helpers: excludes admin from public pickers"),
  "src/lib/lawyerSignup/adminView.ts": R("a decided_by label"),
  "src/lib/library/securityLockAdmin.ts": R("a lock reason label"),
  "src/lib/payments/billingView.ts": R("a grant source label"),
  "src/lib/ai/graphRouting.ts": R("a question class, not an account type"),
  "src/lib/ai/aiToolHistory.ts": R("browser-side history link; the data routes decide"),
  "src/lib/ai/libraryToolRefusal.ts": R("browser-side refusal wording only"),
  "src/lib/auth/entityMembership.ts": R("browser-side counterpart of the edge gate (pages only)"),
  "src/lib/auth/providerSpecialty.ts": R("renders a page shell; its data routes are gated on their own"),
  "src/lib/nav/adminSimulation.ts": R("UI: the admin's own view simulation"),
  "src/lib/nav/shellContext.ts": R("UI: which shell a page draws"),
  "src/lib/nav/sessionMenuAccess.ts": R("UI: which menu rows a session is drawn; the admin's own menu is built by staff role, and the pages and routes decide"),
  "src/lib/nav/workSpace.ts": R("browser-side: on a firm page an admin's form names no space; the server proves the membership of whoever names one"),
  "src/lib/firm/leaveFirm.ts": R("restrictive UI: an admin is never offered «مغادرة المكتب»; the leave route decides"),
  "src/lib/pricing/consultantLibraryCard.ts": R("UI: an admin reads the public library prices on /pricing with no link to buy; no data and no action behind it, and checkout decides every sale"),
  "src/proxy.ts": R("page shells and the admin MFA redirect; a marketing account must reach /dashboard/admin; data stays with the routes"),
};

function serverFiles(): string[] {
  const out: string[] = [];
  for (const dir of ["src/app/api", "src/lib"]) {
    for (const f of readdirSync(join(root, dir), { recursive: true }) as string[]) {
      const p = posix.join(dir, f.split(sep).join("/"));
      if (!/\.tsx?$/.test(p) || /\.test\.tsx?$|test-helper/.test(p)) continue;
      out.push(p);
    }
  }
  out.push("src/proxy.ts");
  return out;
}

test("every server comparison with 'admin' is listed with its reason (marketing role unlock)", () => {
  const found = serverFiles().filter((p) => ADMIN_COMPARISON.test(read(p)));
  const unlisted = found.filter((p) => !(p in INVENTORY));
  assert.deepEqual(unlisted, [], "a new 'admin' comparison: use the shared check, or list it here with the reason it is safe for marketing");
  const stale = Object.keys(INVENTORY).filter((p) => !found.includes(p));
  assert.deepEqual(stale, [], "listed but no longer comparing with 'admin': drop the entry");
});

test("every entry marked shared really asks the shared check", () => {
  for (const [p, why] of Object.entries(INVENTORY)) {
    if (why.shared) assert.ok(SHARED_CHECK.test(read(p)), `${p} is marked shared but asks no shared check`);
  }
});

test("the library and the request files: the sites with no 'admin' literal of their own still ask the shared check", () => {
  for (const p of [
    "src/lib/library-gate.ts",
    "src/app/api/v1/library/status/route.ts",
    "src/app/api/v1/ai/runs/route.ts",
    "src/app/api/v1/ext/ai/runs/route.ts",
    "src/app/api/v1/service-requests/[id]/attachments/[attachmentId]/route.ts",
    "src/app/api/v1/service-requests/[id]/deliverable/route.ts",
  ]) assert.ok(SHARED_CHECK.test(read(p)), `${p} asks no shared check`);
  // isPlatformAdmin is the library's one door (libraryFullAccessState, _libraryAiAccess,
  // _extLibraryAccess, journalServer, assertCourtPractice, ext/account/standing)
  assert.match(read("src/lib/access-control.ts"), /export async function isPlatformAdmin\(userId: string \| null\): Promise<boolean> \{\n(?:\s*\/\/.*\n)*\s*return staffMayActAsPlatformStaff\(userId\);/);
});

// A file marked shared passes as soon as one shared call exists in it; these two
// sites sit in such files and kept a raw 'admin' read (review 2026-12-08 M3, M4).
test("the brief-review order gate takes the staff-aware type, not the raw profiles.user_type", () => {
  const src = read("src/app/api/v1/service-requests/route.ts");
  const call = src.match(/briefReviewOrderAllowed\(([^)]*)\)/);
  assert.ok(call, "briefReviewOrderAllowed is called");
  assert.doesNotMatch(call[1], /user_type/, "the raw profiles.user_type reaches the lawyer/firm/admin gate");
  assert.match(src, /staffAwareUserType\(/);
});

test("the client-revision notice goes to platform staff only, not to any admin by type", () => {
  const src = read("src/app/api/v1/service-requests/[id]/route.ts");
  assert.doesNotMatch(src, /teamProfile\?\.user_type as string \| undefined\) === "admin"/);
  assert.match(src, /platformStaffStandingOf\(teamUserId,/);
});
