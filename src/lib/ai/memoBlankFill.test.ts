/**
 * memoBlankFill.test.ts — owner س١٤ (batch l23 «sayegh»): the blank-fill rules.
 *
 *   F1  every blank is listed once, in findMemoBlanks' order, with its sentence
 *       (the dots of other blanks are not sentence ends); citation markers
 *       [S1] / [1] are not blanks.
 *   F2  the Najiz copy's repeat of a memo sentence shares the memo blank's
 *       group (one value), two blanks in one sentence do not; a short sentence
 *       is never grouped.
 *   F3  the values: count must match; brackets, control / bidi characters and
 *       over-long values are refused; spaces squashed; empty → null.
 *   F4  filling writes a COPY (the original is unchanged), leaves a null blank
 *       as it was, recomputes court_ready (true only with no blank left), and
 *       outputWithFill hands an export the filled memo, so memoExportRefusal
 *       clears exactly when the last blank is filled.
 *   F5  more than MAX_FILL_BLANKS → tooMany, nothing listed.
 *   F6  the notice now points to the fill screen and names nothing internal.
 *
 * NEGATIVE CONTROLS (each run once by hand, seen red, restored):
 *   NC1 checkFillValues without the bracket test → F3 fails («[S1]» accepted).
 *   NC2 outputWithFill without its courtReadiness recompute (keep the stored
 *       court_ready) → F4 fails (the filled memo still refused).
 *   NC3 sentenceAround without the mask (boundaries read on the raw text) →
 *       F2 fails (the second blank's sentence starts inside «[....]»).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/memoBlankFill.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  FILL_COPY,
  FILL_VALUE_MAX,
  MAX_FILL_BLANKS,
  checkFillValues,
  fillMemoBlanks,
  listMemoBlanks,
  memoPlainText,
  outputWithFill,
} from "./memoBlankFill.ts";
import { findMemoBlanks, memoExportRefusal } from "./memoBlanks.ts";

const MEMO = {
  title: "لائحة اعتراض على الحكم رقم [....]",
  preamble: "إلى فضيلة رئيس محكمة الاستئناف بالرياض",
  sections: [
    { heading: "الوقائع", body: "في تاريخ [....] أبرم الطرفان عقداً. وقام المدعى عليه بتاريخ [....] بالإخلال [S1]. وبلغت المطالبة [يحتاج تحقق] ريال." },
    { heading: "الأسانيد", body: "نصت المادة [1] على ذلك [S2]." },
  ],
  requests: ["إلزام المدعى عليه بدفع مبلغ [....] ريال", "إلغاء الحكم"],
  najiz: { text: "في تاريخ [....] أبرم الطرفان عقداً.", chars: 30, over_limit: false, markers_kept: true },
  cited: ["S1", "S2"],
  pipeline: "v2",
  court_ready: false,
  blanks: [],
};

test("F1: every blank once, in findMemoBlanks' order, with its own sentence; [S1] / [1] are not blanks", () => {
  const { slots, total, tooMany } = listMemoBlanks(MEMO);
  assert.equal(tooMany, false);
  assert.equal(total, 6);
  assert.deepEqual(
    slots.map((s) => [s.where, s.marker]),
    findMemoBlanks(MEMO).map((b) => [b.where, b.marker]),
    "the same order and kinds as findMemoBlanks",
  );
  assert.equal(slots[0].where, "title");
  assert.equal(slots[0].before, "لائحة اعتراض على الحكم رقم ");
  // the second blank of section 1: its sentence starts after «عقداً.», not inside the first «[....]»
  const second = slots[2];
  assert.equal(second.where, "section:1");
  assert.equal(second.before, "وقام المدعى عليه بتاريخ ");
  assert.equal(second.after, " بالإخلال [S1].");
  assert.equal(slots[3].marker, "needs_check");
  assert.equal(slots[3].before, "وبلغت المطالبة ");
  assert.equal(slots[4].where, "request:1");
  assert.equal(slots[5].where, "najiz");
  assert.equal(slots[1].after, " أبرم الطرفان عقداً.");
  assert.equal(listMemoBlanks({ title: "المادة [1] والمصدر [S1]", sections: [], requests: [] }).total, 0, "markers are not blanks");
});

test("F2: the Najiz copy shares the memo blank's group; two blanks of one sentence and a short sentence do not", () => {
  const { slots } = listMemoBlanks(MEMO);
  assert.equal(slots[5].group, slots[1].group, "the Najiz repeat of «في تاريخ [....] أبرم الطرفان عقداً.»");
  assert.equal(slots[1].group, 1);
  assert.notEqual(slots[2].group, slots[1].group);
  const two = listMemoBlanks({ title: "بين [....] و[....] في المحكمة العامة بالرياض", sections: [], requests: [] });
  assert.notEqual(two.slots[0].group, two.slots[1].group, "same sentence, another place");
  // the dots of the first blank are not a sentence end for the second (NC3)
  assert.equal(two.slots[1].before, "بين [....] و");
  assert.equal(two.slots[0].after, " و[....] في المحكمة العامة بالرياض");
  const short = listMemoBlanks({ title: "[....]", sections: [{ heading: "[....]", body: "" }], requests: [] });
  assert.deepEqual(short.slots.map((s) => s.group), [0, 1], "a bare blank is never grouped");
});

test("F3: the values — count, brackets, control characters, length; squashed; empty → null", () => {
  assert.deepEqual(checkFillValues(["  ١٤٤٧/٥/١٠ ", "", null, "مائة   ألف"], 4), { ok: true, values: ["١٤٤٧/٥/١٠", null, null, "مائة ألف"] });
  assert.equal((checkFillValues(["a"], 2) as { ok: false }).ok, false);
  assert.equal((checkFillValues("a", 1) as { ok: false }).ok, false);
  assert.equal((checkFillValues([3], 1) as { ok: false }).ok, false);
  for (const bad of ["[S1]", "قيمة [....]", "［x］", "]"]) {
    const r = checkFillValues([bad], 1);
    assert.deepEqual(r, { ok: false, error: FILL_COPY.bracket, index: 0 }, bad);
  }
  assert.deepEqual(checkFillValues(["a\u0007"], 1), { ok: false, error: FILL_COPY.control, index: 0 });
  assert.deepEqual(checkFillValues(["‮abc"], 1), { ok: false, error: FILL_COPY.control, index: 0 }, "a bidi override");
  assert.deepEqual(checkFillValues(["x".repeat(FILL_VALUE_MAX + 1)], 1), { ok: false, error: FILL_COPY.long, index: 0 });
  assert.equal(checkFillValues(["x".repeat(FILL_VALUE_MAX)], 1).ok, true);
  assert.deepEqual(checkFillValues(["سطر\nثانٍ"], 1), { ok: true, values: ["سطر ثانٍ"] }, "a new line is a space");
});

test("F4: the fill writes a copy, keeps a null blank, recomputes court_ready; the export clears only when the last blank is filled", () => {
  const before = JSON.stringify(MEMO);
  const partial = fillMemoBlanks(MEMO, ["١٢٣٤", "١٤٤٧/٠١/٠١", null, "٥٠٠٠٠", "٥٠٠٠٠", "١٤٤٧/٠١/٠١"]);
  assert.equal(JSON.stringify(MEMO), before, "the original memo is unchanged");
  assert.equal(partial.total, 6);
  assert.equal(partial.left, 1);
  assert.equal(partial.court_ready, false);
  assert.equal(partial.filled.title, "لائحة اعتراض على الحكم رقم ١٢٣٤");
  const body = (partial.filled.sections as Array<{ body: string }>)[0].body;
  assert.equal(body, "في تاريخ ١٤٤٧/٠١/٠١ أبرم الطرفان عقداً. وقام المدعى عليه بتاريخ [....] بالإخلال [S1]. وبلغت المطالبة ٥٠٠٠٠ ريال.");
  assert.equal((partial.filled.najiz as { text: string; chars: number }).text, "في تاريخ ١٤٤٧/٠١/٠١ أبرم الطرفان عقداً.");
  assert.equal("pipeline" in partial.filled, false, "only the memo's own keys");
  const stillRefused = outputWithFill(MEMO, partial);
  assert.ok(memoExportRefusal(stillRefused), "one blank left → still refused");

  const full = fillMemoBlanks(MEMO, ["١٢٣٤", "١٤٤٧/٠١/٠١", "١٤٤٧/٠٢/٠١", "٥٠٠٠٠", "٥٠٠٠٠", "١٤٤٧/٠١/٠١"]);
  assert.equal(full.left, 0);
  assert.equal(full.court_ready, true);
  const merged = outputWithFill(MEMO, full) as Record<string, unknown>;
  assert.equal(memoExportRefusal(merged), null, "no blank left → the export may go ahead");
  assert.equal(merged.court_ready, true);
  assert.equal(merged.pipeline, "v2", "the rest of the output is kept");
  assert.deepEqual(merged.cited, ["S1", "S2"]);
  assert.equal(outputWithFill(MEMO, null), MEMO, "no fill → the output as stored");
  // the text export
  const text = memoPlainText(full.filled);
  assert.ok(text.startsWith("لائحة اعتراض على الحكم رقم ١٢٣٤"));
  assert.match(text, /الطلبات\n١\. إلزام المدعى عليه بدفع مبلغ ٥٠٠٠٠ ريال\n٢\. إلغاء الحكم$/);
  assert.ok(!/\[\.\.\.\.\]/.test(text));
});

test("F5: a memo with more blanks than the screen takes is refused whole", () => {
  const many = { title: "", sections: [{ heading: "ب", body: "[....] ".repeat(MAX_FILL_BLANKS + 1) }], requests: [] };
  const r = listMemoBlanks(many);
  assert.equal(r.tooMany, true);
  assert.equal(r.total, MAX_FILL_BLANKS + 1);
  assert.deepEqual(r.slots, []);
  assert.deepEqual(listMemoBlanks(null), { slots: [], total: 0, tooMany: false });
});

test("F6: the notice points to the fill screen and names nothing internal", () => {
  const m = memoExportRefusal({ court_ready: false, blanks: [{}, {}] })!;
  assert.match(m, /تعبئة الفراغات/);
  assert.ok(!/n8n|Gemini|v2|sayegh|الصائغ v2/i.test(m));
  for (const c of Object.values(FILL_COPY)) assert.ok(!/n8n|Gemini|v2|sayegh/i.test(c), c);
});
