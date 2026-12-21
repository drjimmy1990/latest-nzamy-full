/**
 * What he decides on a reviewed memo: every step replayed over the memo, so the text, the undo, the log and
 * the versions are one list.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/ai/memoReview/memoReviewState.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { MemoFinding } from "../../../lib/ai/memoReview.ts";
import {
  countsOf, cannotApply, keepDecisions, keptDecisions, logOf, memoTextOf, notesReport, openSuggestion, replay, urgentNote, type Decision,
} from "./memoReviewState.ts";

const MEMO = ["لائحة دعوى", "يستحق موكلي التعويض عن الإنهاء.", "الطلبات: إلزام المدعى عليها."];
const note = (f: Partial<MemoFinding>): MemoFinding => ({
  paragraph: 1, severity: "medium", title: "سند ناقص", why: "لا يكفي", quote: "التعويض", basis: ["S1"], action: "replace", text: "التعويض النظامي", ...f,
});
const NOTES = [
  note({}),
  note({ severity: "high", title: "دفع غائب", quote: "", action: "insert", text: "وحيث إن العقد غير محدد المدة.\nفإن الإشعار واجب." }),
  note({ severity: "low", title: "صياغة", quote: "عن الإنهاء", text: "عن إنهاء العقد", basis: [] }),
  note({ paragraph: null, title: "ملاحظة عامة", quote: "", action: "none", text: "", basis: [] }),
  note({ paragraph: 2, title: "سند من الذاكرة", quote: "", action: "none", text: "وفق المادة 999", withheld: "basis" }),
];
const texts = (d: Decision[]) => replay(MEMO, NOTES, d).lines.map((l) => l.text);

test("applying a note writes its wording in place of its quote, or adds its paragraph after", () => {
  assert.deepEqual(texts([]), MEMO);
  assert.deepEqual(texts([{ do: "apply", note: 0 }]), [MEMO[0], "يستحق موكلي التعويض النظامي عن الإنهاء.", MEMO[2]]);
  const added = replay(MEMO, NOTES, [{ do: "apply", note: 1 }]);
  assert.deepEqual(added.lines.map((l) => l.text), [MEMO[0], MEMO[1], NOTES[1].text, MEMO[2]]);
  assert.deepEqual(added.notes, ["open", "applied", "open", "open", "open"]);
  assert.equal(new Set(added.lines.map((l) => l.id)).size, 4);
});

test("two notes on one paragraph are both applied, whichever comes first", () => {
  const both = "يستحق موكلي التعويض النظامي عن إنهاء العقد.";
  assert.equal(texts([{ do: "apply", note: 0 }, { do: "apply", note: 2 }])[1], both);
  assert.equal(texts([{ do: "apply", note: 2 }, { do: "apply", note: 0 }])[1], both);
});

test("a note whose words are no longer there says why, and writes nothing", () => {
  const written: Decision[] = [{ do: "write", id: "1", text: "نص آخر", by: "hand" }];
  const state = replay(MEMO, NOTES, written);
  assert.match(cannotApply(state, NOTES, 0)!, /تغيّر/);
  assert.equal(cannotApply(replay(MEMO, NOTES, []), NOTES, 0), null);
  assert.deepEqual(texts([...written, { do: "apply", note: 0 }]), texts(written));
  const twice = replay(MEMO, NOTES, [{ do: "write", id: "1", text: "التعويض ثم التعويض", by: "hand" }]);
  assert.match(cannotApply(twice, NOTES, 0)!, /أكثر من مرة/);
  assert.match(cannotApply(replay(MEMO, NOTES, []), NOTES, 4)!, /مادة/, "a wording withheld says what it was withheld for");
  assert.ok(cannotApply(replay(MEMO, NOTES, []), NOTES, 3), "a note with no wording has nothing to apply");
});

test("a paragraph is written, emptied out of the memo, and added", () => {
  assert.equal(texts([{ do: "write", id: "2", text: " الطلبات ", by: "hand" }])[2], "الطلبات");
  const emptied = replay(MEMO, NOTES, [{ do: "write", id: "0", text: "", by: "hand" }]);
  assert.equal(memoTextOf(emptied), `${MEMO[1]}\n\n${MEMO[2]}`);
  assert.equal(emptied.lines.length, 3, "its place stays, to be written again");
  const added = replay(MEMO, NOTES, [{ do: "add", after: "2", text: "توقيع" }, { do: "write", id: "a0", text: "التوقيع", by: "hand" }]);
  assert.equal(added.lines[3].text, "التوقيع");
});

test("a note ignored is out of the way until he brings it back", () => {
  assert.equal(replay(MEMO, NOTES, [{ do: "ignore", note: 0 }]).notes[0], "ignored");
  assert.ok(cannotApply(replay(MEMO, NOTES, [{ do: "ignore", note: 0 }]), NOTES, 0));
  assert.equal(replay(MEMO, NOTES, [{ do: "ignore", note: 0 }, { do: "recall", note: 0 }]).notes[0], "open");
});

test("undo is the list without its last step, and an earlier version is the memo as it was, its notes too", () => {
  const steps: Decision[] = [{ do: "apply", note: 0 }, { do: "ignore", note: 2 }, { do: "write", id: "0", text: "لائحة", by: "hand" }];
  assert.deepEqual(texts([...steps, { do: "restore", to: 1 }]), texts(steps.slice(0, 1)));
  assert.deepEqual(replay(MEMO, NOTES, [...steps, { do: "restore", to: 0 }]).notes, NOTES.map(() => "open"));
  const again = replay(MEMO, NOTES, [...steps, { do: "restore", to: 0 }, { do: "restore", to: 3 }]);
  assert.deepEqual(again.lines.map((l) => l.text), texts(steps));
  assert.deepEqual(texts([{ do: "restore", to: 5 }]), MEMO, "a version that is not there changes nothing");
});

test("the log names every step, and which of them a version can be opened at", () => {
  const log = logOf(NOTES, [{ do: "apply", note: 0 }, { do: "ignore", note: 2 }, { do: "write", id: "1", text: "نص", by: "model", run: "r1" }, { do: "refuse", run: "r2" }, { do: "restore", to: 1 }]);
  assert.deepEqual(log.map((l) => l.changes), [true, false, true, false, true]);
  assert.match(log[0].label, /سند ناقص/);
  assert.equal(new Set(log.map((l) => l.label)).size, 5);
});

test("what stands above the memo: the most serious open note, and the counts", () => {
  const start = replay(MEMO, NOTES, []);
  assert.equal(urgentNote(start, NOTES), 1);
  assert.deepEqual(countsOf(start, NOTES), { open: 5, serious: 1, unverified: 2, applied: 0 });
  const later = replay(MEMO, NOTES, [{ do: "apply", note: 1 }, { do: "ignore", note: 2 }]);
  assert.equal(urgentNote(later, NOTES), 0);
  assert.deepEqual(countsOf(later, NOTES), { open: 3, serious: 0, unverified: 1, applied: 1 });
  assert.equal(urgentNote(replay(MEMO, [], []), []), null);
});

test("a rewriting is offered until he answers it, and only while its paragraph is as it was sent", () => {
  const edit = { runId: "r1", paragraph: MEMO[1], text: "نص أقوم", note: "", citations: [] };
  const at = (d: Decision[]) => openSuggestion(replay(MEMO, NOTES, d), d, edit)?.id ?? null;
  assert.equal(at([]), "1");
  assert.equal(at([{ do: "write", id: "1", text: "نص أقوم", by: "model", run: "r1" }]), null);
  assert.equal(at([{ do: "refuse", run: "r1" }]), null);
  assert.equal(at([{ do: "write", id: "1", text: "كتبته بنفسي", by: "hand" }]), null);
  assert.equal(openSuggestion(replay(MEMO, NOTES, []), [], null), null);
});

test("his decisions are kept in the tab, and what is not a decision is not read back", () => {
  const kept = new Map<string, string>();
  const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
  const steps: Decision[] = [{ do: "apply", note: 0 }, { do: "write", id: "1", text: "نص", by: "model", run: "r1" }, { do: "add", after: "1", text: "نص" }, { do: "restore", to: 1 }, { do: "refuse", run: "r2" }];
  assert.equal(keepDecisions(storage, "c1", steps), true);
  assert.deepEqual(keptDecisions(storage, "c1"), steps);
  assert.deepEqual(keptDecisions(storage, "c2"), []);
  keepDecisions(storage, "c1", []);
  assert.equal(kept.size, 0);
  for (const bad of ["{", "{}", '[{"do":"apply"}]', '[{"do":"write","id":1,"text":"x","by":"hand"}]', '[{"do":"other"}]', '[{"do":"apply","note":0},null]']) {
    kept.set("nzamy:memo-review:c1", bad);
    assert.deepEqual(keptDecisions(storage, "c1"), [], bad);
  }
  assert.equal(keepDecisions({ ...storage, setItem: () => { throw new Error("full"); } }, "c1", steps), false, "and he is told when they cannot be");
  assert.equal(keepDecisions(null, "c1", steps), false);
});

test("the notes' report lists each note, what he did with it and what it stands on, and is not the memo", () => {
  const report = notesReport("خلاصة", NOTES, replay(MEMO, NOTES, [{ do: "apply", note: 0 }, { do: "ignore", note: 2 }]), (n) => (n.basis.length ? "نظام العمل — المادة 77" : "غير متحقق منه"));
  assert.match(report, /ليس جزءًا من المذكرة/);
  assert.match(report, /خلاصة/);
  for (const n of NOTES) assert.ok(report.includes(n.title));
  assert.match(report, /طُبّقت/);
  assert.match(report, /تُجوهلت/);
  assert.match(report, /نظام العمل — المادة 77/);
});
