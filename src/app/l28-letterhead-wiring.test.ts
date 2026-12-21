/**
 * l28 Track L (owner item ٨) — the letterhead on exports: the wiring.
 *
 * The owner: «ربط نظام الهوية والورق المروّس الموجود بالفعل … بجميع مخرجات
 * التصدير (Word / طباعة / PDF) … مع خيار تفعيل/إيقاف الورق المروّس عند التصدير».
 *
 *   - AiResultActions takes `letterhead` (opt-in per tool). A lawyer or a firm
 *     (letterheadScopesFor) then sees the toggle «على الورق المروّس الرسمي», ON by
 *     default: Word and print on the letterhead; OFF, the plain pair again.
 *     Everyone else gets the plain pair exactly as before; a tool that does not
 *     pass `letterhead` is unchanged for everyone.
 *   - LetterheadExportBar's buttons are reused, not copied; with a plain
 *     fallback they draw the plain pair (and say so) when the letterhead cannot
 *     be used, so a lawyer is never left without Word and print, and an empty
 *     header is never printed.
 *   - Wired: legal-opinion (consultation, letters, the short message), the
 *     drafter (legal-drafter, sayegh-v2), contracts (contract-drafter,
 *     contracts-pro, contract review), the advisor (quick answer, chat replies).
 *   - An export never charges or logs.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/l28-letterhead-wiring.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("..", import.meta.url));
/** Source without comments. */
const code = (rel: string) =>
  readFileSync(join(SRC, rel), "utf8")
    .replace(/\r\n/g, "\n")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

const ACTIONS = "components/AiResultActions.tsx";
const TOGGLE = "components/letterhead/LetterheadToggleExport.tsx";
const BAR = "components/letterhead/LetterheadExportBar.tsx";
const REPLY = "app/ai/assistant/_ReplyExport.tsx";

/** The <AiResultActions …/> tags of a file. */
function mounts(rel: string): string[] {
  const s = code(rel);
  const tags = s.match(/<AiResultActions\b[\s\S]*?\/>/g) ?? [];
  assert.equal(tags.length, (s.match(/<AiResultActions\b/g) ?? []).length, `every mount read: ${rel}`);
  return tags;
}

test("AiResultActions: `letterhead` is opt-in; the toggle replaces the plain pair only where a tool passes it", () => {
  const s = code(ACTIONS);
  assert.match(s, /letterhead\?: \{ title: string; blocks\?: DocBlock\[\] \};/);
  assert.ok(s.includes('import LetterheadToggleExport from "@/components/letterhead/LetterheadToggleExport";'));
  assert.match(
    s,
    /\{showExport && \(letterhead\s*\? <LetterheadToggleExport text=\{text\} title=\{letterhead\.title\} blocks=\{letterhead\.blocks\} filename=\{filename\} plain=\{plainPair\} \/>\s*: !\(letterheadBeside && \(user\?\.userType === "lawyer" \|\| user\?\.userType === "firm"\)\) && plainPair\)\}/,
    "letterhead → the toggle (which keeps the plain pair as its fallback); otherwise exactly as before",
  );
  // the plain pair is the one that was there: Word on the click, print through AiResultPrint
  const pair = s.slice(s.indexOf("const plainPair = ("), s.indexOf("return (\n"));
  assert.ok(pair.includes("onClick={() => void handleWord()}") && pair.includes("<AiResultPrint key={printRun}"), "the same plain pair");
  assert.doesNotMatch(s, /^import .*plainDocx/m, "the Word writer still loads on the click");
});

test("the toggle: «على الورق المروّس الرسمي», ON by default, a real switch, shown only to letterhead accounts", () => {
  const s = code(TOGGLE);
  assert.match(s, /^\s*["']use client["']/m);
  assert.ok(s.includes('export const LETTERHEAD_TOGGLE_LABEL_AR = "على الورق المروّس الرسمي";'));
  assert.ok(s.includes("const [on, setOn] = useState(true);"), "ON by default");
  assert.match(s, /<input\s+type="checkbox"\s+role="switch"\s+checked=\{on\}\s+aria-checked=\{on\}\s+onChange=\{\(e\) => setOn\(e\.target\.checked\)\}/);
  assert.ok(s.includes("const scopes = useLetterheadScopes();"));
  assert.ok(s.includes("if (scopes.length === 0) return <>{plain}</>;"), "individuals, companies and everyone else: the plain pair, nothing more");
  assert.match(s, /\{on \? \(\s*<ExportButtons[\s\S]{0,300}plain=\{plain\}[\s\S]{0,40}\/>\s*\) : plain\}/, "ON → the letterhead buttons; OFF → the plain pair");
  assert.ok(s.includes("blocks={blocks ?? resultBlocks(text, title)}"), "a text tool's letterhead is its text: the ungrounded label rides along");
  assert.ok(s.includes("filename={safeFilename(filename)}"));
  assert.doesNotMatch(s, /text-(gray|slate|zinc)-(100|200)\b/, "no dark-mode surface token as text");
});

test("LetterheadExportBar: the buttons are shared; with a plain fallback they never leave a lawyer without Word and print", () => {
  const s = code(BAR);
  assert.match(s, /export function useLetterheadScopes\(\): BrandingScope\[\]/);
  assert.match(s, /export function ExportButtons\(/);
  assert.ok(s.includes("const choice = letterheadExportChoice({ toggleOn: true, status: state.status, identity });"));
  assert.match(s, /if \(choice\.use === "plain"\) \{\s*return \(\s*<>\s*\{plain\}/, "an error or a nameless identity → the plain pair");
  assert.ok(s.includes("{choice.note}"), "… and the screen says the file goes out without a header");
  assert.ok(s.includes("const empty = state.status === \"ready\" && !letterheadIdentityUsable(identity);"));
  assert.match(s, /const disabled = !identity \|\| empty \|\| safe\.length === 0;/, "the bar alone (hearings, case summary): never an empty header");
  assert.ok(s.includes("{LETTERHEAD_EMPTY_AR}"));
  // the bar's own gate is unchanged
  assert.ok(s.includes('if (!inline && state.status === "error" && [401, 403, 404].includes(state.httpStatus)) return null;'));
  assert.match(s, /export default function LetterheadExportBar\(props: BarProps\) \{\s*const scopes = useLetterheadScopes\(\);/);
});

test("legal-opinion: the consultation and the letter fold the bar into the result actions", () => {
  const rel = "app/ai/legal-opinion/_components/AiOpinionPanel.tsx";
  const [tag, ...rest] = mounts(rel);
  assert.equal(rest.length, 0);
  // SIM-3 / OP-5: the export carries «حالة الجاهزية» last.
  assert.match(tag, /letterhead=\{\{\s*title: letter \? letter\.title : "استشارة قانونية",\s*blocks: withReadinessBlocks\(answer \? consultAnswerBlocks\(answer\) : letter \? letterDraftBlocks\(letter\) : \[\], readiness\),\s*\}\}/);
  assert.doesNotMatch(tag, /letterheadBeside/);
  assert.doesNotMatch(code(rel), /<LetterheadExportBar|import LetterheadExportBar/, "no second pair beside it");
});

test("legal-opinion: the short message (email / WhatsApp) gets the toggle too", () => {
  const [tag] = mounts("app/ai/legal-opinion/_components/ShortMessagePanel.tsx");
  assert.ok(tag.includes("text={output ?? \"\"}"));
  assert.ok(tag.includes("letterhead={{ title: selectedType.label }}"));
});

test("the drafter: legal-drafter's three writers become one bar; the old .doc writer is gone", () => {
  const rel = "components/draft/steps/StepAiDraft.tsx";
  const [tag, ...rest] = mounts(rel);
  assert.equal(rest.length, 0);
  assert.match(tag, /<AiResultActions text=\{written\} filename=\{spec\.label\} collectorSource="other" letterhead=\{\{ title: pleading\.title, blocks: pleadingBlocks\(pleading\) \}\} \/>/);
  const s = code(rel);
  for (const gone of ["<LetterheadExportBar", "showExport={false}", "downloadWord", "pleadingWordHtml", "wordFailed", "application/msword"]) {
    assert.ok(!s.includes(gone), gone);
  }
});

test("the drafter: the integrated drafter's memo (sayegh-v2), only once no blank is left", () => {
  const rel = "components/ai/sayegh/SayeghV2RunView.tsx";
  const [tag, ...rest] = mounts(rel);
  assert.equal(rest.length, 0);
  assert.ok(tag.includes('letterhead={{ title: memo.title || "مذكرة", blocks: sayeghV2MemoBlocks(memo) }}'));
  assert.match(code(rel), /\{!refusal && \(\s*<AiResultActions/, "the export bar only with no blank left (س١٣)");
});

test("contracts: contract-drafter (the bar folded in), contracts-pro and the contract review", () => {
  const drafter = "app/ai/contract-drafter/_components/StepContractResult.tsx";
  const [tag] = mounts(drafter);
  assert.ok(tag.includes("letterhead={aiDraft ? { title: aiDraft.draft.title, blocks: contractBlocks(aiDraft.draft) } : undefined}"));
  assert.doesNotMatch(tag, /letterheadBeside/);
  assert.doesNotMatch(code(drafter), /<LetterheadExportBar|import LetterheadExportBar/);

  const [pro] = mounts("components/contracts/steps/draft/StepGenerate.tsx");
  assert.ok(pro.includes("letterhead={{ title: draft.title, blocks: contractsProBlocks(draft) }}"));

  const [review] = mounts("components/contracts/ContractReviewReport.tsx");
  assert.ok(review.includes("text={contractReviewText(review, manual, decisions, gaps)}"));
  assert.ok(review.includes('letterhead={{ title: "تقرير مراجعة العقد" }}'));
});

test("the advisor: the quick answer's export carries the ungrounded label onto the letterhead (no blocks: the labelled text is the document)", () => {
  const [tag] = mounts("app/ai/assistant/_QuickAnswerMode.tsx");
  assert.ok(tag.includes("text={quickAnswerExportText(stripCitationMarkers(answer), ungrounded)}"));
  assert.ok(tag.includes('letterhead={{ title: "إجابة قانونية مختصرة" }}'));
  assert.doesNotMatch(tag, /blocks:/, "a blocks list here would drop the label from the paper");
});

test("the advisor: each chat reply can be exported, by lawyers and firms, one reply at a time", () => {
  const page = code("app/ai/assistant/page.tsx");
  assert.ok(page.includes('import { ReplyExport } from "./_ReplyExport";'));
  assert.ok(page.includes("{!isUser && !msg.failed && <ReplyExport text={stripCitationMarkers(msg.content)} isDark={isDark} />}"), "an answer, never a refusal");
  const s = code(REPLY);
  assert.match(s, /^\s*["']use client["']/m);
  assert.ok(s.includes("if (letterheadScopesFor({ userType: user.userType, affiliation: user.affiliation }, false).length === 0 || !text.trim()) return null;"), "only letterhead accounts; nobody else's chat changes");
  assert.ok(s.includes("aria-expanded={open}"));
  assert.match(s, /\{open && \(\s*<AiResultActions\s+text=\{text\}[\s\S]{0,200}letterhead=\{\{ title: ASSISTANT_REPLY_LETTERHEAD_TITLE \}\}/, "the bar mounts only for the reply opened");
});

test("an export never charges points and never logs (the new files too)", () => {
  for (const rel of [ACTIONS, TOGGLE, BAR, REPLY]) {
    const s = code(rel);
    for (const banned of [/useAiRun/, /\/api\/v1\/ai\b/, /\/points\b/, /debitPoints|chargePoints|spend_points|chargedPoints/, /\bconsole\./, /\blogger\b/, /captureException/]) {
      assert.ok(!banned.test(s), `${rel}: ${banned}`);
    }
  }
});

test("/laws/research: the researcher's answer gets the toggle; its plain Word stays for everyone else", () => {
  const s = code("app/laws/research/_components/ResearchAnswerActions.tsx");
  assert.ok(s.includes('import LetterheadToggleExport from "@/components/letterhead/LetterheadToggleExport";'));
  assert.match(s, /<LetterheadToggleExport\s+text=\{text\}[\s\S]{0,200}plain=\{\s*<button type="button" onClick=\{\(\) => void word\(\)\}/);
});

test("simple-contract: its result bar carries the contract's blocks for the letterhead", () => {
  const s = code("app/ai/simple-contract/_components/SimpleContractTool.tsx");
  assert.ok(s.includes("letterhead={{ title: draft.title, blocks: contractBlocks(draft) }}"));
});
