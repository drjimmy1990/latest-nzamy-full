/**
 * journal.l27.test.ts — batch l27 (owner replies of 6 Dec 2026, section ٧
 * item 2: «صفر اعتماد يدوي من المالك»). No journal item waits for the owner's
 * hand: the team's typed-in drafts go through the SAME automatic gate as the
 * agent's (Layer 1 + two model checks in the hourly sweep), then into the
 * 28th's automatic issue.
 *   - a staff draft dated December 2026 on starts auto_review_state 'pending'
 *     (the sweep reads it exactly like an agent draft); November stays the
 *     operator's (AUTO_FIRST_PERIOD);
 *   - a staff edit of a draft's text sets it pending again (the edited text
 *     is checked before any automatic approval) — never one an admin
 *     returned (q٤٢: approved by an admin only);
 *   - a missing gate column (20261226_20 not run) never fails a save;
 *   - the sweep does not require source_key;
 *   - the bulk-approve sentence says what the code does.
 * Database half: supabase/tests/rls/l27_accounts.test.sql (the backfill).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/journal/journal.l27.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AUTO_FIRST_PERIOD } from "./journalAuto.ts";
import { GATE_WRITE_COLUMNS, staffDraftGateFields, withoutGateColumns } from "./journalAutoApprove.ts";

const SRC = join(import.meta.dirname, "..", "..");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8").replace(/\r\n/g, "\n");

test("a staff draft from December 2026 on enters the gate pending; November and before stay the operator's", () => {
  assert.deepEqual(staffDraftGateFields({ published_on: "2026-12-01" }), {
    auto_review_state: "pending",
    auto_review_reason: null,
    auto_checked_at: null,
  });
  assert.deepEqual(staffDraftGateFields({ published_on: "2027-03-15" })?.auto_review_state, "pending");
  assert.equal(staffDraftGateFields({ published_on: "2026-11-30" }), null, "November: never gated");
  assert.equal(AUTO_FIRST_PERIOD, "2026-12-01");
});

test("an item an admin returned to draft is never put back in the gate (q٤٢)", () => {
  assert.equal(staffDraftGateFields({ published_on: "2026-12-10", returned: true }), null);
  assert.equal(staffDraftGateFields({ published_on: "2026-12-10", returned: false })?.auto_review_state, "pending");
});

test("withoutGateColumns drops every gate column (20261226_20 not run) and keeps the rest", () => {
  assert.deepEqual([...GATE_WRITE_COLUMNS].sort(), ["auto_checked_at", "auto_review_reason", "auto_review_state", "returned_at", "returned_by"]);
  const u = { title: "عنوان", auto_review_state: "pending", auto_review_reason: null, auto_checked_at: null, returned_at: "x", returned_by: "y" };
  assert.deepEqual(withoutGateColumns(u), { title: "عنوان" });
  assert.equal(withoutGateColumns({ title: "a" }).title, "a");
});

test("POST /api/v1/admin/journal/entries: the new draft carries the gate state; a missing column retries without it", () => {
  const src = read("app/api/v1/admin/journal/entries/route.ts");
  assert.ok(src.includes("const gateFields = staffDraftGateFields({ published_on: String(parsed.value.published_on) });"));
  assert.ok(src.includes('{ ...parsed.value, status: "draft", created_by: gate.userId, ...(gateFields ?? {}) }'));
  assert.match(src, /if \(error && gateFields && isMissingColumn\(error\.code\)\)/);
  assert.ok(src.includes("insert(withoutGateColumns(row))"), "the retry drops the gate columns only");
});

test("PATCH /api/v1/admin/journal/entries/[id]: an edit of a draft's text sets it pending again — unless an admin returned it", () => {
  const src = read("app/api/v1/admin/journal/entries/[id]/route.ts");
  const edit = src.slice(src.indexOf("} else if (body.action === undefined) {"), src.indexOf("} else {", src.indexOf("} else if (body.action === undefined) {")));
  assert.ok(edit.includes('if (entry.status === "approved") Object.assign(update, { status: "draft", approved_by: null, approved_at: null, ...returnedStamp });'),
    "the edit of an approved item still returns it (admin-only from then on)");
  assert.ok(edit.includes("else Object.assign(update, staffDraftGateFields({"), "the edit of a draft re-enters the gate");
  assert.ok(edit.includes("published_on: String(parsed.value.published_on ?? entry.published_on)"), "decided on the date the row will have");
  assert.ok(edit.includes("returned: read.returned"), "a returned draft stays out");
  // the return state is read apart (a missing column never fails the edit)
  assert.ok(src.includes('db.from("journal_entries").select("returned_at").eq("id", id).maybeSingle()'));
  // approve / unapprove do not touch the gate state
  const approve = src.slice(src.indexOf('if (body.action === "approve") {'), src.indexOf("} else if (body.action === undefined) {"));
  assert.doesNotMatch(approve, /staffDraftGateFields|auto_review_state/);
  // the legacy retry drops every gate column, not only the stamp
  assert.ok(src.includes("const legacy = withoutGateColumns(update);"));
  assert.match(src, /if \(error && GATE_WRITE_COLUMNS\.some\(\(c\) => c in update\) && isMissingColumn\(error\.code\)\)/);
});

test("the sweep reads pending drafts whatever their source — no source_key filter on the pending read", () => {
  const src = read("lib/journal/journalGateServer.ts");
  const sweep = src.slice(src.indexOf("export async function runJournalGateSweep"));
  const pendingRead = sweep.slice(sweep.indexOf("db.from(\"journal_entries\").select(GATE_SELECT)"), sweep.indexOf("]);"));
  assert.ok(pendingRead.includes('.eq("auto_review_state", "pending")'));
  assert.doesNotMatch(pendingRead, /source_key/);
  // and the approve write does not require one either
  const approveWrite = sweep.slice(sweep.indexOf('if (decision.state === "approved") {'), sweep.indexOf("report.approved += 1;"));
  assert.doesNotMatch(approveWrite, /source_key/);
});

test("admin journal page: the bulk-approve question and its answer say what the code does", () => {
  const page = read("app/dashboard/admin/journal/page.tsx");
  assert.ok(!page.includes("ولا تظهر للقراء قبل اعتماد العدد"), "an approved item IS public at once (loadPublicJournal)");
  assert.ok(!page.includes("ابنِ عدد الشهر ثم اعتمده لينشر"), "December on: the issue is built and published automatically");
  assert.ok(page.includes("يظهر كل خبر معتمد للقراء فور اعتماده"));
  assert.ok(page.includes("ولا يتوقف شيء على هذا الزر"));
});
