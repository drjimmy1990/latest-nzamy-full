/**
 * l28 Track L (owner item ٨) — the letterhead on exports: the pure half.
 *
 *   - letterheadExportChoice: with the toggle «على الورق المروّس الرسمي» ON,
 *     the export uses the letterhead only when there is one to print; an
 *     error, or an identity with no name, falls back to the plain pair WITH a
 *     note, so a plain file is never taken for a letterhead one and an empty
 *     header is never printed. OFF is the plain pair.
 *   - the structured tools' documents as blocks: contracts-pro (bilingual in
 *     the order of its text) and the integrated drafter's memo.
 *   - the quick answer's ungrounded label leads every export of the answer,
 *     the letterhead's included (the label rides in the exported text).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/docx/l28-letterhead.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { strFromU8 } from "fflate";
import {
  exportableBlocks, letterheadExportChoice, letterheadIdentityUsable, letterheadScopesFor,
  LETTERHEAD_EMPTY_AR, LETTERHEAD_FALLBACK_AR,
} from "./exportPolicy.ts";
import { resultBlocks } from "./plainDocx.ts";
import { buildLetterheadDocx } from "./letterheadDocx.ts";
import { assertPackageOpens } from "./packageCheck.testkit.ts";
import { contractsProBlocks, contractsProText, type ContractsProDraft } from "../../components/contracts/contractsProRun.ts";
import { sayeghV2Memo, sayeghV2MemoBlocks } from "../../components/ai/sayegh/sayeghV2View.ts";
import { memoPlainText } from "../ai/memoBlankFill.ts";
import { QUICK_ANSWER_UNGROUNDED_LABEL, quickAnswerExportText } from "../../app/ai/assistant/_quickAnswer.ts";

const NAMED = { nameAr: "مكتب العدل للمحاماة", nameEn: "" };

test("letterheadIdentityUsable: a name in either language; never an empty header", () => {
  assert.equal(letterheadIdentityUsable(NAMED), true);
  assert.equal(letterheadIdentityUsable({ nameAr: "", nameEn: "Al-Adl Law" }), true);
  assert.equal(letterheadIdentityUsable({ nameAr: "  ", nameEn: "\n" }), false);
  assert.equal(letterheadIdentityUsable(null), false);
  assert.equal(letterheadIdentityUsable(undefined), false);
});

test("letterheadExportChoice: OFF → the plain pair, no note", () => {
  for (const status of ["loading", "ready", "error"] as const) {
    assert.deepEqual(letterheadExportChoice({ toggleOn: false, status, identity: NAMED }), { use: "plain", note: null }, status);
  }
});

test("letterheadExportChoice: ON → the letterhead once it is read and named; disabled while it loads", () => {
  assert.deepEqual(letterheadExportChoice({ toggleOn: true, status: "ready", identity: NAMED }), { use: "letterhead", note: null });
  assert.deepEqual(letterheadExportChoice({ toggleOn: true, status: "loading", identity: null }), { use: "wait", note: null });
});

test("letterheadExportChoice: ON but unusable → the plain pair, and the screen says so", () => {
  const error = letterheadExportChoice({ toggleOn: true, status: "error", identity: null });
  assert.equal(error.use, "plain");
  assert.ok(error.note?.includes(LETTERHEAD_FALLBACK_AR));
  const empty = letterheadExportChoice({ toggleOn: true, status: "ready", identity: { nameAr: "", nameEn: "" } });
  assert.equal(empty.use, "plain");
  assert.ok(empty.note?.includes(LETTERHEAD_EMPTY_AR) && empty.note.includes(LETTERHEAD_FALLBACK_AR));
  assert.equal(letterheadExportChoice({ toggleOn: true, status: "ready", identity: null }).use, "plain");
});

test("who is offered the toggle: lawyers and firms only (individuals and companies keep today's buttons)", () => {
  for (const userType of ["lawyer", "firm"]) assert.ok(letterheadScopesFor({ userType }, false).length > 0, userType);
  for (const userType of ["individual", "corporate", "business", "ngo", "micro", "admin", "provider", null]) {
    assert.deepEqual(letterheadScopesFor({ userType }, false), [], String(userType));
  }
});

const PRO: ContractsProDraft = {
  title: "عقد توريد [S1]",
  title_alt: "Supply Agreement",
  preamble: "إنه في يوم ...\nبين كل من:",
  preamble_alt: "On this day ...",
  primary: "العربية",
  alt: "English",
  sections: [
    { heading: "البند الأول: التمهيد", body: "يعد التمهيد جزءاً [S2] من العقد.", heading_alt: "Clause 1: Preamble", body_alt: "The preamble is part of this agreement." },
    { heading: "البند الثاني: المدة", body: "سنة واحدة.", heading_alt: "Clause 2: Term", body_alt: "One year." },
  ],
  citation_check: [],
  staged: false,
  protection: null,
};

test("contractsProBlocks: each clause a heading and its paragraphs, in contractsProText's order", () => {
  const mono = contractsProBlocks({ ...PRO, alt: null });
  assert.deepEqual(mono, [
    { kind: "title", text: "عقد توريد" },
    { kind: "para", text: "إنه في يوم ..." },
    { kind: "para", text: "بين كل من:" },
    { kind: "heading", text: "البند الأول: التمهيد" },
    { kind: "para", text: "يعد التمهيد جزءاً من العقد." },
    { kind: "heading", text: "البند الثاني: المدة" },
    { kind: "para", text: "سنة واحدة." },
  ]);
  const both = contractsProBlocks(PRO);
  assert.deepEqual(both.slice(0, mono.length), mono, "the whole primary text first");
  assert.deepEqual(both.slice(mono.length), [
    { kind: "heading", text: "— English —" },
    { kind: "title", text: "Supply Agreement" },
    { kind: "para", text: "On this day ..." },
    { kind: "heading", text: "Clause 1: Preamble" },
    { kind: "para", text: "The preamble is part of this agreement." },
    { kind: "heading", text: "Clause 2: Term" },
    { kind: "para", text: "One year." },
  ]);
  // the same words as the copied text, nothing dropped
  for (const b of both) {
    const words = b.kind === "list" || b.kind === "signature" || b.kind === "table" ? [] : [b.text];
    for (const w of words) assert.ok(contractsProText(PRO).replace(/\s*\[S\d+\]/g, "").includes(w.replace(/^— | —$/g, "")), w);
  }
  assert.ok(!/\[S\d/.test(JSON.stringify(both)), "no raw marker reaches the paper");
});

test("contractsProBlocks: an empty alt side leaves no empty block", () => {
  const blocks = contractsProBlocks({ ...PRO, title_alt: "", preamble_alt: "", sections: [{ heading: "البند", body: "نص" }] });
  for (const b of blocks) if ("text" in b) assert.ok(b.text.trim(), JSON.stringify(b));
});

const MEMO_OUTPUT = {
  title: "مذكرة دفاع [S1]",
  preamble: "صاحب الفضيلة رئيس الدائرة\nالسلام عليكم",
  sections: [{ heading: "الوقائع", body: "تعاقد الطرفان.\nثم أخلّ المدعى عليه [S2]." }, { heading: "", body: "" }, { heading: "الدفوع", body: "انتفاء الضرر." }],
  requests: ["رد الدعوى", " "],
  najiz: { text: "نسخة ناجز لا تدخل الورق" },
};

test("sayeghV2MemoBlocks: the memo as memoPlainText reads it — title, preamble, sections, requests; no Najiz copy", () => {
  const memo = sayeghV2Memo(MEMO_OUTPUT);
  const blocks = sayeghV2MemoBlocks(memo);
  assert.deepEqual(exportableBlocks(blocks), [
    { kind: "title", text: "مذكرة دفاع" },
    { kind: "para", text: "صاحب الفضيلة رئيس الدائرة" },
    { kind: "para", text: "السلام عليكم" },
    { kind: "heading", text: "الوقائع" },
    { kind: "para", text: "تعاقد الطرفان." },
    { kind: "para", text: "ثم أخلّ المدعى عليه." },
    { kind: "heading", text: "الدفوع" },
    { kind: "para", text: "انتفاء الضرر." },
    { kind: "heading", text: "الطلبات" },
    { kind: "list", ordered: true, items: ["رد الدعوى"] },
  ]);
  assert.ok(!JSON.stringify(blocks).includes("ناجز"), "the Najiz copy is not part of the memo on paper");
  const plain = memoPlainText(memo.raw);
  for (const w of ["مذكرة دفاع", "الوقائع", "الدفوع", "رد الدعوى"]) assert.ok(plain.includes(w), w);
});

test("sayeghV2MemoBlocks: a memo with no title gives no empty title block", () => {
  const blocks = sayeghV2MemoBlocks(sayeghV2Memo({ sections: [{ heading: "الوقائع", body: "نص" }] }));
  assert.equal(blocks[0].kind, "heading");
});

test("the quick answer: an ungrounded answer carries its label on the letterhead too, first, and into the .docx", () => {
  const text = quickAnswerExportText("يحق للعامل التعويض.", true);
  const blocks = exportableBlocks(resultBlocks(text, "إجابة قانونية مختصرة"));
  assert.deepEqual(blocks.slice(0, 2), [
    { kind: "title", text: "إجابة قانونية مختصرة" },
    { kind: "para", text: QUICK_ANSWER_UNGROUNDED_LABEL },
  ]);
  const identity = { ...NAMED, licenceLine: null, contacts: [], logoUrl: null, accent: "#C8A762", qr: { kind: "platform" as const, url: "https://nezamy.sa", caption: "", reason: "firm" as const } };
  const files = assertPackageOpens(buildLetterheadDocx({ blocks, identity }).bytes);
  assert.ok(strFromU8(files["word/document.xml"]).includes(QUICK_ANSWER_UNGROUNDED_LABEL));
  // a grounded answer has no label
  assert.ok(!JSON.stringify(resultBlocks(quickAnswerExportText("نص", false), "x")).includes(QUICK_ANSWER_UNGROUNDED_LABEL));
});
