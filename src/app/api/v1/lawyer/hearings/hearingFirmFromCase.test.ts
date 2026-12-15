/**
 * A-39 (profile audit 2026-12-10), hearings half: a hearing on a case carries
 * the CASE's firm (resolveCaseRowFirmId — the rule case stages and deadlines
 * follow), never the caller's first active membership. A hearing with no case,
 * and the assignees picker, keep the caller's own firm (readCallerHearingFirmId).
 * A failed read refuses the write (500, Arabic); no firm is guessed.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(import.meta.dirname, p), "utf8");
const post = (() => {
  const src = read("route.ts");
  return src.slice(src.indexOf("export async function POST"));
})();
const shared = read("_shared.ts");

test("A-39: the case link read also returns the case's firm", () => {
  const fn = shared.slice(shared.indexOf("export async function resolveOwnCase"), shared.indexOf("// ─── N01-18"));
  assert.match(fn, /\.select\("id, title, firm_id"\)/);
  assert.match(fn, /firmId: row\.firm_id \?\? null/);
  // still the caller's own work only
  assert.match(fn, /\.or\(ownRequestsOrFilter\(/);
});

test("A-39: POST stamps the case's firm on a linked hearing, the caller's own on a case-less one", () => {
  assert.match(read("route.ts"), /import \{ resolveCaseRowFirmId \} from "@\/app\/api\/v1\/cases\/\[id\]\/notes\/_resolveFirmVisibility";/);
  assert.match(post, /const rowFirm = await resolveCaseRowFirmId\(supabase, user\.id, linked\.firmId\);/);
  assert.match(post, /if \("error" in rowFirm\) return NextResponse\.json\(\{ error: rowFirm\.error \}, \{ status: rowFirm\.status \}\);/);
  // the first-membership read only when no case is linked
  assert.equal((post.match(/readCallerHearingFirmId\(/g) ?? []).length, 1);
  const caseLess = post.slice(post.indexOf("} else {", post.indexOf("resolveCaseRowFirmId(supabase")));
  assert.match(caseLess.slice(0, 400), /firmId = await readCallerHearingFirmId\(supabase, user\.id\);/);
  // the case is resolved before the firm, and the firm before the assignee
  const link = post.indexOf("await resolveOwnCase(");
  const firm = post.indexOf("resolveCaseRowFirmId(supabase");
  const assignee = post.indexOf("await parseHearingAssignee(");
  assert.ok(link > 0 && link < firm && firm < assignee, "case → firm → assignee");
  // the row and its activity carry that firm
  assert.match(post, /firm_id: firmId,/);
  assert.match(post, /firmId,\s*\n\s*actorUserId: user\.id,/);
});

test("A-39: readCallerHearingFirmId itself is unchanged (HIGH: three callers)", () => {
  const fn = shared.slice(shared.indexOf("export async function readCallerHearingFirmId"), shared.indexOf("export async function readHearingAssignableIds"));
  assert.match(fn, /\.eq\("status", "active"\)\s*\.limit\(1\)\s*\.maybeSingle\(\);/);
  assert.match(fn, /return \(data\?\.firm_id as string \| undefined\) \?\? null;/);
  const assignees = read("assignees/route.ts");
  assert.match(assignees, /resolveOwnCase\(supabase, user\.id, caseId\)/);
  assert.match(assignees, /resolveCaseRowFirmId\(supabase, user\.id, linked\.firmId\)/);
  assert.match(assignees, /firmId = scope\.firmId;\s*\} else \{\s*firmId = await readCallerHearingFirmId\(supabase, user\.id\);/);
});

test("A-39 / B-05: the firm-role check still runs before the POST writes", () => {
  assert.match(post, /const firmRoleRefusal = await firmCourtWriteRefusal\(supabase, user\.id, auth\.userType\);\s*if \(firmRoleRefusal\) return firmRoleRefusal;/);
  assert.ok(post.indexOf("firmCourtWriteRefusal") < post.indexOf("resolveCaseRowFirmId(supabase"));
});
