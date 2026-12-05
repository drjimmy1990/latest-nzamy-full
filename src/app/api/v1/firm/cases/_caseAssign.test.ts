/**
 * N03-40 — the case-assignment route's role sets and its wiring.
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/api/v1/firm/cases/_caseAssign.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FIRM_CASE_ASSIGN_ROLES, FIRM_CASE_ASSIGNEE_ROLES, NO_FIRM_ASSIGNMENT } from "./_caseAssign.ts";
import { FIRM_ROUTE_RULES } from "../../../../../constants/entityRouteAccess.ts";

const route = readFileSync(new URL("./[id]/assign/route.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const dialog = readFileSync(new URL("../../../../dashboard/firm/cases/_AssignCaseDialog.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const service = readFileSync(new URL("../../../../../lib/services/firmCaseAssignService.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");

// ── Batch l26: an account with no firm reads «nothing to assign», not an error ──
test("GET with no firm: the answer is exactly «no_firm», nothing assignable", () => {
  assert.deepEqual({ ...NO_FIRM_ASSIGNMENT }, { assignee: null, canAssign: false, assignable: false, reason: "no_firm" });
  assert.ok(Object.isFrozen(NO_FIRM_ASSIGNMENT));
});

test("the route: GET answers no-firm with 200 NO_FIRM_ASSIGNMENT; POST still refuses with 404", () => {
  const getBody = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function POST"));
  const postBody = route.slice(route.indexOf("export async function POST"));
  assert.ok(getBody.length > 0 && postBody.length > 0, "both handlers are found");
  // negative control (noted): drop the `"noFirm" in ctx` branch from GET → red.
  assert.match(getBody, /if \("error" in ctx\) return "noFirm" in ctx \? NextResponse\.json\(NO_FIRM_ASSIGNMENT\) : ctx\.error;/);
  assert.doesNotMatch(getBody, /NextResponse\.json\(NO_FIRM_ASSIGNMENT, \{ status/, "a plain 200");
  // POST: the same 404 as before — no firm, no write.
  assert.match(postBody, /if \("error" in ctx\) return ctx\.error;/);
  assert.doesNotMatch(postBody, /NO_FIRM_ASSIGNMENT|noFirm/);
  assert.match(route, /if \(!callerFirm\) return \{ noFirm: true as const, error: NextResponse\.json\(\{ error: "لا يوجد مكتب مرتبط بهذا الحساب\." \}, \{ status: 404 \}\) \};/);
});

test("the screens: no-firm never shows «غير مُسندة بعد» nor the raw code", () => {
  assert.match(service, /export const FIRM_ASSIGN_NO_FIRM = "no_firm";/);
  assert.match(service, /export function firmAssignReasonAr\(/);
  assert.match(service, /options: Array\.isArray\(d\.options\) \? d\.options : \[\]/, "a missing options list is an empty one");
  // the case page's strip is hidden for an account with no firm
  assert.match(dialog, /if \(state === "ready" && data\?\.reason === FIRM_ASSIGN_NO_FIRM\) return null;/);
  // the dialog words the reason, never prints the code
  assert.doesNotMatch(dialog, /\{data\.reason\}/);
  assert.equal((dialog.match(/\{firmAssignReasonAr\(data\.reason\)\}/g) ?? []).length, 3);
});

test("the «إسناد» dialog with no firm: only the reason — no «المحامي المسؤول الآن» line, no controls", () => {
  // negative control (noted): drop the `data.reason === FIRM_ASSIGN_NO_FIRM ?` branch → red
  // (the dialog would print «المحامي المسؤول الآن: غير مُسندة بعد» over a case that may be assigned).
  const start = dialog.indexOf("export default function AssignCaseDialog");
  const end = dialog.indexOf("export function CaseAssigneePanel");
  const body = dialog.slice(start, end);
  assert.ok(start >= 0 && end > start && body.length > 0, "the dialog is found");
  assert.match(body,
    /\{state === "ready" && data && \(\s*data\.reason === FIRM_ASSIGN_NO_FIRM \? \(\s*<p [^>]*>(?:(?!<\/p>)[\s\S])*\{firmAssignReasonAr\(data\.reason\)\}<\/p>\s*\) : \(\s*<>\s*<p [^>]*>\s*المحامي المسؤول الآن:/,
    "the no-firm answer renders the reason alone; the current-lawyer line is in the other branch");
  // the assignee line exists exactly once, so it cannot also sit outside that branch
  assert.equal((body.match(/المحامي المسؤول الآن:/g) ?? []).length, 1);
  // the select and the «إسناد» button need an assignable case and an assigning role — never true for no-firm
  assert.match(body, /\{state === "ready" && data\?\.assignable && data\.canAssign && data\.options\.length > 0 && \(/);
  assert.equal(NO_FIRM_ASSIGNMENT.assignable, false);
  assert.equal(NO_FIRM_ASSIGNMENT.canAssign, false);
});

test("who may assign = the «توزيع القضايا» route rule, exactly", () => {
  const rule = FIRM_ROUTE_RULES.find((r) => r.path === "/dashboard/firm/cases/assign");
  assert.ok(rule);
  assert.deepEqual([...FIRM_CASE_ASSIGN_ROLES].sort(), [...rule!.allowedRoles].sort());
});

test("a case never goes to an admin-only role", () => {
  for (const r of ["legal_secretary", "office_admin", "finance_manager", "hr_manager", "compliance_manager"]) {
    assert.ok(!FIRM_CASE_ASSIGNEE_ROLES.has(r), r);
  }
});

test("the route checks role, the case's firm and the member before a scoped service write", () => {
  assert.match(route, /FIRM_CASE_ASSIGN_ROLES\.has\(callerFirm\.role\)/);
  assert.match(route, /if \(row\.firm_id !== callerFirm\.id\)/);
  assert.match(route, /\.eq\("status", "active"\)/);
  assert.match(route, /\.update\(\{ assigned_to: target\.userId \}\)\s*\.eq\("id", row\.id\)\s*\.eq\("firm_id", callerFirm\.id\)/);
  // The case is read through the caller's own client (RLS) — not the service client.
  assert.match(route, /const \{ data: row, error: caseError \} = await supabase\s*\.from\("service_requests"\)/);
});
