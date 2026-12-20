/**
 * R9-1 (review of the 2026-12-10 fixes, A-39 edit half): moving a hearing to
 * another case (PATCH) moves it to that case's firm by the POST rule, and its
 * assignee is bounded by that firm. Before, PATCH kept the old firm_id, so a
 * hearing moved onto firm B's case stayed readable by firm A and hidden from B.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const src = readFileSync(join(import.meta.dirname, "route.ts"), "utf8");
const patch = src.slice(src.indexOf("export async function PATCH"));

test("R9-1: a moved hearing takes the new case's firm (POST's rule); unlinked, it keeps the space it had", () => {
  assert.match(src, /import \{ readOwnFirmId, resolveCaseRowFirmId \} from "@\/app\/api\/v1\/cases\/\[id\]\/notes\/_resolveFirmVisibility";/);
  assert.match(patch, /const rowFirm = await resolveCaseRowFirmId\(supabase, user\.id, linked\.firmId\);/);
  assert.match(patch, /if \("error" in rowFirm\) return NextResponse\.json\(\{ error: rowFirm\.error \}, \{ status: rowFirm\.status \}\);/);
  // owner v10 (19 Dec 2026), R30 Q17: no firm is read for an unlinked one …
  assert.match(patch, /let nextFirmId: string \| null = current\.firm_id \?\? null;/);
  assert.equal((patch.match(/nextFirmId = /g) ?? []).length, 1);
  // … and an office hearing is not moved onto a case outside the office
  assert.match(patch, /if \(current\.firm_id && !linked\.firmId\) \{[\s\S]{0,260}if \(own\.firmId !== current\.firm_id\) return NextResponse\.json\(\{ error: HEARING_PRIVATE_CASE_AR \}, \{ status: 400 \}\);/);
  // only when the case really changes (planHearingChange sets caseRequestId only then)
  assert.match(patch, /if \(change\.caseRequestId !== undefined\) \{/);
});

test("R9-1: the firm is written only when it moved, and the assignee is checked against the NEW firm", () => {
  assert.match(patch, /\.\.\.\(firmMoved \? \{ firm_id: nextFirmId \} : \{\}\)/);
  assert.match(patch, /assigneeId: assigneeField, ownerId: user\.id, firmId: nextFirmId,/);
  assert.doesNotMatch(patch, /ownerId: user\.id, firmId: current\.firm_id/);
  // an assignee kept across the move must be on the new firm's roster
  assert.match(patch, /\} else if \(firmMoved && current\.assignee_user_id\) \{/);
  assert.match(patch, /assigneeId: current\.assignee_user_id, ownerId: user\.id, firmId: nextFirmId/);
  // order: case + firm resolved → assignee → update
  const firm = patch.indexOf("resolveCaseRowFirmId(supabase");
  const assignee = patch.indexOf("await parseHearingAssignee(");
  const update = patch.indexOf(".update({");
  assert.ok(firm > 0 && firm < assignee && assignee < update, "firm → assignee → update");
});

test("R9-1: the case is resolved once, before the update; B-05's firm-role check is untouched", () => {
  assert.equal((patch.match(/await resolveOwnCase\(/g) ?? []).length, 1);
  assert.match(patch, /const firmRoleRefusal = await firmCourtWriteRefusal\(supabase, user\.id, auth\.userType, currentFirmId\);\s*if \(firmRoleRefusal\) return firmRoleRefusal;/);
});
