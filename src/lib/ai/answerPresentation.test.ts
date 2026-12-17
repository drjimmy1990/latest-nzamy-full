/**
 * answerPresentation.test.ts — owner v3 (09 item 3, «قرار أحدث صريح»): an
 * individual gets a practical answer with no article or principle texts, no
 * source lists and no citation links; the professional keeps everything. The
 * policy fails closed; the strip never touches the stored row.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/answerPresentation.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { fakeDb } from "../payments/fakeDb.test-helper.ts";
import {
  answerPresentationFor,
  isPracticalOutput,
  practicalProgressEvents,
  practicalRunView,
  practicalText,
  progressBodyFor,
  presentRunFor,
  presentationFromProfileRead,
  readViewerPresentation,
  sourcePreviewAllowedFor,
} from "./answerPresentation.ts";

test("policy (owner v9, 16 Dec 2026, OWN16-09): only a lawyer, a law firm and the staff get full", () => {
  for (const t of ["lawyer", "firm", "admin"]) assert.equal(answerPresentationFor(t), "full", t);
  for (const t of ["individual", "corporate", "micro", "government", "ngo", "provider"]) {
    assert.equal(answerPresentationFor(t), "practical", t);
  }
});

test("policy fails closed: guest, null, empty, unknown and odd values are all practical", () => {
  for (const t of [null, undefined, "", " ", "Lawyer", "LAWYER", "consultant-x", "guest", "anon", 7, {}, ["lawyer"], true]) {
    assert.equal(answerPresentationFor(t), "practical", JSON.stringify(t));
  }
});

test("a profile read: an error, no row or no type is practical; a lawyer row is full", () => {
  assert.equal(presentationFromProfileRead({ data: { user_type: "lawyer" }, error: null }), "full");
  assert.equal(presentationFromProfileRead({ data: { user_type: "individual" }, error: null }), "practical");
  assert.equal(presentationFromProfileRead({ data: { user_type: "lawyer" }, error: { code: "500" } }), "practical", "a failed read");
  assert.equal(presentationFromProfileRead({ data: null, error: null }), "practical", "no row");
  assert.equal(presentationFromProfileRead({ data: {}, error: null }), "practical", "null type");
  assert.equal(presentationFromProfileRead(null), "practical");
  assert.equal(presentationFromProfileRead(undefined), "practical");
});

test("readViewerPresentation: the viewer's own profile; every failure is practical", async () => {
  const db = (r: { data?: unknown; error?: { code: string; message: string } }) => fakeDb((q) => (q.table === "profiles" ? r : {}));
  const lawyer = db({ data: { user_type: "lawyer" } });
  assert.equal(await readViewerPresentation(lawyer.client, "u-1"), "full");
  assert.deepEqual(lawyer.log[0].filters, [["eq", "id", "u-1"]]);
  assert.equal(await readViewerPresentation(db({ data: { user_type: "individual" } }).client, "u-1"), "practical");
  assert.equal(await readViewerPresentation(db({ data: null }).client, "u-1"), "practical");
  assert.equal(await readViewerPresentation(db({ error: { code: "42P01", message: "x" } }).client, "u-1"), "practical");
  const throwing = { from: () => { throw new Error("down"); } } as never;
  assert.equal(await readViewerPresentation(throwing, "u-1"), "practical");
});

test("practicalText: every marker form goes, plain law names and article numbers stay", () => {
  assert.equal(practicalText("للعامل أجر إضافي [S1] وفق المادة ١٠٧ من نظام العمل [S2][S3]."), "للعامل أجر إضافي وفق المادة ١٠٧ من نظام العمل.");
  assert.equal(practicalText("نص [S1, S2] ثم [S١] ثم 【S4】 ثم [s05]."), "نص ثم ثم ثم.");
  assert.equal(practicalText(""), "");
});

const STORED = () => ({
  id: "11111111-2222-4333-8444-555555555555",
  tool: "quick-answer",
  status: "succeeded",
  output: {
    answer: "يحق لك الفسخ [S1] بعد الإنذار [S2، S3].",
    ungrounded: false,
    followups: ["متى ينتهي العقد؟"],
    consulted_sources: [{ kind: "principle", id: "p-9", title: "مبدأ ٩" }],
  },
  citations: [
    { sid: "S1", kind: "article", id: "labor__art-80", title: "نظام العمل — المادة ٨٠", url: "/laws/labor#labor__art-80", status: "in_force" },
  ],
});

test("practicalRunView: no markers, no citations, no source keys; the stored row is untouched", () => {
  const row = STORED();
  const before = JSON.stringify(row);
  const view = practicalRunView(row);
  assert.equal(JSON.stringify(row), before, "the stored row keeps its sources");
  assert.deepEqual(view.citations, []);
  const out = view.output as Record<string, unknown>;
  assert.equal(out.answer, "يحق لك الفسخ بعد الإنذار.");
  assert.equal(out.consulted_sources, undefined);
  assert.deepEqual(out.followups, ["متى ينتهي العقد؟"]);
  assert.equal(out.practical, true);
  assert.equal(isPracticalOutput(out), true);
  const text = JSON.stringify(view);
  assert.doesNotMatch(text, /\[S\d|labor__art|\/laws\/|مبدأ ٩/);
});

test("practicalRunView: the simplified contract's citation check and cited list go, nested markers too", () => {
  const row = {
    tool: "simple-contract",
    output: {
      title: "عقد إيجار",
      sections: [{ heading: "البند الأول", body: "يلتزم المستأجر [S1] بالسداد." }],
      cited: [{ law: "نظام", article: 3 }],
      citation_check: [{ cited: "المادة ٣", law: "نظام", article: 3, status: "ok", url: "/laws/x#y" }],
      notice: "هذا نموذج مبسّط استرشادي",
      notice_href: "/services/contracts",
    },
    citations: [{ sid: "S1" }],
  };
  const view = practicalRunView(row);
  const out = view.output as Record<string, unknown>;
  assert.equal(out.citation_check, undefined);
  assert.equal(out.cited, undefined);
  assert.deepEqual(out.sections, [{ heading: "البند الأول", body: "يلتزم المستأجر بالسداد." }]);
  assert.equal(out.notice_href, "/services/contracts", "the app's own link to a lawyer stays");
  assert.deepEqual(view.citations, []);
});

test("presentRunFor: a professional's reply is the very same object", () => {
  const row = STORED();
  assert.equal(presentRunFor(row, row.tool, "full"), row);
});

test("presentRunFor: the library assistant is exempt (the separate «library for professionals» item)", () => {
  const row = { ...STORED(), tool: "library-assistant" };
  assert.equal(presentRunFor(row, row.tool, "practical"), row);
  assert.equal(presentRunFor(row, "library-assistant", "practical"), row);
});

test("presentRunFor: a practical reply with no output or a failed run stays safe", () => {
  const failed = { status: "failed", output: null, citations: null, error_code: "timeout" };
  const view = presentRunFor(failed, "quick-answer", "practical");
  assert.equal(view.output, null);
  assert.deepEqual(view.citations, []);
  assert.equal(view.error_code, "timeout");
  const refusal = { error: "رصيدك لا يكفي", code: "insufficient_points" };
  assert.deepEqual(presentRunFor(refusal, "quick-answer", "practical"), refusal, "a refusal carries no output or citations to add");
  assert.equal(isPracticalOutput(null), false);
  assert.equal(isPracticalOutput({ practical: "true" }), false);
});

test("practicalProgressEvents: the found texts' titles are dropped for a practical viewer only", () => {
  const events = [
    { id: 1, kind: "query", label: "فسخ عقد الإيجار" },
    { id: 2, kind: "law", label: "نظام العمل — المادة ٨٠" },
    { id: 3, kind: "principle", label: "مبدأ ٩" },
    { id: 4, kind: "step", label: "يكتب الناتج" },
  ];
  assert.deepEqual(practicalProgressEvents(events, "practical").map((e) => e.id), [1, 4]);
  assert.equal(practicalProgressEvents(events, "full"), events);
});

test("sourcePreviewAllowedFor: a practical viewer previews only what the library assistant cited", () => {
  assert.equal(sourcePreviewAllowedFor([{ tool: "quick-answer" }], "practical"), false);
  assert.equal(sourcePreviewAllowedFor([{ tool: "floating" }, { tool: "simple-contract" }], "practical"), false);
  assert.equal(sourcePreviewAllowedFor([{ tool: "quick-answer" }, { tool: "library-assistant" }], "practical"), true);
  assert.equal(sourcePreviewAllowedFor([{ tool: "quick-answer" }], "full"), true);
  assert.equal(sourcePreviewAllowedFor([], "full"), false);
});

test("progressBodyFor: a practical viewer's waiting screen loses the found texts' titles, a library run keeps them", async () => {
  const body = () => ({
    status: "running",
    events: [
      { id: 1, kind: "query", label: "فسخ عقد" },
      { id: 2, kind: "law", label: "نظام العمل — المادة ٨٠" },
      { id: 3, kind: "principle", label: "مبدأ ٩" },
    ],
  });
  const db = (userType: string | null, tool: string | null, toolError = false) =>
    fakeDb((q) => {
      if (q.table === "profiles") return { data: userType ? { user_type: userType } : null };
      if (q.table === "ai_runs") return toolError ? { error: { code: "500", message: "x" } } : { data: tool ? { tool } : null };
      return {};
    });
  const ind = db("individual", "quick-answer");
  const out = await progressBodyFor(ind.client, "u-1", "r-1", body());
  assert.deepEqual((out.events as Array<{ id: number }>).map((e) => e.id), [1]);
  assert.equal(out.status, "running");
  const runRead = ind.log.find((q) => q.table === "ai_runs")!;
  assert.deepEqual(runRead.filters, [["eq", "id", "r-1"], ["eq", "user_id", "u-1"]], "only his own run");

  const lawyerBody = body();
  assert.equal(await progressBodyFor(db("lawyer", "quick-answer").client, "u-1", "r-1", lawyerBody), lawyerBody);
  const libBody = body();
  assert.equal(await progressBodyFor(db("individual", "library-assistant").client, "u-1", "r-1", libBody), libBody, "the library item");
  const failed = await progressBodyFor(db("individual", null, true).client, "u-1", "r-1", body());
  assert.deepEqual((failed.events as unknown[]).length, 1, "a failed tool read hides them");
  const noProfile = await progressBodyFor(db(null, "quick-answer").client, "u-1", null, body());
  assert.deepEqual((noProfile.events as unknown[]).length, 1, "no profile, no run id: hidden");

  const quiet = { status: "running", events: [{ id: 1, kind: "step", label: "يكتب" }] };
  const none = db("individual", "quick-answer");
  assert.equal(await progressBodyFor(none.client, "u-1", "r-1", quiet), quiet);
  assert.equal(none.log.length, 0, "no title to hide: no read at all");
  const refusal = { error: "غير موجود" };
  assert.equal(await progressBodyFor(none.client, "u-1", "r-1", refusal), refusal);
});
