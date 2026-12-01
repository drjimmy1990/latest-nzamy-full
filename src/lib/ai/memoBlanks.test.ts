/**
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/memoBlanks.test.ts
 * l21 T09 (owner س٢٢٥): a memo with [....] or [يحتاج تحقق] is not court-ready, and its export is refused.
 * NEGATIVE CONTROL: make textBlanks return [] → the «blank» / «needs_check» / court_ready=false asserts fail.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { courtReadiness, findMemoBlanks, memoExportRefusal, textBlanks, MAX_LISTED_BLANKS } from "./memoBlanks.ts";

test("the two markers are found in every shape the drafter writes them; citations and notes are not blanks", () => {
  assert.deepEqual(textBlanks("في تاريخ [....] قدّم"), ["blank"]);
  assert.deepEqual(textBlanks("[..] و[ ... ] و[…] و[… …]"), ["blank", "blank", "blank", "blank"]);
  assert.deepEqual(textBlanks("المبلغ [يحتاج تحقق] ثم [يحتاج  إلى تحقق]"), ["needs_check", "needs_check"]);
  assert.deepEqual(textBlanks("أولاً [يحتاج تحقق] ثم [....]"), ["needs_check", "blank"], "in order of appearance");
  // red controls: none of these is a blank
  for (const t of ["نص [S1] و[S12]", "حاشية [1]", "[.]", "[نص]", "[المدعي]", "", "بلا أقواس"]) {
    assert.deepEqual(textBlanks(t), [], t);
  }
  assert.deepEqual(textBlanks(42), []);
});

test("findMemoBlanks walks title, preamble, sections, requests and the Najiz copy, and says where", () => {
  const memo = {
    title: "لائحة [....]",
    preamble: "إلى المحكمة",
    sections: [{ heading: "الوقائع", body: "في [....] و[يحتاج تحقق]" }, { heading: "الأسانيد", body: "سند [S1]" }],
    requests: ["إلزامه بمبلغ [....]"],
    najiz: { text: "نسخة [يحتاج تحقق]" },
    lawyer_notes: { adversary: { verdict: "[....]" } },
  };
  assert.deepEqual(findMemoBlanks(memo), [
    { where: "title", marker: "blank" },
    { where: "section:1", marker: "blank" },
    { where: "section:1", marker: "needs_check" },
    { where: "request:1", marker: "blank" },
    { where: "najiz", marker: "needs_check" },
  ]);
  assert.deepEqual(findMemoBlanks(null), []);
  const many = { title: "", sections: [{ heading: "x", body: "[....] ".repeat(MAX_LISTED_BLANKS + 20) }], requests: [] };
  assert.equal(findMemoBlanks(many).length, MAX_LISTED_BLANKS);
});

test("court_ready: true only with no blank; the workflow can make it stricter, never clear a blank", () => {
  const clean = { title: "لائحة", sections: [{ heading: "أ", body: "نص [S1]" }], requests: ["طلب"] };
  const dirty = { ...clean, requests: ["طلب [....]"] };
  assert.deepEqual(courtReadiness(clean), { court_ready: true, blanks: [] });
  assert.equal(courtReadiness(clean, false).court_ready, false, "the workflow said false");
  assert.equal(courtReadiness(dirty, true).court_ready, false, "a workflow's true does not clear a blank");
  assert.equal(courtReadiness(dirty).blanks.length, 1);
});

test("memoExportRefusal: only court_ready === false refuses; the message counts the blanks in Arabic", () => {
  assert.equal(memoExportRefusal({ court_ready: true, blanks: [] }), null);
  assert.equal(memoExportRefusal({ title: "L14 memo without the field" }), null, "an L14 / older output is unchanged");
  assert.equal(memoExportRefusal(null), null);
  const one = memoExportRefusal({ court_ready: false, blanks: [{ where: "title", marker: "blank" }] })!;
  assert.match(one, /غير جاهزة للتقديم/);
  assert.match(one, /فراغ واحد/);
  assert.match(memoExportRefusal({ court_ready: false, blanks: [{}, {}] })!, /فراغان/);
  assert.match(memoExportRefusal({ court_ready: false, blanks: [{}, {}, {}] })!, /٣ فراغات/);
  assert.match(memoExportRefusal({ court_ready: false, blanks: Array(11).fill({}) })!, /١١ فراغاً/);
  assert.match(memoExportRefusal({ court_ready: false })!, /فيها مواضع/);
  for (const m of [one]) assert.ok(!/n8n|Gemini|v2|sayegh/i.test(m), "no internal name in the message");
});
