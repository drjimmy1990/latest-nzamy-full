import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  FIRM_TEAM_VIEW_ROLES,
  FIRM_SENIOR_ROLES,
  FIRM_SENIOR_ROLE_AR,
  FIRM_MANAGING_PARTNER_OWNER_ONLY_AR,
  FIRM_OWN_ROLE_AR,
  teamMemberWriteRefusal,
  teamRoleChoices,
  teamRowAccess,
} from "./firmMembershipAccess.ts";

test("only firm leadership roles may read the whole team and workload", () => {
  assert.deepEqual(
    [...FIRM_TEAM_VIEW_ROLES].sort(),
    ["hr_manager", "managing_partner", "office_admin"],
  );

  for (const role of ["lawyer", "trainee", "secretary", "accountant", "consultant"]) {
    assert.equal(FIRM_TEAM_VIEW_ROLES.has(role), false, role);
  }
});

// B-07: the team page offers only what the server and the database accept.
const ROLES = [
  "managing_partner", "partner", "senior_lawyer", "lawyer", "trainee",
  "legal_secretary", "office_admin", "finance_manager", "hr_manager",
  "compliance_manager", "external_of_counsel", "legal_consultant", "in_house_counsel",
] as const;
const owner = { isOwner: true, role: "managing_partner" };
const mp = { isOwner: false, role: "managing_partner" };
const hr = { isOwner: false, role: "hr_manager" };
const plain = { isOwner: false, role: "office_admin" };

test("B-07: the senior roles are the database guard's list (20261206_70)", () => {
  assert.deepEqual([...FIRM_SENIOR_ROLES].sort(), ["finance_manager", "hr_manager", "partner"]);
  const sql = readFileSync(new URL("../../../supabase/migrations/20261206_70_roles_office_plan.sql", import.meta.url), "utf8");
  assert.match(sql, /v_senior constant text\[\] := array\['partner', 'finance_manager', 'hr_manager'\];/);
});

test("B-07: teamMemberWriteRefusal = teamWriteRefusal + the senior-role rule", () => {
  // the owner and the managing partner touch senior roles
  assert.equal(teamMemberWriteRefusal({ caller: owner, callerUserId: "o", target: { userId: "x", role: "partner" }, newRole: "lawyer" }), null);
  assert.equal(teamMemberWriteRefusal({ caller: mp, callerUserId: "m", target: { userId: "x", role: "lawyer" }, newRole: "finance_manager" }), null);
  // an HR manager does not grant, change or remove them
  assert.equal(teamMemberWriteRefusal({ caller: hr, callerUserId: "h", target: null, newRole: "partner" }), FIRM_SENIOR_ROLE_AR);
  assert.equal(teamMemberWriteRefusal({ caller: hr, callerUserId: "h", target: { userId: "x", role: "finance_manager" } }), FIRM_SENIOR_ROLE_AR);
  assert.equal(teamMemberWriteRefusal({ caller: hr, callerUserId: "h", target: { userId: "x", role: "lawyer" }, newRole: "hr_manager" }), FIRM_SENIOR_ROLE_AR);
  assert.equal(teamMemberWriteRefusal({ caller: hr, callerUserId: "h", target: { userId: "x", role: "lawyer" }, newRole: "trainee" }), null);
  // teamWriteRefusal's own answers come first
  assert.equal(teamMemberWriteRefusal({ caller: hr, callerUserId: "h", target: { userId: "h", role: "hr_manager" } }), FIRM_OWN_ROLE_AR);
  assert.equal(teamMemberWriteRefusal({ caller: mp, callerUserId: "m", target: { userId: "y", role: "managing_partner" } }), FIRM_MANAGING_PARTNER_OWNER_ONLY_AR);
  assert.notEqual(teamMemberWriteRefusal({ caller: plain, callerUserId: "p", target: null, newRole: "lawyer" }), null);
});

test("B-07: the role menus list only the roles the caller may give", () => {
  assert.deepEqual(teamRoleChoices({ caller: owner, callerUserId: "o", target: null, roles: ROLES }), [...ROLES]);
  assert.deepEqual(teamRoleChoices({ caller: mp, callerUserId: "m", target: null, roles: ROLES }), ROLES.filter((r) => r !== "managing_partner"));
  assert.deepEqual(
    teamRoleChoices({ caller: hr, callerUserId: "h", target: null, roles: ROLES }),
    ROLES.filter((r) => !["managing_partner", "partner", "finance_manager", "hr_manager"].includes(r)),
  );
  assert.deepEqual(teamRoleChoices({ caller: plain, callerUserId: "p", target: null, roles: ROLES }), []);
});

test("B-07: a roster row shows controls only when the server accepts a write on it", () => {
  const row = (userId: string, role: (typeof ROLES)[number]) => ({ userId, role });
  // owner: every non-owner row, every role
  assert.deepEqual(teamRowAccess({ caller: owner, callerUserId: "o", target: row("x", "managing_partner"), roles: ROLES }), { editable: true, roleChoices: [...ROLES] });
  // managing partner: not another managing partner, not his own row; no MP grant
  assert.equal(teamRowAccess({ caller: mp, callerUserId: "m", target: row("y", "managing_partner"), roles: ROLES }).editable, false);
  assert.equal(teamRowAccess({ caller: mp, callerUserId: "m", target: row("m", "managing_partner"), roles: ROLES }).editable, false);
  const mpOnLawyer = teamRowAccess({ caller: mp, callerUserId: "m", target: row("x", "lawyer"), roles: ROLES });
  assert.equal(mpOnLawyer.editable, true);
  assert.ok(!mpOnLawyer.roleChoices.includes("managing_partner"));
  assert.ok(mpOnLawyer.roleChoices.includes("partner"));
  // HR: not a senior row, not his own row; no senior grant
  assert.equal(teamRowAccess({ caller: hr, callerUserId: "h", target: row("x", "partner"), roles: ROLES }).editable, false);
  assert.equal(teamRowAccess({ caller: hr, callerUserId: "h", target: row("h", "hr_manager"), roles: ROLES }).editable, false);
  const hrOnTrainee = teamRowAccess({ caller: hr, callerUserId: "h", target: row("x", "trainee"), roles: ROLES });
  assert.equal(hrOnTrainee.editable, true);
  for (const r of ["managing_partner", "partner", "finance_manager", "hr_manager"]) {
    assert.ok(!hrOnTrainee.roleChoices.includes(r as (typeof ROLES)[number]), r);
  }
  // unknown caller or unknown own id (a non-owner): no controls
  assert.deepEqual(teamRowAccess({ caller: null, callerUserId: "x", target: row("y", "lawyer"), roles: ROLES }), { editable: false, roleChoices: [] });
  assert.equal(teamRowAccess({ caller: hr, callerUserId: undefined, target: row("y", "lawyer"), roles: ROLES }).editable, false);
});

test("B-07: the team page draws its menus and row controls from these helpers", () => {
  const page = readFileSync(new URL("../../app/dashboard/firm/team/page.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(page, /teamRowAccess\(\{/);
  assert.match(page, /teamRoleChoices\(\{/);
  // every write control in the card sits behind the row's own answer
  assert.doesNotMatch(page, /\{canManage && !m\.isOwner/);
  assert.match(page, /\{access\.editable && !m\.isOwner && m\.status === "invited" && \(/);
  assert.match(page, /\{access\.editable && !m\.isOwner && m\.status !== "invited" && m\.status !== "removed" && \(/);
  assert.match(page, /\{access\.roleChoices\.map\(/);
  // the add-member form offers the caller's own list, not all 13 roles
  assert.match(page, /\{roleOptions\.map\(o => \(/);
  assert.equal((page.match(/\{ROLE_OPTIONS\.map\(/g) ?? []).length, 0);
});
