import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { libraryMenuAccess } from "./library/libraryFullAccess.ts";
import { staffCan } from "./auth/staffRoles.ts";
import { buildWebhookPayload } from "./n8n/payload.ts";
import { FROZEN_HELD_ACCOUNT_AR, FROZEN_HELD_ACCOUNT_EN } from "./auth/accountFreeze.ts";
import { clientSeesCaseFiles, caseClientIsCompany } from "../app/dashboard/lawyer/cases/[id]/_caseHeaderFacts.ts";
import { specialtyChoices } from "../app/register/provider/stableOptions.ts";

const read = (path: string) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("government settings and role summary use the same confirmed identity", () => {
  for (const file of ["hooks/useSettingsTabs.ts", "components/tabs/RoleScopeTab.tsx"]) {
    const src = read("app/settings/" + file);
    assert.match(src, /useGovernmentMenuIdentity\(user\)/);
    assert.match(src, /getSettingsRolePolicy\(user, \{ role: verifiedRole, isOwner \}\)/);
  }
});

test("missing or failed library decisions cannot open menu shortcuts", () => {
  for (const body of [null, {}, [], { accountLocked: 0 }, { accountLocked: "false" }]) {
    assert.equal(libraryMenuAccess(true, body).locked, true);
  }
  assert.equal(libraryMenuAccess(false, { accountLocked: false }).locked, true);
  assert.deepEqual(libraryMenuAccess(true, { accountLocked: false }), { locked: false, message: null });
  assert.deepEqual(libraryMenuAccess(true, { accountLocked: true, accountLockMessage: "رسالة" }), { locked: true, message: "رسالة" });
  assert.match(read("app/api/v1/library/access/route.ts"), /status: 503, headers: NO_STORE/);
  assert.match(read("lib/library/useLibraryFullAccess.ts"), /catch\(\(\) => libraryMenuAccess\(false, null\)\)/);
});

test("view-as requires both test account opt-in and staff permission", () => {
  for (const role of [null, undefined, "auditor", "marketing", "partner_ops", "operations"] as const) {
    assert.equal(staffCan(role, "users.view_as"), false);
  }
  assert.ok(staffCan("super_admin", "users.view_as"));
  assert.match(read("app/dashboard/admin/users/[id]/page.tsx"), /U\.view_as_allowed === true && staffCan\(staffAccess, "users.view_as"\)/);
});

test("profile edit offers the registration specialties and preserves prior entries", () => {
  const choices = specialtyChoices(["عمالي", "تخصص سابق"]);
  assert.equal(choices.filter(c => c.value === "عمالي").length, 1);
  assert.ok(choices.some(c => c.value === "تخصص سابق"));
  assert.match(read("app/dashboard/lawyer/profile/edit/page.tsx"), /specialtyChoices\(selectedSpecialties\)/);
  assert.match(FROZEN_HELD_ACCOUNT_AR, /رقم الترخيص/);
  assert.match(FROZEN_HELD_ACCOUNT_EN, /licence number/);
});

test("a colleague on a converted walk-in case is not told an external client sees the upload", () => {
  const other = { requesterUserId: "booking-lawyer", viewerId: "colleague", requesterRole: null, caseFirmId: "office" };
  assert.equal(clientSeesCaseFiles({ ...other, walkInConsultation: true }), false);
  assert.equal(clientSeesCaseFiles({ ...other, requesterRole: "individual", walkInConsultation: false }), true);
  assert.match(read("app/api/v1/lawyer/consultations/[id]/convert/route.ts"), /walkInConsultation: !row.requester_user_id \|\| isWalkInConsultation/);
  assert.match(read("app/dashboard/lawyer/cases/[id]/page.tsx"), /unconfirmedConversion \? "تحقّق/);
});

test("a company card overrides the professional who created the case; collection note follows billed VAT", () => {
  assert.ok(caseClientIsCompany("lawyer", "company"));
  assert.equal(caseClientIsCompany("lawyer", "individual"), false);
  const modal = read("app/dashboard/lawyer/_components/AddCaseModal.tsx");
  assert.match(modal, /clientCards\.find\(card => card\.id === selectedClientId\)\?\.clientType/);
  assert.match(modal, /clientType: caseClientType/);
  assert.match(read("app/dashboard/lawyer/finance/page.tsx"), /vatIncluded > 0 && " تشمل المبالغ ضريبة/);
});

test("personal summaries and internal notes never travel with a service event; the stored object remains intact", () => {
  for (const receiver of ["lawyer", "firm", "ai_workspace", "admin", null]) {
    const metadata = Object.freeze({ ai_context: { summary: "PRIVATE_SUMMARY" }, internalNotes: "PRIVATE_NOTES", service: "memo", other: 12 });
    const payload = buildWebhookPayload({
      event: "service_request.status_changed", timestamp: "2026-12-16T00:00:00Z",
      request: { id: "case", receiver, metadata },
    });
    assert.doesNotMatch(JSON.stringify(payload), /ai_context|PRIVATE_SUMMARY|internalNotes|PRIVATE_NOTES/);
    assert.deepEqual(payload.data.metadata, receiver === "ai_workspace" ? { service: "memo" } : { service: "memo", other: 12 });
    assert.equal(metadata.ai_context.summary, "PRIVATE_SUMMARY");
  }
});
