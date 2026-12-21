/**
 * practicalScreens.test.ts — owner v3 (09 item 3): the screens an individual
 * reads his answer on show the server's practical answer as plain text — no
 * source chips, no «المصادر», no «رابط كل نص» promise — and end with the
 * invitation to a Nezamy lawyer. A professional's screen is unchanged. Export
 * (copy / Word / print / share) carries the practical text only.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/practicalScreens.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { answerPresentationFor, presentRunFor } from "./answerPresentation.ts";
import { quickAnswerExportText } from "../../app/ai/assistant/_quickAnswer.ts";
import { asContractDraft } from "../../app/ai/contract-drafter/_components/contractDraft.ts";
import { simpleContractText } from "./simpleContract.ts";
import { runOutputBlocks } from "./runOutputBlocks.ts";

const SRC = join(import.meta.dirname, "../..");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");
const LEAK = /\[S\d|【S|\/laws\/|rent__art|citation_check/;

test("«سؤال سريع»: practical → plain text, no «المصادر», no link promise, the invitation; full → as today", () => {
  const src = read("app/ai/assistant/_QuickAnswerMode.tsx");
  assert.match(src, /const practical = isPracticalOutput\(run\.output\);/);
  assert.match(src, /\{practical \? \(\s*<p className=\{`whitespace-pre-wrap /, "the practical answer is plain text, no chips");
  assert.match(src, /const cites = practical \? \[\] : asCitations\(run\.citations\);/, "«المصادر» (cites.length > 0) only for a full answer");
  assert.match(src, /<PracticalInvitation tool="quick-answer" question=\{askedQuestion\} runId=\{run\.runId\} isDark=\{isDark\} \/>/);
  assert.match(src, /answerPresentationFor\(user\.userType\) === "full" \|\| level\?\.level === "full"/, "the promise line follows the account type, and the team's mark on his entity (OWN16-23)");
  const promises = src.match(/مع رابط كل نص/g) ?? [];
  assert.equal(promises.length, 1, "the link promise is left only in the professional's line");
  assert.doesNotMatch(src, /مع رابط كل نص\. لم يُتح بعد لحسابك/, "the «قريباً» box promises no links");
});

test("«مساعد نظامي» (the floating window): a practical answer lists no sources and ends with the invitation", () => {
  const src = read("components/chatbot/SiteAssistantWidget.tsx");
  assert.match(src, /const practical = isPracticalOutput\(run\.output\);/);
  assert.match(src, /sources: practical \? \[\] : answerSources\(run\.citations\)/);
  assert.match(src, /invitation: practical \? \{ question: question\.trim\(\), runId: run\.runId \} : null/);
  assert.match(src, /<PracticalInvitation tool="floating" question=\{m\.legal\.invitation\.question\} runId=\{m\.legal\.invitation\.runId\} \/>/);
});

test("/ai/runs/<id>: practical → plain text (no chips), no «المصادر», the invitation", () => {
  const src = read("app/ai/runs/[id]/page.tsx");
  assert.match(src, /const practical = view\.kind === "output" && isPracticalOutput\(run\.output\);/);
  assert.match(src, /practical \? \(\s*<p key=\{j\} className=\{`whitespace-pre-wrap /);
  assert.match(src, /\{!practical && !strengthReport && !research && !study && !diligence && cites\.length > 0 && \(/, "a stored strength report, research, study or due diligence lists its sources in its own screen");
  assert.match(src, /\{practical && <PracticalInvitation tool=\{run\.tool\} runId=\{run\.id\} isDark=\{isDark\} \/>\}/);
});

test("«صائغ العقود المبسّط»: a practical draft shows no article list and ends with the contract invitation", () => {
  const src = read("app/ai/simple-contract/_components/SimpleContractTool.tsx");
  assert.match(src, /\{isPracticalOutput\(run\.output\) && <PracticalInvitation tool="simple-contract" runId=\{run\.runId\} isDark=\{isDark\} \/>\}/);
  const stored = {
    title: "عقد إيجار",
    preamble: "",
    sections: [{ heading: "البند الأول", body: "يلتزم المستأجر [S1] بالسداد." }],
    citation_check: [{ cited: "م ٣", law: "نظام", article: 3, status: "ok", url: "/laws/x#y" }],
  };
  const full = asContractDraft(presentRunFor({ output: stored }, "simple-contract", "full").output);
  assert.equal(full!.citation_check.length, 1, "a professional keeps the list");
  const practical = asContractDraft(presentRunFor({ output: stored }, "simple-contract", answerPresentationFor("individual")).output);
  assert.deepEqual(practical!.citation_check, [], "CitationCheckList is not rendered for him");
  assert.doesNotMatch(simpleContractText(practical!), LEAK, "his export carries no source");
});

test("export / copy / share of an individual's answer carry the practical text only", () => {
  const row = {
    output: { answer: "يحق للمؤجر الفسخ [S1] بعد الإنذار [S2].", ungrounded: false },
    citations: [{ sid: "S1", kind: "article", id: "rent__art-12", url: "/laws/rent#rent__art-12" }],
  };
  const out = presentRunFor(row, "quick-answer", answerPresentationFor("individual")).output as { answer: string };
  assert.doesNotMatch(quickAnswerExportText(out.answer, false), LEAK);
  // The run page's text for «حفظ في القضية», copy, Word, print and share is built from the blocks.
  const blocks = runOutputBlocks(presentRunFor(row, "quick-answer", "practical").output);
  assert.doesNotMatch(JSON.stringify(blocks), LEAK);
  assert.doesNotMatch(JSON.stringify(blocks), /practical|true/, "the stamp is not content");
});
