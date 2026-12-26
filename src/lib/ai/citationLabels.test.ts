/** Release 29, C1 (a) and C2: a reference the library did not confirm never reads as a checked one, on any screen or copy. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { citationNoteAr, citedNumberAr, clientReferenceNoticeAr } from "./citationLabels.ts";
import { runOutputBlocks } from "./runOutputBlocks.ts";
import { citationVerdictAr } from "../../app/ai/draft/_briefCheckExport.ts";
import { contractReviewText } from "../../components/contracts/contractReviewRun.ts";
import { negotiationText } from "../../components/contracts/contractNegotiatorRun.ts";
import { simpleContractText } from "./simpleContract.ts";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const row = (over: Record<string, unknown>) => ({ cited: "المادة 999 من نظام العمل", law: "نظام العمل", article: 999, status: "not_found", missing: "article", ...over }) as never;

test("the client's unconfirmed reference says whose it is and that it is not confirmed", () => {
  assert.equal(citationNoteAr(row({ origin: "document" })), "وردت في مستندك، ولا تطابق مادة في هذا النظام");
  assert.equal(citationNoteAr(row({ origin: "document", missing: "law" })), "وردت في مستندك، ولم نجد هذا النظام في المكتبة");
  assert.equal(citationNoteAr(row({ origin: "document", status: "unchecked", missing: undefined })), "وردت في مستندك، ولم نتحقق منها");
  assert.equal(citationNoteAr(row({ origin: "attachment" })), "نقلتها الأداة من مرفقك، ولا تطابق مادة في المكتبة — راجع الأصل");
  assert.equal(citationNoteAr(row({ origin: "attachment", status: "unchecked" })), "نقلتها الأداة من مرفقك، ولم نتحقق منها — راجع الأصل");
  assert.equal(citationNoteAr(row({ status: "unchecked", missing: "law_name" })), "لم يُذكر معها اسم النظام، فلم نتحقق منها");
  assert.equal(citationNoteAr(row({ origin: "notes" })), "وردت في ملاحظات المراجعة لا في المستند، ولا تطابق مادة في المكتبة");
  assert.equal(citationNoteAr(row({ origin: "notes", status: "unchecked" })), "وردت في ملاحظات المراجعة لا في المستند، ولم نتحقق منها");
  assert.equal(citationNoteAr(row({ origin: "removed" })), "لم نطابقها بالمكتبة، فعُدّلت أو حُذفت من النص. راجعها إن كانت في أوراقك");
  // Confirmed or repealed: the library's own verdict stands, whoever wrote it.
  for (const status of ["ok", "amended", "repealed"]) assert.equal(citationNoteAr(row({ status, origin: "document" })), null);
  assert.equal(citationNoteAr(row({})), null);
});

test("the note replaces the verdict in the list, the memo report, the contract review and the negotiation", () => {
  const flagged = row({ origin: "document" });
  const note = citationNoteAr(flagged)!;
  assert.equal(citationVerdictAr(flagged), note);
  assert.ok(contractReviewText({ summary: "م", overall_risk: "high", clauses: [], missing: [], citation_check: [flagged] } as never, {}).includes(note));
  assert.ok(negotiationText({ summary: "م", clauses: [], citation_check: [flagged] } as never).includes(note));
  const list = read("components/ai/CitationCheckList.tsx");
  assert.match(list, /const note = citationNoteAr\(c\);\s*if \(note\) return \{ label: note,/);
});

test("a heading never says the platform checked what it may list as unconfirmed", () => {
  for (const p of [
    "components/contracts/ContractReviewReport.tsx", "components/contracts/ContractDraftView.tsx",
    "app/ai/contract-drafter/_components/StepContractResult.tsx", "app/ai/legal-opinion/_components/AiOpinionPanel.tsx", "app/ai/draft/_BriefCheckReport.tsx",
  ]) {
    assert.doesNotMatch(read(p), /تحقّقت منها المنصة/, p);
    assert.match(read(p), /وحالتها في مكتبة الأنظمة/, p);
  }
});

test("/ai/runs/<id>: the references read as the sentence and its state, with no code or id", () => {
  const shown = JSON.stringify(runOutputBlocks({ citation_check: [
    row({ origin: "document" }),
    { cited: "المادة 80 من نظام العمل", law: "نظام العمل", article: 80, status: "ok", law_title: "نظام العمل", library_id: "labor__art-80", url: "/laws/labor#x" },
  ] }));
  assert.ok(shown.includes("المادة 999 من نظام العمل — وردت في مستندك، ولا تطابق مادة في هذا النظام"), shown);
  assert.ok(shown.includes("المادة 80 من نظام العمل — سارية"), shown);
  for (const code of ["document", "not_found", "labor__", "/laws/", "article"]) assert.ok(!shown.includes(code), code);
});

test("a bylaw's rule is shown by its whole number, never as an article it is not", () => {
  const law = "اللائحة التنفيذية لنظام المرافعات أمام ديوان المظالم";
  assert.equal(citedNumberAr({ article: 1, item: "1/8" }), "١/٨");
  assert.equal(citedNumberAr({ article: 80 }), "٨٠");
  assert.match(clientReferenceNoticeAr([row({ law, article: 1, item: "1/99", origin: "document" })])!, /: المادة 1\/99 من اللائحة التنفيذية/);
  for (const p of ["components/ai/CitationCheckList.tsx", "components/contracts/contractsProRun.ts"]) {
    assert.match(read(p), /المادة \$\{citedNumberAr\(c\)\}/, p);
  }
});

test("the simplified contract: its user never gets the list, so the notice travels with the contract", () => {
  const notice = clientReferenceNoticeAr([row({ origin: "document" }), row({ status: "ok", origin: "document" })]);
  assert.equal(notice, "تنبيه: لم تؤكد مكتبة نظامي إحالات وردت في بياناتك: المادة 999 من نظام العمل. راجعها مع محامٍ قبل استخدام العقد.");
  assert.match(clientReferenceNoticeAr([row({ status: "repealed", origin: "document" })])!, /المادة 999 من نظام العمل \(ملغاة\)/);
  assert.equal(clientReferenceNoticeAr([row({ status: "ok", origin: "document" })]), null);
  const draft = { title: "عقد", preamble: "", sections: [{ heading: "أ", body: "ب" }] };
  assert.ok(simpleContractText({ ...draft, reference_notice: notice! }).includes(notice!));
  assert.ok(!simpleContractText(draft).includes("تنبيه"));
  const page = read("app/ai/simple-contract/_components/SimpleContractTool.tsx");
  assert.match(page, /reference_notice/);
});
