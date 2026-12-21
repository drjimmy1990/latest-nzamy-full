/**
 * OP-1 (owner 20 Dec 2026, his preview legal-opinion.html): «الرأي الفصل»
 * classifies a study first — 8 case types × 6 procedural stages × 5 client
 * positions, each position with its own focus line. The lists are his,
 * spelled as his preview spells them.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/services/opinionClassification.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  OPINION_CASE_TYPES,
  OPINION_CASE_STAGES,
  OPINION_CLIENT_POSITIONS,
  OPINION_POSITION_FOCUS,
  asOpinionClassification,
  classificationRows,
} from "./opinionClassification.ts";
import { validateLegalOpinionIntake } from "./orderIntake.legalOpinion.ts";
import { buildSummaryRows } from "./intakeValues.ts";

test("the owner's lists and focus lines, in his order and spelling", () => {
  assert.deepEqual([...OPINION_CASE_TYPES], ["مدني", "تجاري", "عمالي", "جزائي", "إداري", "أحوال شخصية", "لجان شبه قضائية", "استشاري بحت"]);
  assert.deepEqual([...OPINION_CASE_STAGES], ["ما قبل الدعوى", "ابتدائي", "استئناف", "نقض/تدقيق", "تنفيذ", "استشاري بحت"]);
  assert.deepEqual([...OPINION_CLIENT_POSITIONS], ["مدعٍ محتمل", "مدعى عليه", "طاعن", "محكوم له", "مستشير"]);
  assert.deepEqual(OPINION_POSITION_FOCUS, {
    "مدعٍ محتمل": "فرص النجاح، الأدلة المطلوبة، التكلفة والوقت، البدائل غير القضائية",
    "مدعى عليه": "نقاط ضعف دعوى الخصم، الدفوع الشكلية والموضوعية، احتمال الادعاء المقابل",
    "طاعن": "عيوب الحكم وأسباب الطعن وفرص نجاحه",
    "محكوم له": "مخاطر طعن الخصم",
    "مستشير": "التحليل الموضوعي والخيارات ومقارنة المخاطر والعوائد",
  });
});

test("a classification is all three answers from the lists; the focus follows the position, never the caller", () => {
  assert.deepEqual(asOpinionClassification({ caseType: "عمالي", stage: "ابتدائي", position: "مدعى عليه", focus: "شيء آخر" }), {
    caseType: "عمالي", stage: "ابتدائي", position: "مدعى عليه",
    focus: "نقاط ضعف دعوى الخصم، الدفوع الشكلية والموضوعية، احتمال الادعاء المقابل",
  });
  for (const bad of [null, "عمالي", {}, { caseType: "عمالي", stage: "ابتدائي" }, { caseType: "رياضي", stage: "ابتدائي", position: "طاعن" }, { caseType: "عمالي", stage: "first", position: "طاعن" }, { caseType: "عمالي", stage: "ابتدائي", position: "مدعي" }]) {
    assert.equal(asOpinionClassification(bad), null, JSON.stringify(bad));
  }
  assert.deepEqual(classificationRows(asOpinionClassification({ caseType: "تجاري", stage: "استئناف", position: "طاعن" })!), [
    { label: "نوع القضية", value: "تجاري" },
    { label: "المرحلة الإجرائية", value: "استئناف" },
    { label: "موقف العميل", value: "طاعن" },
    { label: "محور التركيز", value: "عيوب الحكم وأسباب الطعن وفرص نجاحه" },
  ]);
});

const study = (settings?: unknown) => ({
  schemaVersion: 1, service: "legal_opinion", outputType: "study",
  description: "دراسة قانونية لنزاع عمالي حول الفصل ومستحقات نهاية الخدمة", attachments: [],
  ...(settings !== undefined ? { settings } : {}),
});

test("the order keeps the server's classification; a wrong one is refused; an old tab without one still goes through", () => {
  const ok = validateLegalOpinionIntake(study({ searchDepth: "deep", classification: { caseType: "عمالي", stage: "ابتدائي", position: "مستشير", focus: "x" } }));
  assert.ok(ok.ok);
  assert.deepEqual((ok.value.settings as Record<string, unknown>).classification, {
    caseType: "عمالي", stage: "ابتدائي", position: "مستشير", focus: "التحليل الموضوعي والخيارات ومقارنة المخاطر والعوائد",
  });
  const bad = validateLegalOpinionIntake(study({ classification: { caseType: "عمالي", stage: "ابتدائي", position: "?" } }));
  assert.equal(bad.ok, false);
  assert.ok(!bad.ok && bad.errors.includes("تصنيف الدراسة غير صالح — اختر نوع القضية ومرحلتها وموقف العميل من القوائم"));
  assert.ok(validateLegalOpinionIntake(study({ searchDepth: "deep", studyGoal: "dispute" })).ok, "an old tab");
  assert.ok(validateLegalOpinionIntake(study()).ok);
});

test("the team's order screen labels the classification in Arabic", () => {
  const rows = buildSummaryRows({ settings: { classification: { caseType: "مدني", stage: "تنفيذ", position: "محكوم له", focus: "مخاطر طعن الخصم" } } });
  const cls = rows[0].value as { kind: "fields"; fields: { label: string; value: unknown }[] };
  const inner = (cls.fields[0].value as { kind: "fields"; fields: { label: string }[] }).fields.map((f) => f.label);
  assert.equal(cls.fields[0].label, "تصنيف الدراسة");
  assert.deepEqual(inner, ["نوع القضية", "المرحلة الإجرائية", "موقف العميل", "محور التركيز"]);
});

// ── The screen (source-read: .tsx cannot load under node --test; comments stripped) ──
const strip = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "").replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");
const read = (rel: string) => strip(readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n"));

test("the study's form: the classification card replaces «غرض الدراسة» and the separate stage step", () => {
  const ctx = read("components/legal-opinion/ContextStudy.tsx");
  assert.match(ctx, /<OpinionClassificationCard /);
  assert.doesNotMatch(ctx, /STUDY_GOALS\.map|ما الغرض من هذه الدراسة/);
  const page = read("app/ai/legal-opinion/page.tsx");
  assert.match(page, /if \(selectedType === "study"\) return description\.trim\(\)\.length >= 20 && asOpinionClassification\(studyClass\) !== null;/);
  assert.match(page, /classification: asOpinionClassification\(studyClass\)/);
  assert.match(page, /\.\.\.\(cls \? classificationRows\(cls\) : \[\]\)/, "the recap names the classification");
  assert.doesNotMatch(page, /studyGoal|litigationStage/i);
  const settings = read("app/ai/legal-opinion/_components/SettingsStep.tsx");
  assert.doesNotMatch(settings, /litigationStage|studyGoal/i);
  const card = read("components/legal-opinion/OpinionClassificationCard.tsx");
  assert.match(card, /OPINION_POSITION_FOCUS\[/, "the chosen position's focus line is shown");
  assert.match(card, /aria-pressed=/);
});

test("honest words: no «متعدد الوكلاء», no flat «يعدّه فريق نظامي», no draft «below» that is not there", () => {
  const hub = read("app/ai/_hub/hubCards.ts");
  const line = hub.split("\n").find((l) => l.includes('id: "ai:legal-opinion"')) ?? "";
  assert.doesNotMatch(line, /متعدد الوكلاء|Multi-Agent/);
  const layout = read("app/ai/legal-opinion/layout.tsx");
  assert.doesNotMatch(layout, /descriptionAr: "احصل على رأي قانوني مبني على الأنظمة السعودية — يعدّه فريق نظامي"/);
  // Both are «staff» on prod (checked 21 Dec 2026): the words hold for an account that sees only the team order.
  assert.match(layout, /الاستشارة والخطاب آلياً حيث يُتاحان لحسابك، أو بطلب من فريق نظامي/);
  assert.match(line, /آلياً حيث يُتاحان/);
  const letter = read("app/ai/legal-opinion/_components/LetterWorkflow.tsx");
  assert.doesNotMatch(letter, /النص أدناه مسودة انطلاق/);
  assert.match(letter, /طلب الخطاب من فريق نظامي \(اختياري\)/);
  assert.doesNotMatch(read("app/ai/legal-opinion/_components/SharedViews.tsx"), /متعدد الوكلاء/);
});

test("the automatic box shows only where the account may run the tool; otherwise a note and the team order", () => {
  const page = read("app/ai/legal-opinion/page.tsx");
  assert.match(page, /const consultUsable = useToolUsable\("legal-opinion-consult"\);/);
  assert.match(page, /selectedType === "consult" && consultUsable === true && \(\s*<>\s*<AiOpinionPanel\s+kind="consult"/);
  assert.match(page, /selectedType === "consult" && consultUsable === false && \(/);
  assert.match(page, /الاستشارة الآلية غير متاحة لحسابك بعد — يمكنك طلبها من فريق نظامي أدناه\./);
  assert.match(page, /\{writesItself\(ot\.id\) \? "توليد آلي فوري · مراجعة الفريق اختيارية" : "طلب يعدّه فريق نظامي"\}/);
  assert.match(page, /const writesItself = \(id: OutputType\) =>\s*\(id === "consult" && consultUsable === true\) \|\| \(id === "letter" && letterUsable === true\) \|\| \(id === "research" && researchUsable === true\) \|\| \(id === "study" && studyUsable === true\)\s*\|\| \(id === "due-diligence" && ddUsable === true\);/);
  // OP-2: the research the same way; a comparison is never automatic, and the page says why.
  assert.match(page, /const researchAutomatic = researchUsable === true && researchType !== "compare";/);
  assert.match(page, /selectedType === "research" && researchAutomatic && \(\s*<>\s*<AiOpinionPanel\s+kind="research"/);
  assert.match(page, /researchUsable === true && researchType === "compare" && \([\s\S]{0,160}COMPARE_NOT_RUN_AR/);
  // OP-3: the study too, before the team's order, with the attached files it can read and the names of those it cannot.
  assert.match(page, /selectedType === "study" && studyUsable === true && \(\s*<>\s*<AiOpinionPanel\s+kind="study"[\s\S]{0,300}fileIds=\{aiFileIds\}\s+skippedFiles=\{aiSkipped\}/);
  const letter = read("app/ai/legal-opinion/_components/LetterWorkflow.tsx");
  assert.match(letter, /const letterUsable = useToolUsable\("legal-opinion-letter"\);/);
  assert.match(letter, /letterUsable === true && \(\s*<>\s*<AiOpinionPanel\s+kind="letter"/);
  assert.match(letter, /الخطاب الآلي غير متاح لحسابك بعد — يمكنك طلبه من فريق نظامي أدناه\./);
  assert.match(letter, /\{letterUsable === true && letterStep < 4 && <AiPointsBar tool="legal-opinion-letter"/);
  // «أعلاه» only where the automatic letter is really above it.
  assert.match(letter, /letterUsable === true \? " هذا طلب منفصل عن الخطاب الآلي أعلاه، ولا يُرسَل إلى الفريق إلا إذا أرسلته أنت\." : " لا يُرسَل الطلب إلى الفريق إلا إذا أرسلته أنت\."/);
});
