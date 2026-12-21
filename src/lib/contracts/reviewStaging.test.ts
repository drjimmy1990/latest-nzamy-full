import test from "node:test";
import assert from "node:assert/strict";
import {
  carryFlags, clauseKey, clausesChoices, clausesFromMap, clausesQuestion, mapChoices, mapClauseName, mapClauses,
  REVIEW_STAGE_COPY, reviewTurn, startingSkip, stillSkipped, unmentioned, type MapClause,
} from "./reviewStaging.ts";

const MAP: MapClause[] = [
  { ref: "البند ٤", title: "المسؤولية", category: "liability", mandatory: { status: "breach", basis: "المادة ١٧٣ من نظام المعاملات المدنية", note: "إعفاء من الغش" } },
  { ref: "البند ٩", title: "الإنهاء", category: "termination" },
  { ref: "البند ١٤", title: "الاختصاص", category: "dispute", mandatory: { status: "check" } },
];
const CHECKED = [{ cited: "المادة ١٧٣ من نظام المعاملات المدنية", law: "نظام المعاملات المدنية", article: 173, status: "ok" }];
const mapRun = (over: Record<string, unknown> = {}) => ({
  input: { stage: "map", mode: "full", represented_party: "العميل", concerns: null, contract_type: "خدمات", contract_text: "نص العقد" },
  output: { stage: "map", summary: "عقد", map: MAP, citation_check: CHECKED },
  status: "succeeded",
  ...over,
});

test("turns: the map first, then the clauses once; a tab without stages still gets its one-run review", () => {
  assert.equal(reviewTurn({ stage: "map" }, 0, []), null);
  assert.equal(reviewTurn({}, 0, []), null);
  assert.equal(reviewTurn({ stage: "clauses" }, 0, []), REVIEW_STAGE_COPY.firstStep, "never a free review without a paid map");
  assert.equal(reviewTurn({ stage: "clauses" }, 1, [mapRun()]), null);
  assert.equal(reviewTurn({ stage: "clauses" }, 1, [mapRun({ status: "running", output: null })]), REVIEW_STAGE_COPY.waitMap);
  assert.equal(reviewTurn({ stage: "map" }, 1, [mapRun()]), REVIEW_STAGE_COPY.done);
  assert.equal(reviewTurn({}, 1, [mapRun()]), REVIEW_STAGE_COPY.done);
  assert.equal(reviewTurn({ stage: "clauses" }, 2, [mapRun(), mapRun({ output: { summary: "تقرير" } })]), REVIEW_STAGE_COPY.done, "a second free review is refused");
  assert.equal(reviewTurn({ stage: "clauses" }, 2, [mapRun(), mapRun({ status: "running", output: null })]), REVIEW_STAGE_COPY.running);
  // An older workflow answered the first turn with the whole report: there is nothing left to run.
  assert.equal(reviewTurn({ stage: "clauses" }, 1, [mapRun({ output: { summary: "تقرير", clauses: [] } })]), REVIEW_STAGE_COPY.done);
});

test("the second run reads the stored contract, party and map — never the browser's", () => {
  const r = clausesFromMap(
    { stage: "clauses", skip: [1], note: " ركّز على الإنهاء ", contract_text: "عقد آخر", represented_party: "المورّد", approved: [{ ref: "x" }] },
    [mapRun()],
  );
  assert.ok(r.ok);
  assert.equal(r.input.contract_text, "نص العقد");
  assert.equal(r.input.represented_party, "العميل");
  assert.equal(r.input.stage, "clauses");
  assert.equal(r.input.note, "ركّز على الإنهاء");
  assert.deepEqual((r.input.approved as MapClause[]).map((c) => c.ref), ["البند ٤", "البند ١٤"]);
  assert.deepEqual(r.input.skipped, ["البند ٩ — الإنهاء"]);
});

test("a flag goes on without a reference the library did not confirm: the second run would be refused for it", () => {
  const map = [{ ...MAP[0], mandatory: { status: "breach" as const, basis: "المادة ٩٩٩ من نظام العمل", note: "تخالف المادة ٩٩٩ من نظام العمل" } }];
  const r = clausesFromMap({ stage: "clauses" }, [mapRun({ output: { stage: "map", map, citation_check: CHECKED } })]);
  assert.ok(r.ok);
  assert.deepEqual((r.input.approved as MapClause[])[0].mandatory, { status: "breach" });
  const kept = clausesFromMap({ stage: "clauses" }, [mapRun()]);
  assert.ok(kept.ok);
  assert.deepEqual((kept.input.approved as MapClause[])[0].mandatory, MAP[0].mandatory);
});

test("a flagged clause cannot be left out, and one clause at least stays", () => {
  const r = clausesFromMap({ stage: "clauses", skip: [0, 1, 2] }, [mapRun()]);
  assert.ok(r.ok);
  assert.deepEqual((r.input.approved as MapClause[]).map((c) => c.ref), ["البند ٤", "البند ١٤"]);
  const plain = mapRun({ output: { stage: "map", summary: "عقد", map: [MAP[1]] } });
  assert.deepEqual(clausesFromMap({ stage: "clauses", skip: [0] }, [plain]), { ok: false, error: REVIEW_STAGE_COPY.keepOne });
  assert.deepEqual(clausesFromMap({ stage: "map" }, []), { ok: true, input: { stage: "map" } });
});

test("clauseKey: the same clause however its number is written", () => {
  for (const v of ["البند ٤", "بند 4", "4.", "المادة ٤", "البند (4)"]) assert.equal(clauseKey(v), "4", v);
  assert.equal(clauseKey("البند الرابع"), "الرابع");
  assert.notEqual(clauseKey("البند 4"), clauseKey("البند 14"));
});

test("carryFlags: a flag the reply lost or softened comes back; one it kept is left as written", () => {
  const out = carryFlags([{ ref: "4", risk: "low", level: "low", issue: "ملاحظة" }, { ref: "البند 14", risk: "low", mandatory: { status: "breach", basis: "أ" } }], MAP);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0].mandatory, MAP[0].mandatory);
  assert.deepEqual(out[1].mandatory, { status: "breach", basis: "أ" }, "a stronger flag of the second stage stands");
  const softened = carryFlags([{ ref: "البند ٤", mandatory: { status: "check" } }], [MAP[0]]);
  assert.equal((softened[0].mandatory as { status: string }).status, "breach");
});

test("carryFlags: a flagged clause the reply dropped is added, so the card cannot clear it", () => {
  const out = carryFlags([{ ref: "البند ٩", risk: "low", issue: "س" }], MAP);
  assert.deepEqual(out.map((c) => [c.ref, c.level, (c.mandatory as { status: string } | undefined)?.status]), [
    ["البند ٩", undefined, undefined], ["البند ٤", "high", "breach"], ["البند ١٤", "medium", "check"],
  ]);
  assert.equal(out[1].issue, "إعفاء من الغش");
  assert.ok(String(out[2].issue).length > 10);
  assert.deepEqual(carryFlags([{ ref: "1" }], undefined), [{ ref: "1" }]);
});

test("mapClauses and the second stage's search: the flagged clauses lead, no party name", () => {
  assert.equal(mapClauses({ summary: "تقرير", clauses: [] }), null);
  assert.equal(mapClauses({ stage: "map", map: [] }), null);
  const q = clausesQuestion({ represented_party: "شركة النور", contract_type: "خدمات", concerns: null, approved: MAP }).join("\n");
  assert.doesNotMatch(q, /النور/);
  assert.ok(q.indexOf("إعفاء من الغش") < q.indexOf("الإنهاء"));
});

test("carryFlags: two clauses of one number — the flag goes on one of them, once", () => {
  const out = carryFlags([{ ref: "البند ٤" }, { ref: "بند 4", mandatory: { status: "breach" } }], [MAP[0]]);
  assert.deepEqual(out.map((c) => !!c.mandatory), [false, true]);
  const raised = carryFlags([{ ref: "البند ٤" }, { ref: "بند 4", mandatory: { status: "check" } }], [MAP[0]]);
  assert.deepEqual(raised.map((c) => (c.mandatory as { status: string } | undefined)?.status), [undefined, "breach"]);
});

test("the choices: three modes, one to four known axes, the user's own decisions only", () => {
  const cats = ["payment", "liability", "termination", "dispute", "ip"];
  assert.deepEqual(mapChoices({ stage: "map" }, cats), { ok: true, input: { stage: "map", mode: "full" } });
  assert.deepEqual(mapChoices({ mode: "quick", focus: ["payment"] }, cats), { ok: true, input: { stage: "map", mode: "quick" } });
  assert.deepEqual(mapChoices({ mode: "focused", focus: ["payment", "payment", "ip"] }, cats), { ok: true, input: { stage: "map", mode: "focused", focus: ["payment", "ip"] } });
  assert.equal(mapChoices({ mode: "playbook" }, cats).ok, false);
  for (const focus of [undefined, [], ["x"], cats]) assert.deepEqual(mapChoices({ mode: "focused", focus }, cats), { ok: false, error: REVIEW_STAGE_COPY.focus });
  assert.deepEqual(clausesChoices({ skip: [2, 2], note: "  ", contract_text: "عقد آخر" }), { ok: true, input: { stage: "clauses", skip: [2], note: null } });
  for (const bad of [{ skip: ["1"] }, { skip: [-1] }, { skip: "1" }, { note: 5 }]) assert.equal(clausesChoices(bad).ok, false);
  assert.deepEqual(clausesChoices({ note: "س".repeat(1001) }), { ok: false, error: REVIEW_STAGE_COPY.note });
});

test("startingSkip: «الفحص البؤري» unticks what is outside its axes, never a flagged clause, never everything", () => {
  assert.deepEqual(startingSkip(MAP, "focused", ["payment"]), [1]);
  assert.deepEqual(startingSkip(MAP, "focused", ["termination"]), []);
  assert.deepEqual(startingSkip(MAP, "full", undefined), []);
  assert.deepEqual(startingSkip([MAP[1]], "focused", ["payment"]), []);
});

test("stillSkipped: a clause the user left out but the reply reviewed anyway is in the report, not in the list of what is not", () => {
  const skipped = ["البند ٩ — الإنهاء", "البند ١٢ — الإشعارات", "التمهيد"];
  assert.deepEqual(stillSkipped([{ ref: "بند 9" }], skipped), ["البند ١٢ — الإشعارات", "التمهيد"]);
  assert.deepEqual(stillSkipped([{ ref: "التمهيد" }], skipped), ["البند ٩ — الإنهاء", "البند ١٢ — الإشعارات"]);
  assert.deepEqual(stillSkipped([{ ref: "" }], undefined), []);
});

test("unmentioned: the approved clauses the report is silent on", () => {
  assert.deepEqual(unmentioned([{ ref: "4" }, { ref: "البند ١٤" }], MAP), ["البند ٩ — الإنهاء"]);
  assert.equal(mapClauseName({ ref: "التمهيد", title: "التمهيد" }), "التمهيد");
});
