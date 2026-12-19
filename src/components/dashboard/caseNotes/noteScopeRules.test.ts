/**
 * Profile audit 2026-12-10, A-35: a solo lawyer is not offered «كل المكتب»
 * (case notes) or «للمكتب» (client notes) — the server refuses both.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FIRM_SCOPE_SOLO_REASON_AR, firmScopeUnavailableReason, isPrivateParent } from "./noteScopeRules.ts";

test("A-35: blocked only for a known solo account", () => {
  assert.equal(firmScopeUnavailableReason({ userType: "lawyer", membershipState: "ok", hasFirmMembership: false }), FIRM_SCOPE_SOLO_REASON_AR);
  assert.equal(firmScopeUnavailableReason({ userType: "lawyer", membershipState: "ok", hasFirmMembership: true }), null);
  assert.equal(firmScopeUnavailableReason({ userType: "lawyer", membershipState: "degraded", hasFirmMembership: false }), null, "an undercount does not hide it");
  assert.equal(firmScopeUnavailableReason({ userType: "lawyer", membershipState: undefined, hasFirmMembership: false }), null);
  assert.equal(firmScopeUnavailableReason({ userType: "firm", membershipState: "ok", hasFirmMembership: false }), null, "the office account itself");
});

// Owner v10 (19 Dec 2026), R30 Q17.
test("a case or a card with no firm is private; unknown is not", () => {
  assert.equal(isPrivateParent("lawyer", null), true);
  assert.equal(isPrivateParent("lawyer", "f"), false);
  assert.equal(isPrivateParent("lawyer", undefined), false, "still loading, or no parent");
  assert.equal(isPrivateParent("firm", null), false, "the firm account has one space");
});

test("the note pickers do not offer the office on a private case or card", () => {
  const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8").replace(/\r\n/g, "\n");
  const picker = src("src/components/dashboard/caseNotes/NoteScope.tsx");
  assert.match(picker, /const privateCase = isPrivateParent\(user\.userType, team \? team\.firmId : undefined\);/);
  assert.match(picker, /options\.filter\(\(\{ scope \}\) => scope === "private" \|\| !privateCase\)/);
  const client = src("src/app/dashboard/lawyer/clients/[id]/page.tsx");
  assert.match(client, /const privateCard = isPrivateParent\(sessionUser\.userType, client\?\.firmId\);/);
  assert.match(client, /\{!privateCard && <button type="button" onClick=\{\(\) => setNoteVisibility\("firm"\)\}/);
  const wall = src("src/components/dashboard/notes/NoteEditorModal.tsx");
  assert.match(wall, /getCaseTeam\(caseId\)/);
  assert.match(wall, /NOTE_VISIBILITIES\.filter\(\(v\) => v === "private" \|\| !privateCase\)/);
  assert.match(wall, /const scope: NoteVisibility = privateCase \? "private" : visibility;/);
  assert.match(wall, /pinned, visibility: scope, caseRequestId/);
});

test("A-35: the case-note picker and the client-note toggle use the rule", () => {
  const picker = readFileSync(join(import.meta.dirname, "NoteScope.tsx"), "utf8");
  assert.match(picker, /const firmReason = firmScopeUnavailableReason\(\{/);
  assert.match(picker, /\{ scope: "firm", icon: Buildings, reason: firmReason \}/);
  const client = readFileSync(join(process.cwd(), "src/app/dashboard/lawyer/clients/[id]/page.tsx"), "utf8");
  assert.match(client, /const firmNoteReason = firmScopeUnavailableReason\(\{/);
  assert.match(client, /disabled=\{firmNoteReason !== null\}/);
});
