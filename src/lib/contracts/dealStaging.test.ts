/**
 * dealStaging.test.ts — C3: the contract drafted in two runs, with the user between them.
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/contracts/dealStaging.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  answerText, DEAL_QUESTIONS, DEAL_STAGE_COPY, dealOutput, dealQuestionsFor, dealTurn, draftChoices, draftFromDeal, draftQuestion, storedDeal,
} from "./dealStaging.ts";

const INPUT = {
  type_name: "عقد خدمات", stage: "deal", side: "second", court: null as string | null,
  description: "عقد تصميم بين منشأة ومصمم لمدة ستة أشهر، والسداد على دفعات شهرية، وهذا أول تعامل بيننا.",
  clauses: ["حق الإنهاء بإشعار ثلاثين يوماً"],
};
const RAW = {
  kind: "عقد خدمات تصميم", role: "العميل: يستلم التصاميم ويدفع مقابلها", value_term: "ستة أشهر، ولم تُذكر القيمة",
  leverage: { level: "balanced", why: "البديل متاح للطرفين" },
  risks: [{ title: "ملكية التصاميم", why: "لم يُذكر متى تنتقل" }, { title: "" }],
  quiet: [{ title: "إشعار قبل تعديل السعر", why: "يمنع المفاجأة" }, { title: "تسليم الملفات المصدرية", why: "" }],
  known: [
    { id: "payment", quote: "السداد على دفعات شهرية" },
    { id: "relation", quote: "علاقة قائمة منذ سنوات" },
    { id: "protection", quote: "عقد تصميم" },
    { id: "color", quote: "عقد تصميم" },
  ],
};
const deal = dealOutput(RAW, INPUT)!;
const prior = (output: unknown = deal, status = "succeeded", input: unknown = INPUT) => [{ input, output, status }];
const ANSWERS = { protection: "strong", redlines: ["exit", "cap"], flexibility: "yes", relation: "first", disputes: "arbitration", payment: "stated" };
const choices = (over: Record<string, unknown> = {}) => {
  const r = draftChoices({ answers: ANSWERS, quiet: [1], note: " لا تذكر اسم المشروع ", ...over });
  assert.ok(r.ok, JSON.stringify(r));
  return r.input;
};

test("the owner's six questions, in his order", () => {
  assert.deepEqual(DEAL_QUESTIONS.map((q) => q.label), ["مستوى الحماية لموكّلك", "الخطوط الحمراء", "القابل للتفاوض", "طبيعة العلاقة", "فض النزاعات", "طريقة الدفع"]);
  assert.equal(dealQuestionsFor("both").some((q) => q.id === "protection"), false, "no side to protect");
  assert.equal(dealQuestionsFor("first").length, 6);
});

test("a question counts as answered only by the user's own words; the protection level is always asked", () => {
  assert.deepEqual(deal.known, [{ id: "payment", quote: "السداد على دفعات شهرية" }], "an invented quote, the protection level and an unknown question are dropped");
  const court = dealOutput(RAW, { ...INPUT, court: "المحكمة التجارية بالرياض" })!;
  assert.deepEqual((court.known as unknown[])[0], { id: "disputes", quote: "المحكمة التجارية بالرياض" }, "the wizard asked already");
  const asked = dealOutput({ ...RAW, known: [{ id: "redlines", quote: "حق الإنهاء بإشعار ثلاثين يوماً" }] }, INPUT)!;
  assert.equal((asked.known as Array<{ id: string }>)[0].id, "redlines", "a clause he asked for is his words too");
});

test("the understanding: bounded, its essentials required, an unknown strength said to be unknown", () => {
  assert.equal(deal.side, "second");
  assert.deepEqual(deal.risks, [{ title: "ملكية التصاميم", why: "لم يُذكر متى تنتقل" }]);
  assert.equal(dealOutput({ ...RAW, risks: [] }, INPUT), null);
  assert.equal(dealOutput({ ...RAW, role: " " }, INPUT), null);
  assert.equal(dealOutput({ ...RAW, kind: "ع".repeat(201) }, INPUT), null);
  assert.deepEqual((dealOutput({ ...RAW, leverage: { level: "90%" } }, INPUT)!).leverage, { level: "unknown", why: "" });
  assert.equal((dealOutput({ ...RAW, quiet: Array(9).fill({ title: "بند" }) }, INPUT)!.quiet as unknown[]).length, 5);
  assert.ok(storedDeal(deal));
  assert.equal(storedDeal({ title: "عقد", sections: [] }), null, "a contract an older workflow wrote at once");
});

test("the second stage takes the user's decisions and nothing else", () => {
  const input = choices({ parties: ["س"], description: "غير هذا", deal: { kind: "غيره" } });
  assert.deepEqual(Object.keys(input).sort(), ["answers", "note", "quiet", "stage"]);
  assert.equal(input.note, "لا تذكر اسم المشروع");
  for (const bad of [
    { answers: null }, { answers: { ...ANSWERS, payment: "gold" } }, { answers: { ...ANSWERS, flexibility: ["yes", "no"] } },
    { answers: { ...ANSWERS, redlines: ["none", "cap"] } }, { answers: { ...ANSWERS, redlines: ["stated", "cap"] } }, { quiet: [-1] }, { quiet: "0" }, { note: 5 },
  ]) assert.equal(draftChoices({ answers: ANSWERS, ...bad }).ok, false, JSON.stringify(bad));
  assert.deepEqual(draftChoices({ answers: ANSWERS, note: "م".repeat(1001) }), { ok: false, error: DEAL_STAGE_COPY.note });
});

test("the second run's input comes from the stored first run, with the decisions in words", () => {
  const r = draftFromDeal(choices(), prior(deal, "succeeded", { ...INPUT, court: "المحكمة التجارية" }));
  assert.ok(r.ok);
  const input = r.input as Record<string, any>;
  assert.equal(input.description, INPUT.description);
  assert.equal(input.stage, "draft");
  assert.equal(input.protection, "strong");
  assert.equal(input.court, null, "arbitration replaces the wizard's court");
  assert.deepEqual(input.answers.map((a: { answer: string }) => a.answer), ["حماية قوية قابلة للتوقيع", "حق الخروج، سقف المسؤولية", "نعم، مرن", "أول تعامل", "تحكيم سعودي", "السداد على دفعات شهرية"]);
  assert.deepEqual(input.quiet, [{ title: "تسليم الملفات المصدرية", why: "" }]);
  assert.deepEqual(input.deal.risks, deal.risks);

  const courts = draftFromDeal(choices({ answers: { ...ANSWERS, disputes: "courts" } }), prior(deal, "succeeded", { ...INPUT, court: "المحكمة التجارية" }));
  assert.equal(courts.ok && courts.input.court, "المحكمة التجارية");
});

test("every question needs an answer, and «كما ذكرته» needs his words", () => {
  assert.deepEqual(draftFromDeal(choices({ answers: { ...ANSWERS, relation: [] } }), prior()), { ok: false, error: DEAL_STAGE_COPY.answer("طبيعة العلاقة") });
  assert.deepEqual(draftFromDeal(choices({ answers: { ...ANSWERS, relation: "stated" } }), prior()), { ok: false, error: DEAL_STAGE_COPY.answer("طبيعة العلاقة") });
  assert.deepEqual(draftFromDeal(choices({ answers: { ...ANSWERS, protection: "stated" } }), prior()), { ok: false, error: DEAL_STAGE_COPY.answer("مستوى الحماية لموكّلك") });
  const both = draftFromDeal(choices({ answers: { ...ANSWERS, protection: null } }), prior({ ...deal, side: "both" }, "succeeded", { ...INPUT, side: "both" }));
  assert.equal(both.ok && both.input.protection, "balanced");
  assert.equal(both.ok && (both.input.answers as unknown[]).length, 5);
});

test("the turns: the deal, then one draft; anything else is refused in words", () => {
  const draft = { stage: "draft" };
  assert.equal(dealTurn({ stage: "deal" }, 0, []), null);
  assert.equal(dealTurn({}, 0, []), null, "a tab opened before C3");
  assert.equal(dealTurn(draft, 0, []), DEAL_STAGE_COPY.firstStep);
  assert.equal(dealTurn(draft, 1, prior()), null);
  assert.equal(dealTurn(draft, 1, prior(null, "running")), DEAL_STAGE_COPY.waitDeal);
  assert.equal(dealTurn({ stage: "deal" }, 1, prior()), DEAL_STAGE_COPY.done, "a second understanding is a new contract");
  assert.equal(dealTurn(draft, 1, prior({ title: "عقد", sections: [{}] })), DEAL_STAGE_COPY.done, "the whole contract came at once");
  assert.equal(dealTurn(draft, 2, [...prior(), { input: {}, output: null, status: "running" }]), DEAL_STAGE_COPY.running);
  assert.equal(dealTurn(draft, 2, [...prior(), { input: {}, output: {}, status: "succeeded" }]), DEAL_STAGE_COPY.done);
  assert.deepEqual(draftFromDeal(draft, prior({ title: "عقد" })), { ok: false, error: DEAL_STAGE_COPY.firstStep });
});

test("the answer in words, and what the library is searched with", () => {
  const payment = DEAL_QUESTIONS.find((q) => q.id === "payment")!;
  assert.equal(answerText(payment, ["stated"], [{ id: "payment", quote: "نقداً" }]), "نقداً");
  assert.equal(answerText(payment, ["advance"], []), "مقدم وباقٍ");
  const r = draftFromDeal(choices(), prior());
  assert.ok(r.ok);
  assert.deepEqual(draftQuestion(r.input), ["عقد خدمات", "ملكية التصاميم", "تسليم الملفات المصدرية", INPUT.description]);
  assert.deepEqual(draftQuestion(INPUT), ["عقد خدمات", INPUT.description], "the first run searches as before");
});
