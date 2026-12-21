/**
 * contractDealRun.test.ts — C3 (owner 20 Dec 2026, contracts.html «مهندس العقود»): what the
 * wizard sends and reads back for a contract drafted in two stages, and how its screens are wired.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/contracts/contractDealRun.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { asContractsProDraft, contractsProBlocks, contractsProInput, contractsProText, PROTECTION_AR, sectionSource, type ContractsWizard } from "./contractsProRun.ts";
import { EMPTY_PARTY } from "./types.ts";

const code = (rel: string) => readFileSync(join(process.cwd(), "src", rel), "utf8").replace(/\r\n/g, "\n");
const wizard: ContractsWizard = {
  complexity: "simple", contractType: "", language: "ar", customLanguageName: "", customLanguageLayout: "single", customLanguageBase: "ar",
  party1: { ...EMPTY_PARTY, companyName: "الأفق" }, party2: { ...EMPTY_PARTY, companyName: "البناء" },
  contractDesc: "عقد تصميم لمدة ستة أشهر", courtType: "", selectedClauses: [], additionalClauses: [],
};
const output = {
  stage: "draft", protection: "strong", title: "عقد", preamble: "اتفق الطرفان", language: { primary: "العربية", alt: null },
  sections: [
    { heading: "البند الأول", body: "نص أول", basis: [{ law: "نظام المعاملات المدنية", article: 107 }] },
    { heading: "البند الثاني", body: "نص ثانٍ", basis: [{ law: "نظام العمل", article: 74 }] },
    { heading: "البند الثالث", body: "نص ثالث", basis: [] },
  ],
  citation_check: [
    { cited: "", law: "نظام المعاملات المدنية", article: 107, status: "ok", law_title: "نظام المعاملات المدنية" },
    { cited: "", law: "نظام العمل", article: 74, status: "unchecked" },
  ],
};

test("with a side the wizard starts the first stage; without one it sends what it always sent", () => {
  const staged = contractsProInput({ ...wizard, side: "second" }) as Record<string, unknown>;
  assert.equal(staged.stage, "deal");
  assert.equal(staged.side, "second");
  const plain = contractsProInput(wizard);
  assert.equal("stage" in plain || "side" in plain, false);
});

test("each clause says what it rests on by the library's word; the exported contract never does", () => {
  const d = asContractsProDraft(output)!;
  assert.equal(d.staged, true);
  assert.equal(d.protection, "strong");
  assert.equal(PROTECTION_AR.strong, "حماية قوية قابلة للتوقيع");
  assert.equal(sectionSource(d, d.sections[0]), "المادة ١٠٧ من نظام المعاملات المدنية — سارية في مكتبة نظامي");
  for (const s of d.sections.slice(1)) assert.match(sectionSource(d, s)!, /^غير متحقق منه/);
  assert.doesNotMatch(contractsProText(d) + JSON.stringify(contractsProBlocks(d)), /غير متحقق|سارية|السند/);
  const old = asContractsProDraft({ ...output, stage: undefined, protection: "x", sections: [{ heading: "البند", body: "نص" }] })!;
  assert.equal(sectionSource(old, old.sections[0]), null);
  assert.equal(old.staged, false);
  assert.equal(old.protection, null);
});

const STAGES = "components/contracts/ContractDealStages.tsx";
const START = "components/contracts/steps/draft/StepGenerate.tsx";

test("the contract is written from the understanding's conversation, after the confirm step, at no points", () => {
  const s = code(STAGES);
  assert.ok(s.includes('run.start("contracts-pro", { stage: "draft", answers, quiet: [...quiet], note: note.trim() || null }, { conversationId, expectedPrice: 0 })'));
  assert.equal((s.match(/onClick=\{start\}/g) ?? []).length, 1);
  assert.match(s.slice(s.indexOf('{step === "confirm" && (')), /onClick=\{start\}>أكّد وانطلق للصياغة — بلا نقاط إضافية/);
  assert.match(s, /disabled=\{waiting\.length > 0\}/, "every question first");
  assert.match(s, /if \(run\.busy \|\| stillRunning\)/, "a run that may still be going is not started twice");
  assert.ok(s.includes("أعد المحاولة من الزر أدناه بلا نقاط إضافية."));
});

test("a second stage that fails as it starts never says the points came back (contract, review, pleading)", () => {
  for (const rel of [STAGES, "components/contracts/ContractReviewStages.tsx"]) {
    const s = code(rel);
    assert.ok(s.includes("{freeStageFailure(run.error)}"), rel);
    assert.equal((s.match(/\{run\.error\}/g) ?? []).length, 0, rel);
  }
  const pleading = code("components/draft/steps/StepAiDraft.tsx");
  assert.match(pleading, /<RunStatus isDark=\{isDark\} run=\{analysis\} \/>/, "the analysis is the paid one");
  assert.match(pleading, /<RunStatus isDark=\{isDark\} run=\{writing\} free \/>/);
  assert.match(pleading, /<RunStatus isDark=\{isDark\} run=\{editing\} free \/>/);
  assert.ok(pleading.includes("{free ? freeStageFailure(run.error) : run.error}"));
});

test("the start form asks whom the user represents, says when the points are taken, and never charges twice", () => {
  const s = code(START);
  assert.match(s, /onSubmit=\{\(\) => \(side \? onGenerate\(\) : setSideMissing\(true\)\)\}/);
  assert.match(s, /تُخصم مرة واحدة عند البدء وتشمل كتابة العقد، وتُعاد إن تعذّر فهم الصفقة/);
  assert.match(s, /وإن تعذّرت كتابة العقد بعد تأكيدك فإعادتها بلا تكلفة إضافية/);
  assert.match(s, /\{settled \? \(/, "a run already paid for is not offered again");
  assert.doesNotMatch(s, /لا يقرأ نصوص المكتبة قبل الكتابة/);
});

test("the wizard keeps the second run, holds its buttons for both, and resets both", () => {
  const p = code("app/ai/contracts/page.tsx");
  assert.match(p, /const draftBusy = run\.busy \|\| draftRun\.busy;/);
  assert.match(p, /function resetDraft\(\) \{\s*run\.reset\(\);\s*draftRun\.reset\(\);/);
  assert.equal((p.match(/[^\w]run\.reset\(\)/g) ?? []).length, 1, "one reset, for the two runs");
  assert.match(p, /draftChoice\(d, "draftSide", DEAL_SIDES\)/, "the side comes back after a top-up");
});

test("«راجع مخاطر هذا العقد» opens the review with the contract's text and starts nothing", () => {
  const p = code("app/ai/contracts/page.tsx");
  const fn = p.slice(p.indexOf("function reviewDraft("), p.indexOf("const reviewSource ="));
  assert.match(fn, /s\.setRContractText\(contractsProText\(written\)\)/);
  assert.match(fn, /s\.removeAttachment\(a\.documentId\)/, "an uploaded file would be reviewed in its place");
  assert.doesNotMatch(fn, /\.start\(|runContractReview/);
});

test("an understanding paid for and left is found in the record and goes on from there; a contract reopens in its own view", () => {
  const p = code("app/ai/runs/[id]/page.tsx");
  assert.match(p, /const contractDeal = view\.kind === "output" && run\.tool === "contracts-pro" \? storedDeal\(outObj\) : null;/);
  assert.match(p, /<ContractDealStages[\s\S]{0,120}conversationId=\{run\.conversation_id\}/);
  assert.match(p, /<ContractDraftView draft=\{contractDraft\}/);
});

test("his five steps, in his words", () => {
  assert.ok(code("components/contracts/ContractStageBar.tsx").includes('["المناقشة الاستراتيجية", "الأسئلة", "التأكيد", "الصياغة", "بوابة الجودة"]'));
});
