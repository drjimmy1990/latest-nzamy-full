/**
 * adminToolPreview.test.ts — owner v10 (19 Dec 2026), OWN19-01 «معاينة الورك
 * فلوز والأدوات»: one honest row per registry tool, a sample that really fits
 * the tool's own form, and nothing that starts a run or shows an internal path.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/adminToolPreview.test.ts
 */
import { researchRunInput } from "./legalResearch.ts";
import { studyRunInput } from "./legalStudy.ts";
import { ddRunInput } from "./dueDiligence.ts";
import { asDealFacts, EMPTY_DEAL } from "../services/dueDiligenceDeal.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AI_TOOLS } from "./tools.ts";
import { previewRows, previewSettingKeys, priceRuleAr, whoMayRunAr } from "./adminToolPreview.ts";
import {
  ADMIN_TOOL_SAMPLES, PREVIEW_BADGE_AR, PREVIEW_OPEN_AR, PREVIEW_TITLE_AR, SAMPLE_MARK, SAMPLE_TAG_AR, clearToolSamples, isToolSample, prepareToolSample,
  sampleToolOnPage, type ToolSample,
} from "./adminToolSamples.ts";
import { loadToolDraft, saveToolDraft, toolDraftKey, type DraftStorage } from "../payments/topUpDraft.ts";
import { analysisInput } from "../../components/draft/legalDraft.ts";
import { sayeghV2StudioInput } from "../../components/ai/sayegh/sayeghV2View.ts";
import { contractsProInput, type ContractsWizard } from "../../components/contracts/contractsProRun.ts";
import { contractReviewInput } from "../../components/contracts/contractReviewRun.ts";
import { EMPTY_PARTY } from "../../components/contracts/types.ts";
import { consultRunInput, letterRunInput } from "../../app/ai/legal-opinion/_components/aiOpinion.ts";
import { draftKindFromMemo } from "./draftKinds.ts";
import { adminPageAllowed } from "../auth/adminNavAccess.ts";

const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const samples = Object.entries(ADMIN_TOOL_SAMPLES).filter((e): e is [string, ToolSample] => isToolSample(e[1]));
const NOW = Date.UTC(2026, 11, 20, 9);

function memoryStorage(): DraftStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

test("one row per registry tool, in the registry's order: a new tool appears by itself", () => {
  const rows = previewRows(new Map(), new Map());
  assert.deepEqual(rows.map((r) => r.id), Object.values(AI_TOOLS).map((s) => s.id));
  for (const r of rows) {
    for (const field of ["label", "mode_label", "daily_limit", "who", "price"] as const) assert.ok(r[field].length > 0, `${r.id}.${field}`);
    assert.equal(r.last_run, null, `${r.id}: never run is said, not invented`);
  }
});

test("every registry tool has a sample or a stated reason, and no sample names an unknown tool", () => {
  assert.deepEqual(Object.keys(ADMIN_TOOL_SAMPLES).sort(), Object.keys(AI_TOOLS).sort());
  for (const row of previewRows(new Map(), new Map())) assert.ok(row.sample || (row.note ?? "").length > 10, row.id);
});

test("mode and daily limit are the stored ones; an unnamed tool keeps its default", () => {
  const settings = new Map<string, unknown>([["ai_tools", { assistant: { mode: "live", daily_limit: 7 }, wargaming: { mode: "review" } }]]);
  const rows = new Map(previewRows(settings, new Map()).map((r) => [r.id, r]));
  assert.equal(rows.get("assistant")?.mode, "live");
  assert.equal(rows.get("assistant")?.daily_limit, "٧ لكل مستخدم في اليوم");
  assert.equal(rows.get("wargaming")?.mode, "staff", "a stored review runs as staff");
  assert.equal(rows.get("communicate")?.mode, AI_TOOLS.communicate.defaultMode);
});

test("the price is what a run is charged: the registry's, or the admin's where the tool reads one", () => {
  const price = (id: string, settings = new Map<string, unknown>()) => priceRuleAr(AI_TOOLS[id], settings);
  assert.match(price("quick-answer"), /^٥ نقاط للتشغيل الواحد/);
  assert.match(price("canvas-card"), /^١٠ نقاط/);
  assert.match(price("assistant"), /^٣٠ نقطة لكل محادثة/);
  assert.match(price("case-brief"), /^من ٣٠ إلى ١٥٠ نقطة/);
  assert.match(price("floating"), /^مجاني/);
  assert.match(price("legal-drafter", new Map([["ai_draft_prices", { claim: 222 }]])), /^من ٢٢٢ إلى ١٬٥٠٠ نقطة بحسب نوع المذكرة · تحدده الإدارة/);
  assert.match(price("simple-contract", new Map([["simple_contract_price", { points: 130 }]])), /^١٣٠ نقطة للتشغيل الواحد · تحدده الإدارة/);
  assert.match(price("simple-contract"), /^١٠٠ نقطة/);
  for (const key of ["ai_tools", "points_enforcement", "ai_draft_prices", "simple_contract_price"]) assert.ok(previewSettingKeys().includes(key), key);
});

test("who may run it comes from the registry's fields", () => {
  assert.equal(whoMayRunAr(AI_TOOLS["library-assistant"]), "كل أنواع الحسابات");
  assert.equal(whoMayRunAr(AI_TOOLS["legal-drafter"]), "المحامون، مكاتب المحاماة · لا تُفتح للمستشار القانوني · بعد توثيق الرخصة");
  assert.equal(whoMayRunAr(AI_TOOLS.assistant), "المحامون، مكاتب المحاماة · لا تُفتح للمستشار المستقل");
  assert.equal(whoMayRunAr(AI_TOOLS["business-letter"]), "الشركات، المنشآت الصغيرة");
});

test("the last run shows its time and state, with the reason only when it failed", () => {
  const runs = new Map([
    ["assistant", { status: "failed", error_code: "timeout", created_at: "2026-12-19T08:00:00Z" }],
    ["floating", { status: "succeeded", error_code: "ungrounded", created_at: "2026-12-18T08:00:00Z" }],
  ]);
  const rows = new Map(previewRows(new Map(), runs).map((r) => [r.id, r]));
  assert.deepEqual(rows.get("assistant")?.last_run, { at: "2026-12-19T08:00:00Z", status: "failed", status_label: "فشل", error_label: "انتهت المهلة دون رد" });
  assert.equal(rows.get("floating")?.last_run?.error_label, "");
});

test("the rows hold no internal path, address or key", () => {
  const text = JSON.stringify(previewRows(new Map(), new Map()));
  for (const spec of Object.values(AI_TOOLS)) assert.equal(text.includes(spec.n8nPath), false, spec.id);
  assert.doesNotMatch(text, /n8n|nzamy-ai|webhook|https?:|token/i);
});

/** The input each tool's page builds from the fields it puts back. */
function builtInput(tool: string, d: Record<string, unknown>): Record<string, unknown> {
  const s = (k: string) => (typeof d[k] === "string" ? (d[k] as string) : "");
  switch (tool) {
    case "najiz-optimizer": return { text: s("inputText") };
    case "library-assistant": return { message: s("question") };
    case "brief-check": return { client_capacity: s("clientRole"), court: s("courtType"), case_type: s("caseType"), notes: s("notes"), memo_text: s("memoPaste") };
    case "wargaming": return { role: d.role, area: null, case_summary: s("summary"), targets: d.targets };
    case "contract-drafter":
    case "simple-contract":
      return { type: d.type_id, fields: Object.entries(d.form as Record<string, string>).map(([label, value]) => ({ label, value })) };
    case "contracts-pro":
      return contractsProInput({
        complexity: d.complexity, contractType: "", language: "ar", customLanguageName: "", customLanguageLayout: "single", customLanguageBase: "ar",
        party1: { ...EMPTY_PARTY, ...(d.party1 as object) }, party2: { ...EMPTY_PARTY, ...(d.party2 as object) },
        contractDesc: s("contractDesc"), courtType: "", selectedClauses: [], additionalClauses: [],
      } as ContractsWizard);
    case "contract-review":
      return { ...contractReviewInput({ rPartyFocus: s("rPartyFocus"), rFears: s("rFears"), rOtherParty: s("rOtherParty"), contractType: "" }), contract_text: s("rContractText") };
    case "legal-opinion-consult": return consultRunInput("تجاري", s("description"));
    case "due-diligence":
      return ddRunInput({
        deal: asDealFacts(Object.fromEntries(Object.keys(EMPTY_DEAL).map((k) => [k, s(k)])))!, entityType: "شركة", entityName: s("entityName"), entityNumber: "", goal: "استحواذ", side: "مشترٍ",
        scope: Object.fromEntries(s("scope").split(",").map((id) => [id, true])), description: s("description"), unreadFiles: [],
      });
    case "legal-study":
      return studyRunInput({ classification: { caseType: s("caseType"), stage: s("stage"), position: s("position") }, areaLabel: s("topicArea"), description: s("description") });
    case "legal-research":
      return researchRunInput({
        researchType: s("researchType"), description: s("description"), keywords: [], sources: { nzamy: true, laws: true, judgments: false, decrees: false }, limit: "10", direction: "general", position: "",
      });
    case "legal-opinion-letter":
      return letterRunInput({
        typeLabel: "مطالبة مالية", senderRole: d.senderRole as "company", senderName: s("senderName"), recipientType: d.recipientType as "company",
        recipientName: s("recipientName"), govEntity: "", subject: s("letterSubject"), legalRef: "", deadlineDays: null, annexes: [],
      });
    case "legal-drafter":
      return analysisInput({
        kind: draftKindFromMemo(s("memoType"), s("memoSubType")) ?? "", clientRole: s("clientRole"), legalBranch: s("legalBranch"), caseText: s("caseText"),
        notes: s("lawyerNotes"), plaintiffName: s("plaintiffName"), defendantName: s("defendantName"),
        judgment: { court: "", number: "", date: "", text: "", reasons: "" }, readableFiles: 0,
      });
    case "sayegh-v2":
      return sayeghV2StudioInput({ kind: draftKindFromMemo(s("memoType"), s("memoSubType")) ?? "", clientRole: s("clientRole"), facts: s("caseText"), notes: s("lawyerNotes"), files: 0, legalBranch: s("legalBranch"), plaintiffName: s("plaintiffName"), defendantName: s("defendantName"), judgment: { court: "", number: "", date: "", text: "", reasons: "" } });
    default: return d;
  }
}

test("each sample is input the tool's own validator accepts", () => {
  assert.ok(samples.length >= 17, `samples: ${samples.length}`);
  for (const [tool, sample] of samples) {
    const checked = AI_TOOLS[tool].validateInput(builtInput(tool, sample.draft as Record<string, unknown>));
    assert.equal(checked.ok, true, `${tool}: ${checked.ok ? "" : checked.error}`);
    assert.ok(JSON.stringify(sample.draft).includes(SAMPLE_TAG_AR), `${tool}: the text itself says it is a sample`);
  }
});

/** Where each tool's page puts the kept fields back. */
const RESTORES: Record<string, string> = {
  communicate: "src/app/ai/legal-opinion/_components/ShortMessagePanel.tsx",
  "business-letter": "src/app/ai/business-letter/_components/BusinessLetterTool.tsx",
  "najiz-optimizer": "src/app/ai/najiz-optimizer/page.tsx",
  "quick-answer": "src/app/ai/assistant/_QuickAnswerMode.tsx",
  "library-assistant": "src/app/laws/research/_components/ResearchStudio.tsx",
  assistant: "src/app/ai/assistant/page.tsx",
  "case-brief": "src/components/ai/caseBrief/CaseBriefStudio.tsx",
  "brief-check": "src/app/ai/draft/_BriefReviewTab.tsx",
  wargaming: "src/app/ai/wargaming/page.tsx",
  "analyze-strength": "src/app/ai/wargaming/_StrengthPath.tsx",
  "contract-drafter": "src/app/ai/contract-drafter/page.tsx",
  "simple-contract": "src/app/ai/simple-contract/_components/SimpleContractTool.tsx",
  "contracts-pro": "src/app/ai/contracts/page.tsx",
  "contract-review": "src/app/ai/contracts/page.tsx",
  "legal-opinion-consult": "src/app/ai/legal-opinion/page.tsx",
  "legal-research": "src/app/ai/legal-opinion/page.tsx",
  "legal-study": "src/app/ai/legal-opinion/page.tsx",
  "due-diligence": "src/app/ai/legal-opinion/page.tsx",
  "legal-opinion-letter": "src/app/ai/legal-opinion/_components/LetterWorkflow.tsx",
  "legal-drafter": "src/app/ai/draft/page.tsx",
  "sayegh-v2": "src/app/ai/draft/page.tsx",
};

test("each sample's fields are the ones its page really puts back", () => {
  assert.deepEqual(samples.map(([t]) => t).sort(), Object.keys(RESTORES).sort());
  for (const [tool, sample] of samples) {
    const source = read(RESTORES[tool]);
    assert.match(source, new RegExp(`useToolDraft\\((?:"${tool}"|TOOL)`), tool);
    for (const field of Object.keys(sample.draft)) {
      // The deal card's fields are read together, by the list of its keys (dueDiligenceDeal.ts).
      const inDeal = field in EMPTY_DEAL && source.includes("Object.keys(EMPTY_DEAL).map((k) => [k, draftText(d, k)");
      assert.ok(inDeal || source.includes(`"${field}"`) || source.includes(`d.${field}`), `${tool}: ${field} is not read by ${RESTORES[tool]}`);
    }
  }
});

test("preparing a sample fills that tool only, marked, and keeps what the admin typed himself", () => {
  const storage = memoryStorage();
  saveToolDraft(storage, "assistant", { message: "نصي أنا" }, NOW);
  assert.equal(prepareToolSample(storage, "contract-review", NOW), "/ai/contracts?mode=review");
  assert.equal(prepareToolSample(storage, "contracts-pro", NOW), "/ai/contracts");
  assert.equal(loadToolDraft(storage, "contract-review", NOW), null, "two tools share the page: only the one asked for fills it");
  assert.equal(loadToolDraft(storage, "contracts-pro", NOW)?.[SAMPLE_MARK], true);
  assert.equal(sampleToolOnPage(storage, "/ai/contracts", NOW), "contracts-pro");
  assert.equal(sampleToolOnPage(storage, "/ai/assistant", NOW), null, "his own draft is not a sample");
  clearToolSamples(storage, NOW);
  assert.deepEqual([...storage.map.keys()], [toolDraftKey("assistant")]);
  assert.equal(prepareToolSample(storage, "floating", NOW), null);
  assert.equal(prepareToolSample(null, "assistant", NOW), null, "blocked storage opens nothing as if it were filled");
});

test("the page: the owner's words, no run started, no internal name on screen", () => {
  assert.equal(PREVIEW_TITLE_AR, "معاينة الورك فلوز والأدوات");
  assert.equal(PREVIEW_BADGE_AR, "بيئة معاينة إدارية");
  assert.equal(PREVIEW_OPEN_AR, "افتح الأداة ببيانات تجريبية");
  const page = read("src/app/dashboard/admin/ai-preview/page.tsx");
  assert.match(page, /prepareToolSample\(/);
  assert.doesNotMatch(page, /\/api\/v1\/ai\/runs|useAiRun|method:\s*"POST"/, "the page never starts a run");
  assert.doesNotMatch(page, /n8n|nzamy-ai|webhook/i);
});

test("the route is the stage-texts page's check: super_admin alone, read only, 503 when the settings cannot be read", () => {
  const route = read("src/app/api/v1/admin/ai-preview/route.ts");
  assert.match(route, /requireStaff\("settings\.write"\)/);
  assert.match(route, /gate\.role !== "super_admin"/);
  assert.match(route, /status: 503/);
  assert.doesNotMatch(route, /export async function (POST|PATCH|PUT|DELETE)/);
  assert.doesNotMatch(route, /user_id|output|\binput\b/, "a run's owner and text are never read");
  for (const role of ["operations", "auditor", "marketing"] as const) assert.equal(adminPageAllowed("/dashboard/admin/ai-preview", role), false, role);
  assert.equal(adminPageAllowed("/dashboard/admin/ai-preview", "super_admin"), true);
});

test("the tool page says the data is a sample, once for every /ai page and once on the research page", () => {
  const notice = read("src/components/ai/AdminPreviewNotice.tsx");
  assert.match(notice, /PREVIEW_BADGE_AR/);
  assert.match(notice, /لا يبدأ أي تشغيل من تلقاء نفسه/);
  // AdminToolsNotice is the one line the /ai layout draws above every tool; the sample's line rides with it.
  assert.match(read("src/app/ai/layout.tsx"), /<AdminToolsNotice \/>/);
  assert.equal(read("src/components/ai/AdminToolsNotice.tsx").split("<AdminPreviewNotice />").length - 1, 2, "with and without the admin's own line");
  assert.equal(read(RESTORES["library-assistant"]).split("<AdminPreviewNotice />").length - 1, 1);
});
