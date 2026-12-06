/**
 * journal.l23.test.ts — batch l23-journal (owner replies of 1 Dec 2026 §٢):
 * the journal's automatic monthly publication (ENH-17: build + preview on the
 * 28th, publish on the 1st unless vetoed within 48 hours) and November 2026
 * left to the operator. The pure rules are executed (journalAuto.ts,
 * journalAutoApprove.ts, the preview e-mail); the routes and the server
 * module are pinned in the source (they import next/server / server-only).
 * Database: supabase/tests/rls/journal_auto_l23.test.sql.
 *
 * NEGATIVE CONTROLS (each run once, FAILED as expected, then restored):
 *   - planAutoBuild without its `period < AUTO_FIRST_PERIOD` line → the
 *     November test failed (2026-11 would be built and previewed);
 *   - planAutoPublish without `t < preview + VETO_WINDOW_MS` → the
 *     "hand-edited auto_publish_at" test failed;
 *   - buildDayOf returning 28 always → the February test failed (24 hours);
 *   - planAutoApprove without the held filter → the «إعادة إلى مسودة» test failed.
 * l26 (journal gate, q٤٢), each run once, FAILED as expected, then restored:
 *   - planAutoApprove without the returned_at check → the planAutoApprove and
 *     the q٤٢ (Review Focus 4) tests failed;
 *   - planAutoApprove without the gate filter (auto_review_state) → the
 *     planAutoApprove test failed;
 *   - heldFromAudit without the returned_to_draft branch → the heldFromAudit
 *     test failed.
 *   - bulkApproveExcluded without the held check → the admin «اعتماد كل
 *     المسودات» test failed.
 * Database (l26): supabase/tests/rls/journal_gate_l26.test.sql.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  AUTO_COLUMNS,
  AUTO_FIRST_PERIOD,
  JOURNAL_AUTO_FLAG,
  PREVIEW_CLAIM_STALE_MS,
  VETO_WINDOW_MS,
  autoApproveMonths,
  autoPublishAtFor,
  autoStateAr,
  autoTargetPeriod,
  buildDayOf,
  buildMomentFor,
  daysInMonth,
  itemsCountAr,
  nextBuildPeriod,
  planAutoBuild,
  planAutoPublish,
  publishMomentFor,
  riyadhClockAr,
  riyadhDateTimeAr,
  type AutoIssueRow,
} from "./journalAuto.ts";
import { autoApproveUpdate, bulkApproveExcluded, draftIsClean, heldFromAudit, planAutoApprove, type AutoDraftRow } from "./journalAutoApprove.ts";
import { autoPreviewEmail, autoPreviewEmailKey } from "./journalRender.ts";
import { planBulk, type BulkRow } from "./journalAgent.ts";
import { ISSUE_COLUMNS, shiftMonthStart } from "./journal.ts";
import { FEATURE_FLAGS, defaultFeatureFlags } from "../featureFlags/featureFlags.ts";
import { renderEmailAr } from "../email/sendEmail.ts";

const SRC = join(import.meta.dirname, "..", "..");
const ROOT = join(SRC, "..");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");
const readRoot = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const H = 60 * 60 * 1000;
const issue = (over: Partial<AutoIssueRow> = {}): AutoIssueRow => ({
  id: "11111111-1111-4111-8111-111111111111",
  period_month: "2026-12-01",
  status: "draft",
  approved_by: null,
  preview_sent_at: null,
  auto_publish_at: null,
  vetoed_at: null,
  vetoed_by: null,
  ...over,
});

// ── the schedule ────────────────────────────────────────────────────────────

test("schedule: build on the 28th 09:00 Riyadh, publish on the 1st 09:00 — December 2026", () => {
  assert.equal(daysInMonth("2026-12-01"), 31);
  assert.equal(buildDayOf("2026-12-01"), 28);
  assert.equal(buildMomentFor("2026-12-01").toISOString(), "2026-12-28T06:00:00.000Z");
  assert.equal(publishMomentFor("2026-12-01").toISOString(), "2027-01-01T06:00:00.000Z");
});

test("schedule: February keeps the owner's 48 hours — the 27th in a common year, the 28th in a leap year", () => {
  assert.equal(daysInMonth("2027-02-01"), 28);
  assert.equal(buildDayOf("2027-02-01"), 27);
  assert.equal(buildMomentFor("2027-02-01").toISOString(), "2027-02-27T06:00:00.000Z");
  assert.equal(publishMomentFor("2027-02-01").getTime() - buildMomentFor("2027-02-01").getTime(), VETO_WINDOW_MS);
  assert.equal(buildDayOf("2028-02-01"), 28, "29-day February: the 28th still leaves 48 hours");
  // every month for five years: at least 48 hours between the build and the 1st
  for (let p = "2026-12-01"; p <= "2031-12-01"; p = shiftMonthStart(p, 1)) {
    const gap = publishMomentFor(p).getTime() - buildMomentFor(p).getTime();
    assert.ok(gap >= VETO_WINDOW_MS, `${p}: ${gap / H} h`);
    assert.ok(buildDayOf(p) === 28 || (p.slice(5, 7) === "02" && buildDayOf(p) === 27), p);
  }
});

test("schedule: the target month — this month from its build moment, else the previous one (catch-up)", () => {
  assert.equal(autoTargetPeriod(new Date("2026-12-03T10:00:00Z")), "2026-11-01", "today: November (left to the operator, below)");
  assert.equal(autoTargetPeriod(new Date("2026-12-28T05:59:59Z")), "2026-11-01");
  assert.equal(autoTargetPeriod(new Date("2026-12-28T06:00:00Z")), "2026-12-01");
  assert.equal(autoTargetPeriod(new Date("2026-12-31T20:59:00Z")), "2026-12-01");
  assert.equal(autoTargetPeriod(new Date("2026-12-31T21:30:00Z")), "2026-12-01", "1 Jan 00:30 Riyadh: December's catch-up");
  assert.equal(autoTargetPeriod(new Date("2027-01-15T12:00:00Z")), "2026-12-01");
  assert.equal(autoTargetPeriod(new Date("2027-02-27T06:00:00Z")), "2027-02-01");
  assert.equal(nextBuildPeriod(new Date("2026-12-03T10:00:00Z")), "2026-12-01");
  assert.equal(nextBuildPeriod(new Date("2026-12-29T10:00:00Z")), "2027-01-01");
  assert.equal(nextBuildPeriod(new Date("2026-11-03T10:00:00Z")), AUTO_FIRST_PERIOD, "never before December 2026");
});

test("schedule: auto_publish_at = the later of the 1st 09:00 and the preview + 48 h", () => {
  assert.equal(autoPublishAtFor("2026-12-01", new Date("2026-12-28T06:05:00Z")).toISOString(), "2027-01-01T06:00:00.000Z");
  assert.equal(autoPublishAtFor("2026-12-01", new Date("2026-12-31T10:00:00Z")).toISOString(), "2027-01-02T10:00:00.000Z", "a late preview");
  assert.equal(autoPublishAtFor("2027-02-01", new Date("2027-02-27T06:30:00Z")).toISOString(), "2027-03-01T06:30:00.000Z");
  for (const t of ["2026-12-28T06:00:00Z", "2027-01-09T00:00:00Z", "2027-02-27T06:00:00Z"]) {
    const at = autoPublishAtFor(autoTargetPeriod(new Date(t)), new Date(t));
    assert.ok(at.getTime() - Date.parse(t) >= VETO_WINDOW_MS, t);
  }
});

// ── November and the two decisions ──────────────────────────────────────────

test("November 2026 is never touched by the automation (the operator publishes it now)", () => {
  assert.equal(AUTO_FIRST_PERIOD, "2026-12-01");
  assert.deepEqual(planAutoBuild("2026-11-01", null), { act: false, reason: "before_automation" });
  assert.deepEqual(planAutoBuild("2026-11-01", issue({ period_month: "2026-11-01" })), { act: false, reason: "before_automation" });
  const nov = issue({
    period_month: "2026-11-01",
    preview_sent_at: "2026-11-28T06:00:00Z",
    auto_publish_at: "2026-12-01T06:00:00Z",
  });
  assert.deepEqual(planAutoPublish(nov, new Date("2026-12-10T00:00:00Z")), { due: false, reason: "before_automation" });
  assert.equal(autoStateAr(nov, { enabled: true }), null, "no automation line under November");
  // the 20261220_61 issue row is November's
  assert.ok(readRoot("supabase/migrations/20261220_61_journal_load_2026_11.sql").includes("period_month = date '2026-11-01'"));
});

test("planAutoBuild: a new month, or a draft not yet previewed nor vetoed", () => {
  assert.deepEqual(planAutoBuild("2026-12-01", null), { act: true, staleClaim: null });
  assert.deepEqual(planAutoBuild("2026-12-01", issue()), { act: true, staleClaim: null });
  assert.deepEqual(planAutoBuild("2026-12-01", issue({ status: "approved" })), { act: false, reason: "not_draft" });
  assert.deepEqual(planAutoBuild("2026-12-01", issue({ status: "sent" })), { act: false, reason: "not_draft" });
  assert.deepEqual(planAutoBuild("2026-12-01", issue({ vetoed_at: "2026-12-20T00:00:00Z" })), { act: false, reason: "vetoed" });
  assert.deepEqual(planAutoBuild("2026-12-01", issue({ preview_sent_at: "2026-12-28T06:00:00Z", auto_publish_at: "2027-01-01T06:00:00Z" })), { act: false, reason: "preview_sent" });
});

test("planAutoBuild: a claim no e-mail confirmed (the run died) waits 30 minutes, then is taken again", () => {
  const claimed = issue({ preview_sent_at: "2026-12-28T06:05:00.000Z", auto_publish_at: null });
  const t0 = Date.parse("2026-12-28T06:05:00.000Z");
  assert.deepEqual(planAutoBuild("2026-12-01", claimed, new Date(t0 + 10 * 60 * 1000)), { act: false, reason: "preview_in_progress" });
  assert.deepEqual(planAutoBuild("2026-12-01", claimed, new Date(t0 + PREVIEW_CLAIM_STALE_MS)), { act: true, staleClaim: "2026-12-28T06:05:00.000Z" });
  // never published meanwhile: no auto_publish_at → no_preview
  assert.deepEqual(planAutoPublish(claimed, new Date("2027-01-05T00:00:00Z")), { due: false, reason: "no_preview" });
});

test("planAutoPublish: previewed, not vetoed, its time AND the 48 hours passed — exactly then", () => {
  const prev = issue({ preview_sent_at: "2026-12-28T06:00:00Z", auto_publish_at: "2027-01-01T06:00:00Z" });
  assert.deepEqual(planAutoPublish(prev, new Date("2027-01-01T05:59:59Z")), { due: false, reason: "not_yet" });
  assert.deepEqual(planAutoPublish(prev, new Date("2027-01-01T06:00:00Z")), { due: true });
  assert.deepEqual(planAutoPublish({ ...prev, vetoed_at: "2026-12-29T00:00:00Z" }, new Date("2027-01-02T00:00:00Z")), { due: false, reason: "vetoed" });
  assert.deepEqual(planAutoPublish({ ...prev, status: "approved" }, new Date("2027-01-02T00:00:00Z")), { due: false, reason: "not_draft" });
  assert.deepEqual(planAutoPublish(issue(), new Date("2027-01-02T00:00:00Z")), { due: false, reason: "no_preview" });
});

test("planAutoPublish: a hand-edited auto_publish_at never shortens the 48 hours", () => {
  const edited = issue({ preview_sent_at: "2026-12-31T06:00:00Z", auto_publish_at: "2027-01-01T06:00:00Z" });
  assert.deepEqual(planAutoPublish(edited, new Date("2027-01-01T07:00:00Z")), { due: false, reason: "not_yet" });
  assert.deepEqual(planAutoPublish(edited, new Date("2027-01-02T06:00:00Z")), { due: true });
});

// ── which drafts the system approves ────────────────────────────────────────

const draft = (over: Partial<AutoDraftRow> = {}): AutoDraftRow => ({
  id: "d1",
  status: "draft",
  published_on: "2026-12-10",
  issue_id: null,
  issue_status: null,
  title: "تعديل نظام العمل",
  issuing_body: "مجلس الوزراء",
  source_url: "https://example.gov.sa/x",
  impact_lines: ["أثر"],
  badge: "amended",
  effective_on: null,
  section_code: null,
  image_path: "/journal/2026-12/news_a_1a2b3c4d.webp",
  library_links: [{ label: "نظام العمل", url: "/laws/labor-law" }],
  is_featured: false,
  // l26: the journal gate passed it (both layers), and no admin ever returned it
  auto_review_state: "approved",
  returned_at: null,
  ...over,
});

test("planAutoApprove: the owner's «اعتماد كل المسودات» set, minus held / returned, not gate-approved and unclean drafts", () => {
  const rows = [
    draft({ id: "ok" }),
    draft({ id: "in-draft-issue", issue_id: "linked", issue_status: "draft" }),
    draft({ id: "locked", issue_id: "linked", issue_status: "approved" }),
    draft({ id: "held" }),
    draft({ id: "returned", returned_at: "2026-12-05T08:00:00Z" }),
    draft({ id: "gate-pending", auto_review_state: "pending" }),
    draft({ id: "gate-held", auto_review_state: "held" }),
    draft({ id: "never-gated", auto_review_state: null }),
    draft({ id: "no-gate-column", auto_review_state: undefined }),
    draft({ id: "short-title", title: "اب" }),
    draft({ id: "remote-picture", image_path: "https://evil.example/x.png" }),
    draft({ id: "other-month", published_on: "2026-11-30" }),
    draft({ id: "approved", status: "approved" }),
  ];
  const plan = planAutoApprove(rows, "2026-12", new Set(["held"]));
  assert.deepEqual(plan.approve, ["ok", "in-draft-issue"]);
  assert.deepEqual(plan.locked, ["locked"]);
  assert.deepEqual(plan.held, ["held", "returned"], "returned_at holds it even when the gate approved it");
  assert.deepEqual(plan.ungated, ["gate-pending", "gate-held", "never-gated", "no-gate-column"], "only auto_review_state = 'approved' (l26)");
  assert.deepEqual(plan.unclean, ["short-title", "remote-picture"]);
  assert.equal(draftIsClean(draft({ issuing_body: null, source_url: null, impact_lines: null, library_links: null, image_path: null })), true, "empty optional fields are clean");
});

test("the admin's «اعتماد كل المسودات» (l26): held and returned drafts are left for one-by-one approval; pending and never-gated stay", () => {
  const dec = "2026-12-03";
  assert.equal(bulkApproveExcluded({ published_on: dec, auto_review_state: "held", returned_at: null }), true, "the gate held it");
  assert.equal(bulkApproveExcluded({ published_on: dec, auto_review_state: "pending", returned_at: "2026-12-04T09:00:00Z" }), true, "an admin returned it");
  assert.equal(bulkApproveExcluded({ published_on: dec, auto_review_state: "approved", returned_at: "2026-12-04T09:00:00Z" }), true);
  assert.equal(bulkApproveExcluded({ published_on: dec, auto_review_state: "pending", returned_at: null }), false, "pending: an admin may approve it");
  assert.equal(bulkApproveExcluded({ published_on: dec, auto_review_state: null, returned_at: null }), false, "typed in: unchanged");
  assert.equal(bulkApproveExcluded({ published_on: dec }), false, "20261226_20 not run: unchanged");
  // fix round 1: November stays the operator's — a held or returned November draft stays bulk-approvable
  assert.equal(bulkApproveExcluded({ published_on: "2026-11-20", auto_review_state: "held", returned_at: null }), false, "a held November draft");
  assert.equal(bulkApproveExcluded({ published_on: "2026-11-30", auto_review_state: null, returned_at: "2026-12-01T09:00:00Z" }), false, "a returned November draft");
  assert.equal(bulkApproveExcluded({ published_on: AUTO_FIRST_PERIOD, auto_review_state: "held", returned_at: null }), true, "from 1 Dec 2026 on");
  const src = read("app/api/v1/admin/journal/entries/bulk/route.ts");
  assert.ok(src.includes("const gate = await readGateRows(db, rows.map((r) => r.id));"));
  assert.ok(src.includes('if (gate === "error") return { error: { code: "gate_read" } } as const;'), "a failed gate read approves nothing");
  assert.ok(src.includes("if (r && bulkApproveExcluded({ ...g, published_on: r.published_on })) gateHeld.add(id);"));
  assert.ok(src.includes('approvable: planBulk(read.bulk, month, "approve_drafts").act.filter((id) => !read.gateHeld.has(id)).length,'), "the button counts what it approves");
  assert.ok(src.includes('const act = action === "approve_drafts" ? plan.act.filter((id) => !read.gateHeld.has(id)) : plan.act;'), "delete is unchanged");
  assert.ok(src.includes("for (const id of act) {"));
  // fix round 1: the write re-checks the gate (a sweep may hold the item between the read and the write)
  assert.ok(src.includes('if (read.gateReady && before && String(before.published_on) >= AUTO_FIRST_PERIOD) approve = approve.or("auto_review_state.is.null,auto_review_state.neq.held").is("returned_at", null);'));
  assert.ok(src.indexOf("approve = approve.or(") < src.indexOf("await approve.select(ENTRY_COLUMNS).maybeSingle()"));
  assert.ok(src.includes('gateReady: gate !== "schema_missing"'), "before 20261226_20 the write is unchanged");
  // the page says what was left out, on the result line and under the buttons
  const page = read("app/dashboard/admin/journal/page.tsx");
  assert.ok(page.includes("const held = d?.held ?"), "the result line counts the held drafts");
  assert.ok(page.includes("${held}"));
  assert.ok(page.includes("bulk.held > 0"), "the hint under the buttons");
  assert.ok(page.includes("held?: number;"));
});

// l26 final review (M2): GET's «held» fed the hint «تُراجَع وتُعتمد خبراً خبراً»
// with gateHeld.size — a held draft inside an approved / sent issue counted,
// and its one-by-one approval answers 409. GET now counts what POST counts:
// the held drafts among those the bulk approve would otherwise act on.
test("the bulk GET's «held» counts only held drafts the approve could act on (not issue-locked ones), like POST", () => {
  const rows: BulkRow[] = [
    { id: "held-free", status: "draft", published_on: "2026-12-03", issue_id: null, issue_status: null },
    { id: "held-locked", status: "draft", published_on: "2026-12-04", issue_id: "linked", issue_status: "approved" },
    { id: "free", status: "draft", published_on: "2026-12-05", issue_id: null, issue_status: null },
  ];
  const gateHeld = new Set(["held-free", "held-locked"]);
  const act = planBulk(rows, "2026-12", "approve_drafts").act;
  assert.equal(act.filter((id) => gateHeld.has(id)).length, 1, "the locked draft is not counted");
  assert.equal(act.filter((id) => !gateHeld.has(id)).length, 1);
  const src = read("app/api/v1/admin/journal/entries/bulk/route.ts");
  const get = src.slice(src.indexOf("export async function GET("), src.indexOf("export async function POST("));
  assert.ok(get.includes('held: planBulk(read.bulk, month, "approve_drafts").act.filter((id) => read.gateHeld.has(id)).length,'), "GET counts as POST does");
  assert.equal(get.includes("held: read.gateHeld.size"), false, "never the raw set");
  // POST: held = what the plan would act on minus what it acts on (the same set)
  assert.ok(src.includes("const held = plan.act.length - act.length;"));
});

test("q٤٢ (Review Focus 4): returned to draft, then edited by an admin — never approved on day 28", () => {
  // the audit trail of the l23 test's case b: «إعادة إلى مسودة», then an edit
  const held = heldFromAudit([
    { target_id: "b", action: "journal_entry_unapprove", created_at: "2026-12-01T00:00:00Z" },
    { target_id: "b", action: "journal_entry_update", created_at: "2026-12-03T00:00:00Z" },
  ]);
  // with the gate's own stamp (20261226_20) and without it (the audit alone)
  for (const returnedAt of ["2026-12-01T00:00:00Z", null]) {
    const plan = planAutoApprove([draft({ id: "b", returned_at: returnedAt })], "2026-12", held);
    assert.deepEqual(plan.approve, [], String(returnedAt));
    assert.deepEqual(plan.held, ["b"], String(returnedAt));
  }
  const stampOnly = planAutoApprove([draft({ id: "b", returned_at: "2026-12-01T00:00:00Z" })], "2026-12", new Set());
  assert.deepEqual(stampOnly.held, ["b"], "returned_at alone holds it (no audit row read)");
});

test("autoApproveMonths: the month and its late news from the month before — never November's drafts", () => {
  assert.deepEqual(autoApproveMonths("2026-12-01"), ["2026-12-01"], "November's drafts stay the operator's");
  assert.deepEqual(autoApproveMonths("2027-01-01"), ["2026-12-01", "2027-01-01"]);
  assert.deepEqual(autoApproveMonths("2026-11-01"), []);
  const src = read("lib/journal/journalAutoServer.ts");
  const fn = src.slice(src.indexOf("export async function autoApproveDrafts("), src.indexOf("export type AutoBuildReport"));
  assert.ok(fn.includes('.gte("published_on", months[0])'));
  assert.ok(fn.includes("months.map((m) => planAutoApprove(drafts, m.slice(0, 7), held))"));
});

test("heldFromAudit: a draft an admin EVER returned to draft (q٤٢: an edit afterwards does not release it)", () => {
  const held = heldFromAudit([
    { target_id: "a", action: "journal_entry_approve", created_at: "2026-12-01T00:00:00Z" },
    { target_id: "a", action: "journal_entry_unapprove", created_at: "2026-12-02T00:00:00Z" },
    // case b (l26 flip, Review Focus 4): returned, then edited — the edit is the latest row, it stays held
    { target_id: "b", action: "journal_entry_unapprove", created_at: "2026-12-01T00:00:00Z" },
    { target_id: "b", action: "journal_entry_update", created_at: "2026-12-03T00:00:00Z" },
    { target_id: "c", action: "journal_entry_unapprove", created_at: "2026-12-05T00:00:00Z" },
    { target_id: "c", action: "journal_entry_approve", created_at: "2026-12-04T00:00:00Z" },
    { target_id: "d", action: "journal_issue_unapprove", created_at: "2026-12-05T00:00:00Z" },
    { target_id: null, action: "journal_entry_unapprove", created_at: "2026-12-05T00:00:00Z" },
    // l26: the edit of an APPROVED item returns it to draft too (its audit row says so)
    { target_id: "e", action: "journal_entry_update", created_at: "2026-12-05T00:00:00Z", metadata: { returned_to_draft: true } },
    { target_id: "f", action: "journal_entry_update", created_at: "2026-12-05T00:00:00Z", metadata: {} },
    { target_id: "g", action: "journal_entry_approve", created_at: "2026-12-05T00:00:00Z", metadata: null },
  ]);
  assert.deepEqual([...held].sort(), ["a", "b", "c", "e"]);
});

test("autoApproveUpdate: the approved stamp, no admin (the audit row names the system)", () => {
  assert.deepEqual(autoApproveUpdate("2026-12-28T06:00:00.000Z"), { status: "approved", approved_by: null, approved_at: "2026-12-28T06:00:00.000Z" });
});

// ── wording ─────────────────────────────────────────────────────────────────

test("Riyadh clock and date in Arabic", () => {
  assert.equal(riyadhClockAr(new Date("2027-01-01T06:00:00Z")), "٩:٠٠ صباحاً");
  assert.equal(riyadhClockAr(new Date("2027-01-01T12:30:00Z")), "٣:٣٠ مساءً");
  assert.equal(riyadhClockAr(new Date("2027-01-01T09:05:00Z")), "١٢:٠٥ مساءً");
  const s = riyadhDateTimeAr("2027-01-01T06:00:00Z");
  assert.ok(s.includes("١ يناير ٢٠٢٧ م"), s);
  assert.ok(s.endsWith("الساعة ٩:٠٠ صباحاً بتوقيت الرياض"), s);
  assert.equal(riyadhDateTimeAr(null), "");
  assert.equal(itemsCountAr(12), "١٢ خبراً");
  assert.equal(itemsCountAr(5), "٥ أخبار");
  assert.equal(itemsCountAr(1), "خبر واحد");
});

test("the preview e-mail: the preview link, the count, «سيُنشر … تلقائياً يوم … ما لم توقفه», the veto page — and no internal word", () => {
  const m = autoPreviewEmail({
    title: "مجلة نظامي التشريعية — عدد ديسمبر ٢٠٢٦ م",
    periodMonth: "2026-12-01",
    entries: 12,
    previewHref: "https://nezamy.sa/journal/issues/abc",
    adminHref: "https://nezamy.sa/dashboard/admin/journal#issue-abc",
    autoPublishAt: new Date("2027-01-01T06:00:00Z"),
  });
  for (const part of [m.text, m.html]) {
    assert.ok(part.includes("https://nezamy.sa/journal/issues/abc"));
    assert.ok(part.includes("https://nezamy.sa/dashboard/admin/journal#issue-abc"));
    assert.ok(part.includes("١٢ خبراً"));
    assert.ok(part.includes("سيُنشر العدد ويُرسل تلقائياً يوم"));
    assert.ok(part.includes("ما لم توقفه"));
    assert.ok(part.includes("إيقاف النشر التلقائي لهذا العدد"));
    assert.ok(part.includes("الساعة ٩:٠٠ صباحاً بتوقيت الرياض"));
    for (const leak of ["n8n", "cron", "Gemini", "يدوياً", "partner_ops", "CHROMIUM"]) assert.equal(part.includes(leak), false, leak);
  }
  assert.ok(m.subject.includes("ما لم توقفه"));
  assert.equal(autoPreviewEmailKey("i1", "u1"), "journal-preview:i1:u1");
});

test("renderEmailAr secondaryAction: https only, in the HTML and the text; absent → unchanged", () => {
  const base = { heading: "h", paragraphs: ["p"], action: { label: "أ", href: "https://nezamy.sa/a" } };
  const two = renderEmailAr({ ...base, secondaryAction: { label: "ب", href: "https://nezamy.sa/b" } });
  assert.ok(two.html.includes('href="https://nezamy.sa/b"'));
  assert.ok(two.text.includes("ب: https://nezamy.sa/b"));
  const bad = renderEmailAr({ ...base, secondaryAction: { label: "ب", href: "javascript:alert(1)" } });
  assert.ok(!bad.html.includes("javascript:"));
  assert.ok(!bad.text.includes("javascript:"));
  assert.deepEqual(renderEmailAr(base), renderEmailAr({ ...base, secondaryAction: null }));
});

test("autoStateAr: what the admin page says under each automated issue", () => {
  const now = new Date("2026-12-29T00:00:00Z");
  assert.equal(autoStateAr(issue(), { enabled: true, now: new Date("2026-12-03T00:00:00Z") })?.tone, "muted");
  assert.ok(autoStateAr(issue(), { enabled: true, now: new Date("2026-12-03T00:00:00Z") })!.text.includes("٢٨ ديسمبر ٢٠٢٦"));
  const prev = issue({ preview_sent_at: "2026-12-28T06:00:00Z", auto_publish_at: "2027-01-01T06:00:00Z" });
  assert.ok(autoStateAr(prev, { enabled: true, now })!.text.includes("ما لم توقفه"));
  assert.equal(autoStateAr({ ...prev, vetoed_at: "2026-12-28T10:00:00Z" }, { enabled: true, now })?.tone, "warn");
  assert.equal(autoStateAr(prev, { enabled: false, now })?.tone, "muted");
  assert.equal(autoStateAr({ ...prev, status: "sent" }, { enabled: true, now })?.tone, "ok", "published by the automation");
  assert.equal(autoStateAr({ ...prev, status: "sent", approved_by: "admin" }, { enabled: true, now }), null, "an admin's own approval: no line");
  // after the build moment with no preview: the next run for two hours, then a warning
  assert.equal(autoStateAr(issue(), { enabled: true, now: new Date("2026-12-28T07:00:00Z") })?.tone, "muted");
  const late = autoStateAr(issue(), { enabled: true, now: new Date("2026-12-28T09:00:00Z") });
  assert.equal(late?.tone, "warn");
  assert.ok(late!.text.includes("لن يُنشر تلقائياً"));
});

// l26 final review (I2): since the gate, the 28th approves only drafts that
// passed the automatic check and no admin returned (planAutoApprove). Drafts
// typed in, held or returned wait for an admin — the line must not promise them.
test("autoStateAr (l26): before the build and when late, the line says what the issue is built from and what waits for an admin", () => {
  const before = autoStateAr(issue(), { enabled: true, now: new Date("2026-12-03T00:00:00Z") })!;
  const nextRun = autoStateAr(issue(), { enabled: true, now: new Date("2026-12-28T07:00:00Z") })!;
  for (const [label, line] of [["before the 28th", before], ["the next run after it", nextRun]] as const) {
    assert.equal(line.tone, "muted", label);
    assert.equal(line.text.includes("مسودات الشهر السليمة"), false, `${label}: the old promise is gone`);
    assert.ok(line.text.includes("اجتاز الفحص الآلي"), label);
    assert.ok(line.text.includes("لم يُعِده مشرف إلى مسودة"), label);
    assert.ok(line.text.includes("تنتظر اعتماد مشرف"), `${label}: typed-in, held and returned drafts are named`);
    assert.ok(line.text.includes("ما لم توقفه"), label);
    for (const leak of ["n8n", "cron", "يدوياً"]) assert.equal(line.text.includes(leak), false, `${label}: ${leak}`);
  }
  assert.ok(before.text.includes("٢٨ ديسمبر ٢٠٢٦"));
  // the late warning (no preview two hours after the build moment) names the same set
  const late = autoStateAr(issue(), { enabled: true, now: new Date("2026-12-28T09:00:00Z") })!;
  assert.equal(late.tone, "warn");
  assert.ok(late.text.includes("لن يُنشر تلقائياً"));
  assert.ok(late.text.includes("اجتاز الفحص الآلي") && late.text.includes("لم يُعِده مشرف إلى مسودة"), "late: what the issue is built from");
  assert.ok(late.text.includes("تنتظر اعتماد مشرف"), "late: typed-in, held and returned drafts are named");
  for (const leak of ["n8n", "cron", "يدوياً"]) assert.equal(late.text.includes(leak), false, `late: ${leak}`);
  // none of the three lines keeps the old «… clean drafts» promise
  for (const [label, line] of [["before", before], ["next run", nextRun], ["late", late]] as const) {
    assert.doesNotMatch(line.text, /مسودات[^.،]*السليمة|مسودات سليمة/, `${label}: the old wording is gone`);
  }
});

// ── the switch ──────────────────────────────────────────────────────────────

test("the switch journal_auto_publish: Arabic name and description, default ON", () => {
  assert.equal(JOURNAL_AUTO_FLAG, "journal_auto_publish");
  const def = FEATURE_FLAGS.journal_auto_publish;
  assert.match(def.nameAr, /المجلة التشريعية/);
  assert.match(def.descriptionAr, /٤٨ ساعة/);
  assert.match(def.descriptionAr, /إيقاف النشر التلقائي لهذا العدد/);
  // l26 fix round 1: true after the gate — the 28th approves only what passed the hourly check
  assert.equal(def.descriptionAr.includes("يعتمد مسودات أخبار الشهر السليمة"), false);
  assert.match(def.descriptionAr, /اجتاز الفحص الآلي/);
  assert.match(def.descriptionAr, /كل ساعة/);
  assert.equal(defaultFeatureFlags().journal_auto_publish, true);
  for (const leak of ["n8n", "cron", "CRON", "يدوياً"]) assert.equal(def.descriptionAr.includes(leak), false, leak);
});

// ── wiring pinned in the source ─────────────────────────────────────────────

test("public reads are untouched: the automation columns are NOT in ISSUE_COLUMNS", () => {
  for (const c of ["preview_sent_at", "auto_publish_at", "vetoed_at", "vetoed_by"]) {
    assert.equal(ISSUE_COLUMNS.includes(c), false, c);
    assert.ok(AUTO_COLUMNS.includes(c), c);
  }
});

test("the cron route: secret, journal switch, then the automation; the old build only while it is off", () => {
  const src = read("app/api/v1/cron/journal-issue/route.ts");
  const post = src.slice(src.indexOf("export async function POST("));
  const enabledAt = post.indexOf("journalEnabled()");
  const autoAt = post.indexOf("await autoPublishEnabled()");
  assert.ok(post.indexOf("status: 401") < enabledAt && enabledAt < autoAt);
  assert.ok(post.indexOf("runAutoBuild(db, now)") > autoAt && post.indexOf("runAutoPublish(db, now)") > post.indexOf("runAutoBuild(db, now)"));
  assert.ok(post.indexOf("if (!automated) {") > post.indexOf("runAutoPublish(db, now)"));
  assert.ok(post.indexOf("buildIssue(db, period, null)") > post.indexOf("if (!automated) {"), "the legacy build sits behind the switch");
  assert.ok(post.indexOf('.in("status", ["approved", "sending"])') > post.indexOf("runAutoPublish(db, now)"), "an automatic approval is sent by the same run");
});

test("runAutoBuild: e-mail and recipients checked before anything is approved; claim, e-mails, THEN the publish time; released when nobody got it", () => {
  const src = read("lib/journal/journalAutoServer.ts");
  const fn = src.slice(src.indexOf("export async function runAutoBuild("), src.indexOf("export interface AutoPublishItem"));
  const emailAt = fn.indexOf("emailConfigured(process.env)");
  const recAt = fn.indexOf("superAdminRecipients(db)");
  const approveAt = fn.indexOf("autoApproveDrafts(db, period, nowIso)");
  const buildAt = fn.indexOf("buildIssue(db, period, null)");
  const claimAt = fn.indexOf(".update({ preview_sent_at: nowIso })");
  const sendAt = fn.indexOf("await sendEmail(");
  const releaseAt = fn.indexOf(".update({ preview_sent_at: null })");
  const armAt = fn.indexOf(".update({ auto_publish_at: autoPublishAt.toISOString() })");
  assert.ok(fn.indexOf("planAutoBuild(period, read.value)") < emailAt);
  assert.ok(emailAt > -1 && emailAt < recAt && recAt < approveAt && approveAt < buildAt && buildAt < claimAt && claimAt < sendAt && sendAt < releaseAt && releaseAt < armAt);
  assert.ok(fn.includes('decision.staleClaim ? claim.eq("preview_sent_at", decision.staleClaim) : claim.is("preview_sent_at", null)'), "compare-and-swap on the claim");
  assert.ok(fn.slice(claimAt, sendAt).includes('.is("auto_publish_at", null)'));
  assert.equal(fn.slice(claimAt - 200, claimAt + 60).includes("auto_publish_at: autoPublishAt"), false, "the claim never writes the publish time");
  assert.ok(fn.includes('if (result === "sent") sent += 1;'), "only an accepted e-mail starts the 48 hours");
  assert.ok(fn.includes("if (sent === 0) {"));
  assert.ok(fn.includes('.eq("preview_sent_at", nowIso)'), "the release touches only its own claim");
  assert.ok(fn.includes('actorType: "system"'));
  const rec = src.slice(src.indexOf("export async function superAdminRecipients("), src.indexOf("export interface AutoApproveReport"));
  assert.ok(rec.includes('.eq("staff_role", "super_admin")'));
  assert.ok(rec.includes('.eq("user_type", "admin")'), "a demoted admin's leftover staff row is not a recipient");
  assert.equal(/@[a-z0-9-]+\.[a-z]/i.test(src.replace(/@\/lib\//g, "")), false, "no e-mail address in the code");
});

test("runAutoPublish and autoApproveDrafts: every write guarded on the state read, audited as the system", () => {
  const src = read("lib/journal/journalAutoServer.ts");
  const pub = src.slice(src.indexOf("export async function runAutoPublish("));
  assert.ok(pub.includes('if (!planAutoPublish(row, now).due)'));
  assert.ok(pub.includes('if (loaded.rows.length === 0)'));
  assert.ok(pub.includes('.update({ status: "approved", approved_by: null, approved_at: nowIso })'));
  assert.ok(pub.includes('.eq("id", row.id).eq("status", "draft").is("vetoed_at", null)'));
  assert.ok(pub.includes('.lte("auto_publish_at", nowIso)'));
  assert.ok(pub.includes('action: "journal_issue_approve"') && pub.includes("auto: true"));
  const appr = src.slice(src.indexOf("export async function autoApproveDrafts("), src.indexOf("export type AutoBuildReport"));
  assert.ok(appr.includes('.update(autoApproveUpdate(nowIso))'));
  assert.ok(appr.includes('.eq("id", id).eq("status", "draft")'));
  assert.ok(appr.includes('action: "journal_entry_approve"'), "the admin's own audit action");
  assert.ok(appr.includes("return fail;"), "a failed read approves nothing");
});

test("autoApproveDrafts (l26): the gate columns read apart, missing → nothing approved but the issue still built; the write re-checks the gate", () => {
  const src = read("lib/journal/journalAutoServer.ts");
  const appr = src.slice(src.indexOf("export async function autoApproveDrafts("), src.indexOf("export type AutoBuildReport"));
  assert.ok(appr.includes("readGateRows(db, ids)"), "ENTRY_GATE_COLUMNS read apart from ENTRY_COLUMNS");
  assert.ok(appr.includes('if (gate === "schema_missing") return { ...fail, ok: true, gate: "not_ready" };'), "before 20261226_20: approve nothing, build the issue");
  assert.ok(appr.includes('if (gate === "error") return fail;'));
  assert.ok(appr.includes("auto_review_state: g?.auto_review_state ?? null"));
  assert.ok(appr.includes("if (g?.returned_at) held.add(r.id);"), "returned_at joins the audit-held set");
  assert.ok(appr.includes('.eq("id", id).eq("status", "draft").eq("auto_review_state", "approved").is("returned_at", null)'));
  assert.ok(appr.includes('.select("target_id, action, created_at, metadata")'), "the audit read carries the returned_to_draft mark");
});

test("q٤٢ durable (l26): «إعادة إلى مسودة» and the edit of an approved item stamp returned_at / returned_by in the same UPDATE", () => {
  const src = read("app/api/v1/admin/journal/entries/[id]/route.ts");
  const patch = src.slice(src.indexOf("export async function PATCH("), src.indexOf("export async function DELETE("));
  const unapprove = patch.slice(patch.indexOf('body.action === "unapprove"'), patch.indexOf("body.action === undefined"));
  assert.ok(unapprove.includes("update = { status: \"draft\", approved_by: null, approved_at: null, ...returnedStamp };"));
  const edit = patch.slice(patch.indexOf("body.action === undefined"), patch.indexOf("} else {"));
  assert.ok(edit.includes('if (entry.status === "approved") Object.assign(update, { status: "draft", approved_by: null, approved_at: null, ...returnedStamp });'));
  assert.ok(patch.includes("const returnedStamp = { returned_at: nowIso, returned_by: gate.userId };"));
  // one UPDATE carries the stamp; before 20261226_20 (42703 / PGRST204) it is retried without it — never a failed «إعادة»
  // (l27: the retry drops every gate column — the stamp and the edit's pending state alike)
  assert.ok(patch.includes("if (error && GATE_WRITE_COLUMNS.some((c) => c in update) && isMissingColumn(error.code))"));
  assert.ok(patch.includes("const legacy = withoutGateColumns(update);"));
  assert.ok(patch.includes("returned_to_draft: true"), "the audit row marks it (the gate's fallback reads it)");
});

test("migration 20261226_20: gate columns, durable return stamp, backfill from the audit, the trigger; idempotent; _verify block", () => {
  const sql = readRoot("supabase/migrations/20261226_20_l26_journal_gate.sql");
  assert.ok(sql.includes("check (auto_review_state in ('pending','approved','held'))"));
  assert.ok(sql.includes("check (char_length(auto_review_reason) <= 300)"));
  assert.ok(sql.includes("foreign key (returned_by) references auth.users(id) on delete set null"));
  assert.ok(sql.includes("a.action = 'journal_entry_unapprove'"), "backfill: «إعادة إلى مسودة»");
  assert.ok(sql.includes("a.before_state ->> 'status' = 'approved'"), "backfill: the edit of an approved item");
  assert.ok(sql.includes("a.target_id = e.id::text"), "never cast target_id (journal_month rows)");
  assert.ok(sql.includes("old.status = 'draft' and new.status <> 'draft' and new.approved_by is null"));
  assert.ok(sql.includes("old.returned_at is not null or new.returned_at is not null"), "clearing it in the same statement does not get round it");
  assert.ok(sql.includes("set search_path = ''"));
  assert.ok(sql.includes("raise exception 'l26_journal_gate verify:%'"));
  assert.ok(/^begin;$/m.test(sql) && /^commit;$/m.test(sql));
  const verify = readRoot("supabase/migrations/_verify.sql");
  assert.ok(verify.includes("-- >>> verify:l26_journal_gate") && verify.includes("-- <<< verify:l26_journal_gate"));
});

test("the admin PATCH: veto / un-veto on an automated draft, audited; «إعادة إلى مسودة» of a previewed issue vetoes it", () => {
  const src = read("app/api/v1/admin/journal/issues/[id]/route.ts");
  const patch = src.slice(src.indexOf("export async function PATCH("));
  assert.ok(patch.indexOf('await requireStaff("broadcasts.send")') < patch.indexOf('action === "veto" || action === "unveto"'));
  assert.ok(patch.includes('if (issue.period_month < AUTO_FIRST_PERIOD)'), "November: no automatic publication to stop");
  assert.ok(patch.includes('{ vetoed_at: nowIso, vetoed_by: gate.userId }'));
  assert.ok(patch.includes('"journal_issue_auto_veto" : "journal_issue_auto_unveto"'));
  const unapprove = patch.slice(patch.indexOf('from = "approved";'));
  assert.ok(unapprove.indexOf("preview_sent_at") > -1 && unapprove.indexOf("Object.assign(update, { vetoed_at: nowIso, vetoed_by: gate.userId })") > -1);
});

test("the admin page: the automation line, the veto button, the anchor the e-mail links to", () => {
  const page = read("app/dashboard/admin/journal/page.tsx");
  assert.ok(page.includes("إيقاف النشر التلقائي لهذا العدد"));
  assert.ok(page.includes("إلغاء الإيقاف"));
  assert.ok(page.includes("id={`issue-${iss.id}`}"));
  assert.ok(page.includes('void issueAction(iss.id, "veto")') && page.includes('void issueAction(iss.id, "unveto")'));
  assert.ok(page.includes("autoStateAr("));
  assert.ok(page.includes("status.autoPublish.previewRecipients === 0"), "no super admin with an address → a warning");
  const get = read("app/api/v1/admin/journal/issues/route.ts");
  assert.ok(get.includes("previewRecipients: previewTo === null ? null : previewTo.length"), "a count, never an address");
  assert.equal(/text-gray-(100|200)\b/.test(page.slice(page.indexOf("autoState &&"))), false, "dark-mode gray trap");
});

test("migration 20261223_20: 48-hour check, veto check, the approval guard, a raising self-check; _verify block present", () => {
  const sql = readRoot("supabase/migrations/20261223_20_l23_journal_auto_publish.sql");
  assert.ok(sql.includes("auto_publish_at >= preview_sent_at + interval '48 hours'"));
  assert.ok(sql.includes("check (vetoed_by is null or vetoed_at is not null)"));
  assert.ok(sql.includes("new.approved_by is null"));
  assert.ok(sql.includes("set search_path = ''"));
  assert.ok(sql.includes("raise exception 'l23_journal_auto verify:%'"));
  assert.ok(/^begin;$/m.test(sql) && /^commit;$/m.test(sql));
  assert.equal(/check \([^)]*approved_by is not null/.test(sql), false, "no check reads approved_by (ON DELETE SET NULL)");
  const verify = readRoot("supabase/migrations/_verify.sql");
  assert.ok(verify.includes("-- >>> verify:l23_journal_auto") && verify.includes("-- <<< verify:l23_journal_auto"));
});

test("the n8n schedule: hourly, Riyadh time, POST to the cron route with the existing header credential, inactive, no secret", () => {
  const raw = readRoot("n8n/workflows/wf-5.1-journal-auto-publish.json");
  const wf = JSON.parse(raw) as { active: boolean; settings: { timezone: string }; nodes: Array<{ type: string; parameters: Record<string, unknown>; credentials?: Record<string, { name: string; id?: string }> }> };
  assert.equal(wf.active, false, "the integrator activates it");
  assert.equal(wf.settings.timezone, "Asia/Riyadh");
  const trigger = wf.nodes.find((n) => n.type === "n8n-nodes-base.scheduleTrigger");
  assert.ok(JSON.stringify(trigger?.parameters).includes('"5 * * * *"'));
  const http = wf.nodes.find((n) => n.type === "n8n-nodes-base.httpRequest");
  assert.equal(http?.parameters.method, "POST");
  assert.equal(http?.parameters.url, "https://nezamy.sa/api/v1/cron/journal-issue");
  assert.equal(http?.credentials?.httpHeaderAuth.name, "NZAMY cron (x-cron-secret)");
  assert.equal(raw.includes("x-cron-secret\":"), false, "the secret lives in the n8n credential only");
});
