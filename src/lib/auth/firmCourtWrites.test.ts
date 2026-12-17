/**
 * B-05 (profile audit 2026-12-10): a firm member whose role does not open
 * «جلسات المكتب» (/dashboard/firm/hearings) adds no hearing, litigation stage
 * or statutory deadline — on the case page and in the three POST routes.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { firmCourtWriteDecision, firmRoleMayWriteCourtRows, rolesForWork, FIRM_COURT_WRITE_REFUSED_AR } from "./firmCourtWrites.ts";

const SRC = join(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(join(SRC, p), "utf8");

test("the roles follow the firm hearings page rule", () => {
  for (const r of ["managing_partner", "partner", "senior_lawyer", "lawyer", "trainee", "legal_secretary"]) {
    assert.equal(firmRoleMayWriteCourtRows(r), true, r);
  }
  for (const r of ["legal_consultant", "in_house_counsel", "external_of_counsel", "compliance_manager", "office_admin", "hr_manager", "made_up"]) {
    assert.equal(firmRoleMayWriteCourtRows(r), false, r);
  }
  assert.equal(firmRoleMayWriteCourtRows(""), false, "an unreadable role refuses");
  assert.equal(firmRoleMayWriteCourtRows(null), true, "no firm role: not a firm member");
  assert.equal(firmRoleMayWriteCourtRows(undefined), true);
});

test("the route decision: admin, no membership, refused role, unreadable", () => {
  assert.equal(firmCourtWriteDecision({ isAdmin: true, memberRoles: ["legal_consultant"] }), "allow");
  assert.equal(firmCourtWriteDecision({ isAdmin: false, memberRoles: [] }), "allow", "a solo lawyer");
  assert.equal(firmCourtWriteDecision({ isAdmin: false, memberRoles: ["lawyer"] }), "allow");
  assert.equal(firmCourtWriteDecision({ isAdmin: false, memberRoles: ["compliance_manager"] }), "refuse");
  assert.equal(firmCourtWriteDecision({ isAdmin: false, memberRoles: ["lawyer", "in_house_counsel"] }), "refuse", "any refused role refuses");
  assert.equal(firmCourtWriteDecision({ isAdmin: false, memberRoles: null }), "unavailable", "a failed read never allows");
  assert.match(FIRM_COURT_WRITE_REFUSED_AR, /دورك في المكتب/);
});

test("owner v9, rule ح٢٣: the firm role rules the firm's own cases; a case outside the firm follows the member himself", () => {
  const inFirm = [{ role: "external_of_counsel", firmId: "A" }];
  assert.deepEqual(rolesForWork(inFirm, "A"), ["external_of_counsel"], "a case of his firm");
  assert.deepEqual(rolesForWork(inFirm, null), [], "his own case, in no firm");
  assert.deepEqual(rolesForWork(inFirm, undefined), ["external_of_counsel"], "a row on no case is his firm's");
  const two = [{ role: "external_of_counsel", firmId: "A" }, { role: "lawyer", firmId: "B" }];
  assert.deepEqual(rolesForWork(two, "B"), ["lawyer"], "the other firm's role does not follow him");
  assert.equal(rolesForWork(null, null), null, "unreadable memberships stay unreadable");
  assert.equal(firmCourtWriteDecision({ isAdmin: false, memberRoles: rolesForWork(inFirm, null) }), "allow");
  assert.equal(firmCourtWriteDecision({ isAdmin: false, memberRoles: rolesForWork(inFirm, "A") }), "refuse");
  assert.equal(firmCourtWriteDecision({ isAdmin: false, memberRoles: rolesForWork(null, null) }), "unavailable");
});

test("the three POST routes call the check after the case-worker gate, about the case the row is for", () => {
  for (const p of [
    "app/api/v1/lawyer/hearings/route.ts",
    "app/api/v1/lawyer/case-stages/[caseId]/route.ts",
    "app/api/v1/lawyer/deadlines/route.ts",
  ]) {
    const src = read(p);
    const post = src.slice(src.indexOf("export async function POST"));
    assert.match(post, /const firmRoleRefusal = await firmCourtWriteRefusal\(supabase, user\.id, auth\.userType, \w+(\.\w+)?\);\s*if \(firmRoleRefusal\) return firmRoleRefusal;/, p);
    assert.ok(post.indexOf("firmCourtWriteRefusal") < post.indexOf(".insert("), `${p}: before the write`);
    assert.ok(post.indexOf("assertCaseWorker") < post.indexOf("firmCourtWriteRefusal"), `${p}: after assertCaseWorker`);
  }
});

test("both case pages hide the court writes for a refused firm role", () => {
  const lawyer = read("app/dashboard/lawyer/cases/[id]/page.tsx");
  assert.match(lawyer, /const courtWritesAllowed = courtToolsAllowed && firmRoleCourtOk;/);
  assert.match(lawyer, /firmRoleMayWriteCourtRows\(caseFirmId && user\.affiliation\?\.entityType === "firm" \? user\.affiliation\.role : null\)/);
  const firm = read("app/dashboard/firm/cases/[id]/page.tsx");
  assert.match(firm, /const courtWritesAllowed = !user\.loading && user\.practiceKind !== "consultant"\s*&& \(user\.userType === "admin" \|\| firmRoleMayWriteCourtRows\(firmRole\)\);/);
  for (const label of ["إضافة جلسة", "إضافة درجة", "إضافة مهلة"]) {
    const at = firm.indexOf(label);
    assert.ok(at > 0, label);
    assert.match(firm.slice(Math.max(0, at - 1500), at), /courtWritesAllowed/, `firm page: «${label}» sits under courtWritesAllowed`);
  }
});
