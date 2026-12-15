import test from "node:test";
import assert from "node:assert/strict";
import { subjectLaws } from "./questionSearch.ts";

test("law hints do not come from substrings or generic mentions of crime", () => {
  for (const text of ["الإجراءات", "التعامل", "إطلاق النار", "عقوبة جريمة الرشوة", "هل يجوز؟",
    "التعاقد", "تشيكوسلوفاكيا", "المتاجرة", "الشهادة على واقعة التزويرات"]) {
    assert.deepEqual(subjectLaws(text), [], text);
  }
  assert.deepEqual(subjectLaws("الأجرة"), ["civil-transactions-law"]);
  assert.deepEqual(subjectLaws("المعاملات المدنية"), ["civil-transactions-law"]);
  assert.deepEqual(subjectLaws("الإجراءات الجزائية للمتهم"), ["criminal-procedure-law"]);
});

test("whole legal terms still route with attached Arabic prefixes, punctuation and diacritics", () => {
  for (const [text, slug] of [
    ["بالقضاء الإداري", "grievance-board-litigation-law"],
    ["والتزوير", "forgery-crimes-penal-law"],
    ["للتستر التجاري", "anti-concealment-law"],
    ["حماية البيانات الشخصية", "personal-data-protection-law"],
    ["اختصاص المحكمة بين الشركاء", "commercial-courts-law"],
    ["وثائق رسمية سرية", "classified-documents-disclosure-penalties-law"],
    ["لِلْعَامِلِ، والأجر", "labor-law"], ["وبالأجر", "labor-law"],
    ["إشعار بإنهاء العقد", "labor-law"], ["اشتغل كم ساعة", "labor-law"],
    ["والطلاق؟", "personal-status-law"], ["بالشيك", "commercial-papers-law"],
    ["للإفلاس", "bankruptcy-law"], ["والمتهم", "criminal-procedure-law"],
    ["بالاستئناف", "sharia-pleading-law-qadha-edition"], ["والبينة", "evidence-law-qadha-edition"],
    ["عقد الإيجار", "civil-transactions-law"], ["للسند التنفيذي", "execution-law-qadha-edition"],
    ["العقوبة شخصية", "basic-law-of-governance"], ["النظام الأساسي للحكم", "basic-law-of-governance"],
  ]) assert.equal(subjectLaws(text)[0], slug, text);
});
