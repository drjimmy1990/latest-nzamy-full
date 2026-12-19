/**
 * N1.9 — Art. 18 of نظام المحاماة inside a firm (owner ١٧٣ / ٢١٩): a legal
 * consultant, an in-house counsel or an external of-counsel member does not
 * plead or manage hearings. The firm's hearings and procedures-expert routes
 * admit the litigation roles only — the same line the database draws for
 * consultants (20261019_21_consultant_court_write_guard.sql). Every other
 * rule is unchanged; the null-role default is now a denial (ticket S4).
 */
import assert from "node:assert/strict";
import test from "node:test";
import { FIRM_ROUTE_RULES, getEntityGuardDecision, getFirmRouteDecision } from "./entityRouteAccess.ts";
import { readFileSync } from "node:fs";
import { FIRM_ROLE_ALLOWED_HREFS } from "./navigation.sidebars.ts";
import { canReadFirmStatements } from "../lib/finance/firmFeeStatements.ts";

const NON_LITIGATION = ["legal_consultant", "in_house_counsel", "external_of_counsel"] as const;
const LITIGATION = ["managing_partner", "partner", "senior_lawyer", "lawyer"] as const;

test("N1.9: firm hearings refuse consultant, in-house and of-counsel roles", () => {
  for (const role of NON_LITIGATION) {
    for (const path of ["/dashboard/firm/hearings", "/dashboard/firm/hearings/123"]) {
      assert.equal(getFirmRouteDecision(path, role).allowed, false, `${role} ${path}`);
    }
  }
});

test("N1.9: the procedures expert refuses them too", () => {
  for (const role of NON_LITIGATION) {
    assert.equal(getFirmRouteDecision("/dashboard/firm/procedures-expert", role).allowed, false, role);
  }
});

test("N1.9: litigation roles keep both; trainee and secretary keep hearings", () => {
  for (const role of LITIGATION) {
    assert.equal(getFirmRouteDecision("/dashboard/firm/hearings", role).allowed, true, role);
    assert.equal(getFirmRouteDecision("/dashboard/firm/procedures-expert", role).allowed, true, role);
  }
  assert.equal(getFirmRouteDecision("/dashboard/firm/hearings", "trainee").allowed, true);
  assert.equal(getFirmRouteDecision("/dashboard/firm/hearings", "legal_secretary").allowed, true);
  assert.equal(getFirmRouteDecision("/dashboard/firm/procedures-expert", "trainee").allowed, false);
});

test("S4: no firm role is denied by default (least privilege, no managing_partner fallback)", () => {
  for (const role of [null, undefined]) {
    for (const path of [
      "/dashboard/firm", "/dashboard/firm/hearings", "/dashboard/firm/procedures-expert",
      "/dashboard/firm/fees", "/dashboard/firm/team", "/dashboard/firm/settings",
      // a path no rule names is denied too, and still carries a label for the guard's message
      "/dashboard/firm/some-unlisted-page",
    ]) {
      const decision = getFirmRouteDecision(path, role);
      assert.equal(decision.allowed, false, `${String(role)} ${path}`);
      assert.ok(decision.label, `${path} has a label`);
    }
  }
  // a real role keeps its unruled paths open, as before
  assert.equal(getFirmRouteDecision("/dashboard/firm/some-unlisted-page", "trainee").allowed, true);
  assert.equal(getFirmRouteDecision("/dashboard/firm/hearings", "managing_partner").allowed, true);
});

test("N1.9: the other legal rules still admit the non-litigation legal roles", () => {
  for (const path of ["/dashboard/firm/cases", "/dashboard/firm/contracts", "/dashboard/firm/consultations", "/dashboard/firm/tasks", "/dashboard/firm/clients"]) {
    for (const role of NON_LITIGATION) {
      assert.equal(getFirmRouteDecision(path, role).allowed, true, `${role} ${path}`);
    }
  }
  const rule = (p: string) => FIRM_ROUTE_RULES.find((r) => r.path === p)!;
  assert.deepEqual([...rule("/dashboard/firm/hearings").allowedRoles], [...LITIGATION, "trainee", "legal_secretary"]);
  assert.deepEqual([...rule("/dashboard/firm/procedures-expert").allowedRoles], [...LITIGATION]);
});

// The firm role lists name rows by href since N06-28/29 (13 Nov 2026), so these
// tests read FIRM_ROLE_ALLOWED_HREFS itself (navigation.sidebars.ts has only
// type imports through `@/`, which node strips). The old source-read matched
// the first `  <role>: [` line in the file — for finance_manager and
// hr_manager that was the corporate list, not the firm one.
const HEARINGS = "/dashboard/firm/hearings";
const firmList = (role: string): readonly string[] | undefined =>
  FIRM_ROLE_ALLOWED_HREFS[role as keyof typeof FIRM_ROLE_ALLOWED_HREFS];

test("N1.9: no non-litigation role is offered a Hearings link it cannot open", () => {
  for (const role of NON_LITIGATION) {
    const list = firmList(role);
    assert.ok(list, `${role} has a sidebar list`);
    assert.equal(list.includes(HEARINGS), false, role);
  }
});

// ─── Links agree with the rule, for every firm role ──────────────────────────

const FIRM_ROLES = [
  "managing_partner", "partner", "senior_lawyer", "lawyer", "trainee", "legal_secretary", "office_admin",
  "finance_manager", "hr_manager", "compliance_manager", "external_of_counsel", "legal_consultant", "in_house_counsel",
] as const;

test("N1.9: every firm role offered a Hearings sidebar link can open the page", () => {
  let offered = 0;
  for (const role of FIRM_ROLES) {
    const list = firmList(role);
    assert.ok(list, `${role} has a sidebar list`);
    if (list.includes(HEARINGS)) {
      offered++;
      assert.equal(getFirmRouteDecision(HEARINGS, role).allowed, true, role);
    }
  }
  assert.ok(offered > 0, "no role is offered the hearings link — the lists changed shape");
});

test("N1.9: the floating shortcut to today's hearings is not offered to office_admin", () => {
  // office_admin was never admitted to /dashboard/firm/hearings; legal_secretary is.
  assert.equal(getFirmRouteDecision("/dashboard/firm/hearings", "office_admin").allowed, false);
  const src = readFileSync(new URL("../components/floating/constants/floatingServices.tsx", import.meta.url), "utf8");
  assert.match(src, /\.\.\.\(role === "legal_secretary" \? \[\{ key: "firm-admin-hearings"/);
});

test("N1.9: the firm cases page shows its «الجلسات» button only to roles the hearings rule admits", () => {
  const src = readFileSync(new URL("../app/dashboard/firm/cases/page.tsx", import.meta.url), "utf8");
  assert.match(src, /const canOpenHearings = user\.userType === "admin" \|\| getFirmRouteDecision\("\/dashboard\/firm\/hearings", firmRole\)\.allowed;/);
  assert.match(src, /\{canOpenHearings && \(\s*<Link href="\/dashboard\/firm\/hearings"/);
});

// ─── Owner ٢٥٦ (D4): the firm letterhead link, for exactly the roles that may open it ──

test("D4: the firm Letterhead link is offered to exactly the roles the route and the vault API allow", () => {
  // The letterhead row («الخزنة», labelEn "Letterhead") is this href.
  const LETTERHEAD = "/dashboard/firm/vault?tab=branding";
  // The vault API (brandingServer.ts): the firm owner, managing_partner and
  // office_admin (FIRM_BRANDING_ROLES). managing_partner gets the full
  // sidebar (getFirmSidebar), so no list names it.
  const vaultRoles = new Set(["managing_partner", "office_admin"]);
  for (const role of FIRM_ROLES) {
    const allowed = getFirmRouteDecision("/dashboard/firm/letterhead", role).allowed;
    assert.equal(allowed, vaultRoles.has(role), `${role}: the route rule agrees with the vault API`);
    if (role === "managing_partner") continue;
    const list = firmList(role);
    assert.ok(list, `${role} has a sidebar list`);
    assert.equal(list.includes(LETTERHEAD), allowed, `${role}: offered the link ⇔ may open it`);
  }
  assert.ok(!FIRM_ROLE_ALLOWED_HREFS.default.includes(LETTERHEAD), "an unknown firm role is not offered it");
});

// ─── l26 Task 5: the firm member preview («عضو في المكتب») is refused like a member ──
//
// EntityRouteGuard decides with getEntityGuardDecision (the guard itself needs
// React, so node tests the pure half). The firm layout hands the guard the role
// an admin previews with «محاكاة القيود» on; the guard then decides the page for
// that role instead of letting the admin through.

const MEMBER_REFUSED = ["/dashboard/firm/finance", "/dashboard/firm/fees", "/dashboard/firm/team"] as const;

test("l26 T5: an admin previewing a firm member (lawyer) is refused finance, fees and team", () => {
  for (const pathname of MEMBER_REFUSED) {
    for (const path of [pathname, `${pathname}/x`]) {
      const decision = getEntityGuardDecision({ scope: "firm", pathname: path, isAdmin: true, simulatedRole: "lawyer" });
      assert.equal(decision.allowed, false, path);
      assert.equal(decision.role, "lawyer", `${path}: the refusal names the previewed role`);
      assert.ok(decision.label, `${path} carries the page label for the refusal`);
    }
  }
  // …the pages a real member opens stay open in the preview.
  for (const path of ["/dashboard/firm", "/dashboard/firm/cases", "/dashboard/firm/hearings", "/dashboard/firm/tasks"]) {
    assert.equal(getEntityGuardDecision({ scope: "firm", pathname: path, isAdmin: true, simulatedRole: "lawyer" }).allowed, true, path);
  }
  // The firm layout also wraps /ai and /notifications (the firm shell): no firm rule names them.
  for (const path of ["/ai", "/ai/draft", "/notifications"]) {
    assert.equal(getEntityGuardDecision({ scope: "firm", pathname: path, isAdmin: true, simulatedRole: "lawyer" }).allowed, true, path);
  }
});

test("l26 T5: the previewed role is decided exactly as a real member with that role", () => {
  for (const role of ["lawyer", "managing_partner"] as const) {
    for (const rule of FIRM_ROUTE_RULES) {
      assert.equal(
        getEntityGuardDecision({ scope: "firm", pathname: rule.path, isAdmin: true, simulatedRole: role }).allowed,
        getFirmRouteDecision(rule.path, role).allowed,
        `${role} ${rule.path}`,
      );
    }
  }
});

test("l26 T5: with no previewed role an admin passes every page, as before", () => {
  for (const simulatedRole of [undefined, null]) {
    for (const path of [...MEMBER_REFUSED, "/dashboard/firm/vault", "/dashboard/firm/some-unlisted-page"]) {
      assert.deepEqual(getEntityGuardDecision({ scope: "firm", pathname: path, isAdmin: true, simulatedRole }), { allowed: true }, path);
    }
    assert.deepEqual(getEntityGuardDecision({ scope: "business", pathname: "/dashboard/business/wallet", isAdmin: true, simulatedRole }), { allowed: true });
  }
  // The business guard never reads a firm preview.
  assert.deepEqual(getEntityGuardDecision({ scope: "business", pathname: "/dashboard/business/wallet", isAdmin: true, simulatedRole: "lawyer" }), { allowed: true });
});

test("l26 T5: a real account is decided by its own role; a preview role never widens it", () => {
  for (const path of MEMBER_REFUSED) {
    // A real member (lawyer): refused, as before — and a stray preview role is ignored.
    for (const simulatedRole of [undefined, null, "managing_partner", "lawyer"] as const) {
      const d = getEntityGuardDecision({ scope: "firm", pathname: path, isAdmin: false, firmRole: "lawyer", simulatedRole });
      assert.equal(d.allowed, false, `${path} ${String(simulatedRole)}`);
      assert.equal(d.role, "lawyer");
    }
    // A real managing partner keeps his pages, whatever is handed in.
    assert.equal(getEntityGuardDecision({ scope: "firm", pathname: path, isAdmin: false, firmRole: "managing_partner", simulatedRole: "lawyer" }).allowed, true, path);
    // No firm role known: denied (S4), a preview role does not stand in for it.
    assert.equal(getEntityGuardDecision({ scope: "firm", pathname: path, isAdmin: false, firmRole: null, simulatedRole: "managing_partner" }).allowed, false, path);
  }
  // Business: the company role, as before (employee is the default).
  assert.equal(getEntityGuardDecision({ scope: "business", pathname: "/dashboard/business/wallet", isAdmin: false, businessRole: "employee" }).allowed, false);
  assert.equal(getEntityGuardDecision({ scope: "business", pathname: "/dashboard/business/wallet", isAdmin: false, businessRole: "owner" }).allowed, true);
  assert.equal(getEntityGuardDecision({ scope: "business", pathname: "/dashboard/business/wallet", isAdmin: false }).allowed, false);
});

// Review Focus 1 — the preview copies the server; the server is not changed.
// GET /api/v1/firm/fee-statements answers 403 to a real member (role lawyer):
// resolveCallerFirm gives { isOwner: false, role: "lawyer" }, and the route's
// own gate refuses before the SQL gate or any read.
test("l26 T5 regression pin: a real firm member (lawyer) gets 403 from /api/v1/firm/fee-statements", () => {
  assert.equal(canReadFirmStatements({ isOwner: false, role: "lawyer" }), false);
  const route = readFileSync(new URL("../app/api/v1/firm/fee-statements/route.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(route, /if \(!canReadFirmStatements\(firm\)\) \{\n\s*return NextResponse\.json\(\{ error: FORBIDDEN_AR \}, \{ status: 403, headers: NO_STORE \}\);/);
  assert.ok(route.indexOf("canReadFirmStatements(firm)") < route.indexOf('supabase.rpc("firm_fee_statement_reader"'), "the 403 comes before the SQL gate");
  // …and the page the preview now refuses is the page the member's API refuses.
  assert.equal(getFirmRouteDecision("/dashboard/firm/fees", "lawyer").allowed, false);
});

// Owner v10 (19 Dec 2026), R30 Q15: «لا يرى المالية ولا الأتعاب ولا التقييمات».
test("R30 Q15: the office's administrative manager opens no finance, fees, wallet or reviews page by its address", () => {
  const closed = [
    "/dashboard/firm/finance", "/dashboard/firm/finance/", "/dashboard/firm/finance?tab=expenses", "/dashboard/firm/finance/reports",
    "/dashboard/firm/finance/statement", "/dashboard/firm/fees", "/dashboard/firm/wallet", "/dashboard/firm/reviews",
  ];
  for (const path of closed) assert.equal(getFirmRouteDecision(path, "office_admin").allowed, false, path);
  // Nobody else loses or gains a page.
  for (const path of closed.slice(0, 7)) {
    for (const role of ["managing_partner", "partner", "finance_manager"] as const) assert.equal(getFirmRouteDecision(path, role).allowed, true, `${role} ${path}`);
    for (const role of ["senior_lawyer", "lawyer", "hr_manager", "legal_secretary", "trainee"] as const) assert.equal(getFirmRouteDecision(path, role).allowed, false, `${role} ${path}`);
  }
  for (const role of ["managing_partner", "partner"] as const) assert.equal(getFirmRouteDecision("/dashboard/firm/reviews", role).allowed, true, role);
  // His own pages stay.
  for (const path of ["/dashboard/firm/clients", "/dashboard/firm/consultations", "/dashboard/firm/team", "/dashboard/firm/client-portal", "/dashboard/firm/branding", "/dashboard/firm/activity"]) {
    assert.equal(getFirmRouteDecision(path, "office_admin").allowed, true, path);
  }
});
