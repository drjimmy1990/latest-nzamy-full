/**
 * Profile audit 2026-12-10, A-35: a solo lawyer is not offered «كل المكتب»
 * (case notes) or «للمكتب» (client notes) — the server refuses both.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FIRM_SCOPE_SOLO_REASON_AR, firmScopeUnavailableReason } from "./noteScopeRules.ts";

test("A-35: blocked only for a known solo account", () => {
  assert.equal(firmScopeUnavailableReason({ userType: "lawyer", membershipState: "ok", hasFirmMembership: false }), FIRM_SCOPE_SOLO_REASON_AR);
  assert.equal(firmScopeUnavailableReason({ userType: "lawyer", membershipState: "ok", hasFirmMembership: true }), null);
  assert.equal(firmScopeUnavailableReason({ userType: "lawyer", membershipState: "degraded", hasFirmMembership: false }), null, "an undercount does not hide it");
  assert.equal(firmScopeUnavailableReason({ userType: "lawyer", membershipState: undefined, hasFirmMembership: false }), null);
  assert.equal(firmScopeUnavailableReason({ userType: "firm", membershipState: "ok", hasFirmMembership: false }), null, "the office account itself");
});

test("A-35: the case-note picker and the client-note toggle use the rule", () => {
  const picker = readFileSync(join(import.meta.dirname, "NoteScope.tsx"), "utf8");
  assert.match(picker, /const firmReason = firmScopeUnavailableReason\(\{/);
  assert.match(picker, /\{ scope: "firm", icon: Buildings, reason: firmReason \}/);
  const client = readFileSync(join(process.cwd(), "src/app/dashboard/lawyer/clients/[id]/page.tsx"), "utf8");
  assert.match(client, /const firmNoteReason = firmScopeUnavailableReason\(\{/);
  assert.match(client, /disabled=\{firmNoteReason !== null\}/);
});
