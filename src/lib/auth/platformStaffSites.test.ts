/**
 * Marketing role unlock (2026-12-07): every site outside the admin console
 * that read profiles.user_type 'admin' as "staff" now asks the one shared
 * check (src/lib/auth/platformStaff.ts through access-control's
 * staffMayActAsPlatformStaff / platformStaffStandingOf / staffAwareUserTypeOf),
 * so a `marketing` account gets none of that reach. Source pins plus the
 * decisions executed; the pure rule is ./platformStaff.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mayDownloadRequestFiles } from "../requestFileAccess.ts";

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const fnBody = (src: string, start: string, end?: string) => {
  const at = src.indexOf(start);
  assert.ok(at > -1, `missing: ${start}`);
  const stop = end ? src.indexOf(end, at + start.length) : -1;
  return src.slice(at, stop > -1 ? stop : undefined);
};

// ── the server check ────────────────────────────────────────────────────────

test("access-control: one server check, built on readStaffRole's read; readStaffRole is that read", () => {
  const ac = read("src/lib/access-control.ts");
  assert.match(ac, /export async function platformStaffStandingOf\(\s*userId: string \| null,\s*knownUserType\?: string \| null,?\s*\): Promise<PlatformStaffStanding>/);
  assert.match(ac, /export async function staffMayActAsPlatformStaff\(/);
  assert.match(ac, /return \(await platformStaffStandingOf\(userId, knownUserType\)\) === "staff";/);
  assert.match(ac, /export async function staffAwareUserTypeOf\(/);
  const standing = fnBody(ac, "export async function platformStaffStandingOf(", "\n}\n");
  assert.match(standing, /platformStaffStandingWith\(staffReadsFrom\(/, "the shared pure resolver over the service client");
  // v9 OWN16-02: a request's files ask the same check first, then the member's switched-off permission.
  const files = fnBody(ac, "export async function requestFilesStandingOf(", "\n}\n");
  assert.match(files, /const standing = await platformStaffStandingOf\(userId, knownUserType\);\n\s*if \(standing !== "staff" \|\| !userId\) return standing;/);
  assert.match(files, /if \(row\.readFailed\) return "unavailable";/);
  assert.match(files, /revoked\.includes\("orders\.manage"\) \? "not_staff" : "staff"/);
  const rsr = fnBody(ac, "export async function readStaffRole(", "\n}\n");
  assert.match(rsr, /readStaffRoleWith\(/, "requireStaff's role read and the shared check are one read");
});

test("isPlatformAdmin is the shared check: the library, the journal, the ext and AI library gates exclude marketing", () => {
  const ac = read("src/lib/access-control.ts");
  const body = fnBody(ac, "export async function isPlatformAdmin(", "\n}\n");
  assert.match(body, /return staffMayActAsPlatformStaff\(userId\);/);
  assert.doesNotMatch(body, /user_type/, "no raw user_type read left in it");
  // libraryFullAccessState / checkLibraryAccess read isPlatformAdmin, so the paid text follows.
  assert.match(fnBody(ac, "export async function libraryFullAccessState(", "\n}\n"), /isPlatformAdmin\(userId\)/);
});

// ── ★1: a client request's files ────────────────────────────────────────────

test("mayDownloadRequestFiles: requester, assignee, or platform staff — a marketing admin is none of them", () => {
  const order = { requester_user_id: "client-1", assigned_to: "lawyer-1" };
  assert.equal(mayDownloadRequestFiles(order, "client-1", false), true);
  assert.equal(mayDownloadRequestFiles(order, "lawyer-1", false), true);
  assert.equal(mayDownloadRequestFiles(order, "staff-1", true), true);
  assert.equal(mayDownloadRequestFiles(order, "marketing-1", false), false);
  assert.equal(mayDownloadRequestFiles(order, "", true), false);
});

for (const f of [
  "src/app/api/v1/service-requests/[id]/attachments/[attachmentId]/route.ts",
  "src/app/api/v1/service-requests/[id]/deliverable/route.ts",
]) {
  test(`${f}: the admin arm asks the shared check (503 when the role is unread), before any signed link`, () => {
    const src = read(f);
    assert.match(src, /requestFilesStandingOf\(user\.id, (profile\?\.user_type as string \| undefined|userType)\)/);
    assert.match(src, /mayDownloadRequestFiles\(order, user\.id, standing === "staff"\)/);
    assert.match(src, /standing === "unavailable"/);
    assert.ok(src.indexOf("requestFilesStandingOf(") < src.indexOf("createSignedUrl("), "the check comes before the link");
    assert.doesNotMatch(src, /mayDownloadRequestFiles\(order, user\.id, profile/);
  });
}

test("attachments/zip: the admin arm asks the shared check (not staffDecision 'read'); marketing never lists a request's files", () => {
  const route = read("src/app/api/v1/attachments/zip/route.ts");
  const fn = fnBody(route, "async function listRequestFiles(", "async function readContractVersions(");
  assert.match(fn, /const standing: PlatformStaffStanding = userType === "admin" \? await requestFilesStandingOf\(user\.id, "admin"\) : "not_staff";/);
  assert.match(fn, /mayDownloadRequestFiles\(order, user\.id, standing === "staff"\)/);
  assert.match(fn, /standing === "unavailable"/);
  assert.match(fn, /const lister = standing === "staff" && !isParty \? admin : supabase;/);
  assert.ok(fn.indexOf("requestFilesStandingOf(") < fn.indexOf('.from("attachments")'), "before the files are listed");
});

// ── assertRole: every role-listed route and assertCaseWorker ────────────────

test("assertRole: MFA stays on the raw 'admin' type; the role list and the reported type come from roleGateOutcome", () => {
  const src = read("src/lib/auth/assertRole.ts");
  const mfaAt = src.indexOf("if (rawUserType === 'admin' || isTeamAccount(user)) {\n    const mfa = await staffMfaGate(supabase, user);");
  assert.ok(mfaAt > -1, "a marketing account (user_type admin) still meets the admin MFA rule on every route");
  const standingAt = src.indexOf("await platformStaffStandingOf(user.id, 'admin')");
  assert.ok(standingAt > mfaAt, "the role is read after the MFA gate, only for an admin");
  assert.match(src, /const gate = roleGateOutcome\(\{ userType: rawUserType, standing, allowed \}\);/);
  assert.match(src, /gate\.reason === 'unavailable'[\s\S]{0,200}STAFF_CHECK_UNAVAILABLE_AR[\s\S]{0,80}status: 503/);
  assert.match(src, /return \{ ok: true, user, userType: gate\.userType, supabase \};/);
  assert.doesNotMatch(src, /userType !== 'admin' &&/, "no raw admin bypass of the role list is left");
});

test("assertCaseWorker: admits 'admin' only as assertRole reports it — platform staff; a marketing account ('') needs a firm membership like anyone", () => {
  const src = read("src/lib/auth/assertCaseWorker.ts");
  assert.match(src, /const auth = await assertRole\(\);/);
  assert.match(src, /auth\.userType === "admin"/);
  assert.doesNotMatch(src, /from\("profiles"\)/, "no second read of the type");
});

// ── ★2: the library ─────────────────────────────────────────────────────────

test("library-gate: the closed library opens only to platform staff, not to every admin", () => {
  const src = read("src/lib/library-gate.ts");
  assert.match(src, /const admin = await requireAdmin\(\);\n\s*if \(admin\.isAdmin && \(await staffMayActAsPlatformStaff\(admin\.userId, "admin"\)\)\) return null;/);
  assert.doesNotMatch(src, /if \(admin\.isAdmin\) return null;/);
});

test("library/status: «you may read while closed» is said only to platform staff", () => {
  const src = read("src/app/api/v1/library/status/route.ts");
  assert.match(src, /isAdmin = admin\.isAdmin && \(await staffMayActAsPlatformStaff\(admin\.userId, "admin"\)\);/);
});

test("library account access (the fallback before library_access_for): a marketing admin answers to no type switch", () => {
  const src = read("src/lib/library/accountAccessServer.ts");
  const fn = fnBody(src, "async function decideFromReads(", "\n}\n");
  assert.match(fn, /staffAwareUserTypeWith\(service, userId, rawType\)/);
  assert.match(fn, /if \(userType === "admin"\) return \{ allowed: true, accountKey: "admin", via: "admin" \};/);
  assert.match(fn, /libraryAccessDecision\(\{\s*userType,/);
});

// ── ★3: staff AI runs ───────────────────────────────────────────────────────

for (const [f, client] of [
  ["src/app/api/v1/ai/runs/route.ts", "user.id"],
  ["src/app/api/v1/ext/ai/runs/route.ts", "caller.userId"],
  ["src/app/api/v1/ext/ai/runs/quote/route.ts", "caller.userId"],
] as const) {
  test(`${f}: the run's actor type is staff-aware — a marketing admin runs as an account with no type`, () => {
    const src = read(f);
    assert.match(src, new RegExp(`const userType = await staffAwareUserTypeOf\\(${client.replace(".", "\\.")}, rawUserType\\);`));
    assert.doesNotMatch(src, /const userType = typeof profile(\.data)?\?\.user_type === "string"/);
  });
}

// ── 4: test-mode payments, and the service-request staff views ─────────────

test("testModeAccess: the platform_staff row carries its role; marketing is never staff for test mode", () => {
  const src = read("src/lib/payments/testModeAccess.ts");
  assert.match(src, /\.from\("platform_staff"\)\.select\("user_id, staff_role"\)/);
  assert.match(src, /platformStaffStanding\(/);
});

test("service-requests: the internal notes and the any-status change are for platform staff, not every admin", () => {
  for (const f of ["src/app/api/v1/service-requests/route.ts", "src/app/api/v1/service-requests/[id]/route.ts"]) {
    const src = read(f);
    const raw = src.match(/=== "admin" && \(await staffMfaGate\(supabase, user\)\)\.ok/g) ?? [];
    const gated = src.match(/=== "admin" && \(await staffMfaGate\(supabase, user\)\)\.ok && \(await staffMayActAsPlatformStaff\(user\.id, "admin"\)\)/g) ?? [];
    assert.ok(raw.length > 0, f);
    assert.equal(gated.length, raw.length, `${f}: every admin arm asks the shared check`);
  }
});

// ── found by the sweep: routing an order to a marketing account ─────────────

test("admin/service-orders assign: the assignee must act as platform staff, not merely be an admin", () => {
  const src = read("src/app/api/v1/admin/service-orders/[id]/route.ts");
  const fn = fnBody(src, 'if (body.action === "assign") {', '.from("service_requests")\n      .update({ assigned_to: assigneeUserId');
  assert.match(fn, /const standing = await platformStaffStandingOf\(assigneeUserId, assignee\.user_type as string\);/);
  assert.match(fn, /if \(standing === "unavailable"\) \{\s*return NextResponse\.json\(\{ error: STAFF_CHECK_UNAVAILABLE_AR \}, \{ status: 503 \}\);/);
  assert.match(fn, /if \(standing !== "staff"\) \{\s*return NextResponse\.json\(\s*\{ error: "لا يمكن توجيه الطلب إلا لعضو من فريق الإدارة" \}/);
});

test("the service-order picker offers no marketing account", () => {
  const src = read("src/app/dashboard/admin/service-orders/page.tsx");
  assert.match(src, /\.filter\(\(m: \{ staffRole\?: unknown \}\) => m\.staffRole !== "marketing"\)/);
});

test("service-requests POST: the rate-limit exemption is for platform staff, as the database's own limit", () => {
  const src = read("src/app/api/v1/service-requests/route.ts");
  assert.match(src, /const limited = ownRecord \|\| \(actorType === "admin" && \(await staffMayActAsPlatformStaff\(user\.id, "admin"\)\)\)/);
  assert.doesNotMatch(src, /const limited = ownRecord \|\| actorType === "admin"\n/);
});
