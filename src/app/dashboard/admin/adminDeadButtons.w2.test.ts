/**
 * adminDeadButtons.w2.test.ts — no admin button that does nothing (profile
 * audit 2026-12-10, F-06, F-07, F-08, F-18).
 *
 * A control stays only when something real stands behind it. Where an API
 * exists the button calls it (the broadcast edit → PATCH
 * /api/v1/admin/broadcasts/[id]); where none exists the button is gone:
 *   - F-06 «مستخدم جديد» (no route creates an account from the console);
 *   - F-07 the overview tabs' ✓ ✗ 👁 on marketplace listings, «عرض ERP», and
 *     the library tab's «إضافة سجل جديد» ✓ ✗ 👁 ✏ (the library API only
 *     lists, toggles free access and deletes);
 *   - F-08 the CSV / export buttons of the audit log and the payments log;
 *   - F-18 the business page's two buttons that only printed a notice.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/admin/adminDeadButtons.w2.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { broadcastSaveRequest } from "./broadcasts/_broadcastSave.ts";

const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const read = (...p: string[]) => strip(readFileSync(join(import.meta.dirname, ...p), "utf8"));

/** Every <button …> opening tag of a file (an arrow `=>` inside an attribute is not its end). */
function buttonTags(code: string): string[] {
  return [...code.matchAll(/<(?:motion\.)?button\b(?:=>|[^>])*>/g)].map((m) => m[0]);
}

function assertEveryButtonActs(file: string, code: string) {
  for (const tag of buttonTags(code)) {
    assert.ok(/onClick=|type="submit"/.test(tag), `${file}: a button with no handler: ${tag.slice(0, 120)}`);
  }
}

test("F-06: the users page has no «مستخدم جديد» button", () => {
  const users = read("users", "page.tsx");
  assert.doesNotMatch(users, /مستخدم جديد/);
});

test("F-07: the marketplace and ERP tabs have no buttons without a handler", () => {
  const market = read("tabs", "MarketplaceTab.tsx");
  assertEveryButtonActs("MarketplaceTab", market);
  assert.doesNotMatch(market, /<Check size|<X size|<Eye size/);
  assert.doesNotMatch(market, /"إجراءات"/);
  const erp = read("tabs", "ERPTab.tsx");
  assertEveryButtonActs("ERPTab", erp);
  assert.doesNotMatch(erp, /عرض ERP/);
});

test("F-07: the library tab keeps its real controls and drops the dead ones", () => {
  const lib = read("tabs", "LibraryTab.tsx");
  assertEveryButtonActs("LibraryTab", lib);
  assert.doesNotMatch(lib, /إضافة سجل جديد/);
  assert.doesNotMatch(lib, /<Check size|<X size|<PencilSimple size|<Eye size/);
  // the free-access toggle and the delete stay (their APIs exist)
  assert.match(lib, /onClick=\{\(\) => handleToggleFree\(e\.id, e\.category\)\}/);
  assert.match(lib, /onClick=\{\(\) => handleDelete\(e\.id, e\.category\)\}/);
});

test("F-08: no export button that exports nothing", () => {
  const audit = read("audit-log", "page.tsx");
  assert.doesNotMatch(audit, /تصدير CSV|<Download size/);
  const payments = read("subscriptions", "payments", "page.tsx");
  assert.doesNotMatch(payments, /<DownloadSimple size|> تصدير/);
  assertEveryButtonActs("audit-log", audit);
  assertEveryButtonActs("payments", payments);
});

test("F-08: the broadcast pencil edits the draft through the existing PATCH route", () => {
  const page = read("broadcasts", "page.tsx");
  assertEveryButtonActs("broadcasts", page);
  assert.match(page, /onClick=\{\(\) => startEdit\(b\)\}/);
  // a sent message is never edited: the pencil sits behind the not-sent
  // check and startEdit refuses a sent row as well
  assert.match(page, /if \(b\.status === "مُرسل"\) return;/);
  const pencilAt = page.indexOf("startEdit(b)");
  const guardAt = page.lastIndexOf('b.status !== "مُرسل" && (', pencilAt);
  assert.ok(guardAt > -1 && pencilAt - guardAt < 600, "the pencil renders only for a message not yet sent");
  assert.match(page, /broadcastSaveRequest\(editingId, \{ title, body: form\.body, audience: form\.audience \}\)/);
  const route = readFileSync(join(import.meta.dirname, "..", "..", "api", "v1", "admin", "broadcasts", "[id]", "route.ts"), "utf8");
  assert.match(route, /export async function PATCH/);
  assert.match(route, /typeof body\.title === "string"/);
  assert.match(route, /typeof body\.audience === "string"/);
});

test("F-08: a new broadcast is POSTed as a draft; an edit PATCHes only its text and audience", () => {
  assert.deepEqual(broadcastSaveRequest(null, { title: "عنوان", body: "نص", audience: "all" }), {
    url: "/api/v1/admin/broadcasts",
    method: "POST",
    body: { title: "عنوان", body: "نص", audience: "all", status: "draft" },
  });
  assert.deepEqual(broadcastSaveRequest("b-1", { title: "عنوان", body: "نص", audience: "lawyer" }), {
    url: "/api/v1/admin/broadcasts/b-1",
    method: "PATCH",
    body: { title: "عنوان", body: "نص", audience: "lawyer" },
  });
  // the id is a path segment, never raw
  assert.equal(broadcastSaveRequest("a/b", { title: "x", body: "", audience: "all" }).url, "/api/v1/admin/broadcasts/a%2Fb");
});

test("F-18: the business page has no button that only prints a notice", () => {
  const business = read("business", "page.tsx");
  assert.doesNotMatch(business, /معاينة العقد|تثبيت واجهة محلية/);
  assertEveryButtonActs("business", business);
  for (const tag of buttonTags(business)) {
    assert.doesNotMatch(tag, /onClick=\{\(\) => setToast\(/, `a toast-only button: ${tag.slice(0, 120)}`);
  }
});
