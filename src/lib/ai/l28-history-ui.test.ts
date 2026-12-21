/**
 * l28-history-ui.test.ts — batch l28 Track H, the screens: the drawer «سجل
 * أعمالك السابقة في هذه الأداة» mounted once by the /ai layout, AiHistoryList's
 * new drawer mode (backward compatible), «سجلّي كاملاً» only for the accounts
 * its page admits, and copy + Word + print on /ai/runs/<id>.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/l28-history-ui.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

// Review minors 1, 2, 11: nothing floats over the text (owner N02-3/4,
// siteAssistant/visibility.ts); the row is in the page's flow, drawn only where
// the page itself is; the panel is an overlay that handles focus.
test("the /ai layout draws the row inside AIShell, right above the page, and only when the page itself is drawn", () => {
  const layout = read("app/ai/layout.tsx");
  assert.equal((layout.match(/<AiToolHistoryDrawer \/>/g) ?? []).length, 1);
  assert.ok(layout.includes('import AiToolHistoryDrawer from "@/components/ai/AiToolHistoryDrawer";'));
  const shell = layout.slice(layout.indexOf("function AIShell"));
  // The row rides with the page element itself: `tool` draws it only when it draws the page, never over
  // ReservedLock, LawyerOnlyToolNotice, LicenceRequiredNotice or AILoading.
  assert.ok(shell.startsWith("function AIShell({ children: content }: { children: React.ReactNode }) {"));
  assert.ok(shell.includes("const page = <><AiToolHistoryDrawer />{content}</>;"));
  assert.match(shell, /\) : licence\.state === "unknown" \? \(\s*<AILoading \/>\s*\) : \(\s*page\s*\);/);
  // lawyerOnlyTools.test.ts pins this line unchanged.
  assert.ok(shell.includes("const children = <><AdminToolsNotice /><LicenceRequiredBanner userType={user.userType} />{tool}</>;"));
  assert.ok(shell.indexOf("const page = ") < shell.indexOf("const tool = "));
  const outer = layout.slice(0, layout.indexOf("function AIShell"));
  assert.ok(!outer.includes("<AiToolHistoryDrawer"), "no longer mounted beside the top-up host");
});

test("the row: in the flow (nothing fixed over the text), the page's tools from its path, only those tool-status says are usable", () => {
  const d = read("components/ai/AiToolHistoryDrawer.tsx");
  assert.ok(d.includes('export const AI_TOOL_HISTORY_TITLE = "سجل أعمالك السابقة في هذه الأداة";'));
  assert.ok(d.includes("const pathname = usePathname();"));
  assert.ok(d.includes("historyDrawerTools({\n        pathname,\n        loading: user.loading,\n        isLoggedIn: user.isLoggedIn,\n        userType: user.userType,\n        practiceKind: user.practiceKind,\n        isFirmMember: !!user.firmMembership,\n        simulatesConsultant,\n      })"));
  // «قريباً»: the page's own tool-status answer, read the same way (useToolUsable): an admin sees every tool open.
  assert.ok(d.includes("void Promise.all(list.map((t) => readToolUsable(t))).then((answers) => {"));
  assert.ok(d.includes("const shown = showAll ? tools : usable && usable.key === key ? usable.tools : [];"));
  assert.ok(d.includes("if (shown.length === 0) return null;"));
  assert.ok(d.includes("<AiHistoryList isDark={isDark} tools={shown} openInTool onNavigate={() => close(false)} />"));
  // The trigger is a row in the flow: no fixed or absolute box outside the panel's overlay.
  const row = d.slice(d.indexOf("<div data-ai-tool-history-row"), d.indexOf("{open && ("));
  assert.ok(row.length > 0, "the row");
  assert.doesNotMatch(row, /\b(?:fixed|absolute|sticky)\b/);
  assert.ok(row.includes("{AI_TOOL_HISTORY_TITLE}"), "the owner's words on the row itself");
  assert.ok(row.includes("print:hidden"));
  assert.doesNotMatch(d, /fixed left-0 top-1\/2/);
  assert.doesNotMatch(d, /text-(?:gray|slate|zinc)-(?:100|200)\b/, "no surface gray as text (dark-mode trap)");
});

test("the panel: a labelled modal dialog; focus moves in, stays in, returns to the row; Escape closes; the page under it does not scroll", () => {
  const d = read("components/ai/AiToolHistoryDrawer.tsx");
  assert.ok(d.includes('role="dialog"') && d.includes('aria-modal="true"') && d.includes('aria-labelledby="ai-tool-history-title"'));
  assert.ok(d.includes("closeRef.current?.focus();"), "focus in");
  assert.ok(d.includes('if (e.key !== "Tab" || !panel) return;'), "focus trapped");
  assert.ok(d.includes("if (restoreFocus.current) triggerRef.current?.focus();"), "focus back to the row");
  assert.ok(d.includes('if (e.key === "Escape") {'));
  assert.ok(d.includes('document.body.style.overflow = "hidden";') && d.includes("document.body.style.overflow = before;"), "body scroll locked, then restored");
  // Another page closes it without pulling focus back.
  assert.match(d, /useEffect\(\(\) => \{\s*restoreFocus\.current = false;\s*setOpen\(false\);\s*\}, \[pathname\]\);/);
});

test("AiHistoryList: the old props still work; the drawer mode reads ?tools= and opens each run in its tool", () => {
  const l = read("components/ai/AiHistoryList.tsx");
  // Backward compatible: <AiHistoryList isDark tool="…" recent /> and <AiHistoryList isDark /> unchanged.
  assert.match(l, /isDark: boolean;\n  tool\?: string;\n  recent\?: boolean;/);
  assert.ok(l.includes('else if (filter) q.set("tool", filter);'));
  assert.ok(l.includes('if (toolsKey) q.set("tools", toolsKey);'));
  assert.ok(l.includes("{!recent && !tools && ("), "no all-tools filter in the drawer");
  assert.ok(l.includes("const href = reopenHref(run.tool, run.id);"));
  assert.ok(l.includes("href && href !== run.href"), "a fallback tool keeps the one «الجواب كاملاً» link");
  assert.ok(l.includes("افتح النتيجة"));
  // Every «افتح النتيجة» is a fresh load (this page or another), so the page's useAiRun reads ?run= on mount
  // whatever the router does; the press is marked so a waiting tool draft does not win over it (review minor 3).
  assert.ok(l.includes("onClick={(e) => { markReopenIntent(sessionStore(), run.id); onNavigate?.(); reopenLoad(href, e); }}"));
  assert.ok(l.includes("function reopenLoad(href: string, e: MouseEvent<HTMLAnchorElement>): void {"));
  assert.doesNotMatch(l, /samePageLoad|!== window\.location\.pathname\) return;/);
  assert.ok(l.includes("window.location.assign(href);"));
  assert.ok(l.includes("<Link href={run.href} onClick={() => onNavigate?.()} className={chip}>"), "the whole run's page is unchanged");
});

test("«سجلّي كاملاً»: hidden for every account the edge sends away from its page (an independent consultant too), and while the session loads", () => {
  const l = read("components/ai/AiHistoryList.tsx");
  assert.ok(l.includes("const fullHistoryAllowed = canOpenFullHistory({ userType: user.userType, practiceKind: user.practiceKind, isFirmMember: !!user.firmMembership });"));
  assert.ok(l.includes("const showFullHistoryLink = (recent || !!tools) && load.state === \"ready\" && !user.loading && fullHistoryAllowed;"));
  assert.ok(l.includes("export const AI_HISTORY_PAGE_PATH = FULL_HISTORY_PATH;"), "the gate and the link name one page");
  assert.ok(l.includes("{showFullHistoryLink && ("));
  assert.equal((l.match(/href=\{AI_HISTORY_PAGE_PATH\}/g) ?? []).length, 1, "no other way to the page");
});

test("«أعد الطرح» copies the whole question when the list shows an excerpt (?id=, the user's own run)", () => {
  const l = read("components/ai/AiHistoryList.tsx");
  assert.ok(l.includes('if (question.endsWith("…")) {'));
  assert.ok(l.includes("fetch(`/api/v1/ai/history?id=${encodeURIComponent(run.id)}`, { cache: \"no-store\" })"));
});

test("/ai/runs/<id>: copy, Word and print beside «حفظ في القضية»; the save button's block is unchanged", () => {
  const p = read("app/ai/runs/[id]/page.tsx");
  // sayeghV2View.test.ts pins this block's shape.
  assert.match(p, /\{view\.kind === "output" && !sayeghMemo && !ownView && view\.blocks\.length > 0 && \(\s*<SaveToCaseButton/);
  assert.ok(p.includes("<SaveToCaseButton\n          text={resultText}"));
  const bar = p.slice(p.indexOf("<AiResultActions"), p.indexOf("/>", p.indexOf("<AiResultActions")));
  assert.ok(bar.includes("text={resultText}"));
  assert.ok(bar.includes("showSaveToCase={false}"), "one «حفظ في القضية», not two");
  assert.ok(bar.includes("showCollector={false}"));
  assert.ok(p.includes("{view.kind === \"output\" && !sayeghMemo && !ownView && !notCourtReady && resultText.trim() !== \"\" && ("), "a memo with blanks is not exported");
  assert.ok(p.includes(".filter((b) => b.heading !== FOLLOWUPS_LABEL_AR)"), "the suggested questions are not part of the exported answer");
  const actions = read("components/AiResultActions.tsx");
  assert.ok(actions.includes('import("@/lib/docx/plainDocx")'), "Word is the plain package");
  assert.ok(actions.includes("<AiResultPrint"), "print / PDF");
});

// ── review I-4: an ungrounded general answer keeps its label on /ai/runs/<id> ──

test("the ungrounded label: the owner's words (the quick-answer page's, at either of its homes), prefixed only to an ungrounded answer", async () => {
  const { UNGROUNDED_LABEL_AR, isUngroundedRun, withUngroundedLabel } = await import("./runOutputBlocks.ts");
  // Track M moves _quickAnswer.ts from quick-answer/ to assistant/: whichever exists holds the same words.
  const homes = ["app/ai/quick-answer/_quickAnswer.ts", "app/ai/assistant/_quickAnswer.ts"].filter((rel) => existsSync(new URL(`../../${rel}`, import.meta.url)));
  assert.ok(homes.length >= 1, "the quick-answer helpers exist somewhere");
  for (const rel of homes) {
    const m = /export const QUICK_ANSWER_UNGROUNDED_LABEL = "([^"]+)";/.exec(read(rel));
    assert.ok(m, rel);
    assert.equal(UNGROUNDED_LABEL_AR, m![1], rel);
    // The same shape as quickAnswerExportText(answer, true): the label, a blank line, the answer.
    assert.ok(read(rel).includes("return ungrounded ? `${QUICK_ANSWER_UNGROUNDED_LABEL}\\n\\n${answer}` : answer;"), rel);
  }
  assert.equal(UNGROUNDED_LABEL_AR, "إجابة عامة بلا سند مرجعي — تحقق منها");
  assert.equal(isUngroundedRun({ answer: "ج", ungrounded: true }), true);
  for (const out of [{ answer: "ج" }, { answer: "ج", ungrounded: "true" }, { ungrounded: 1 }, null, undefined, [true], "ungrounded"]) {
    assert.equal(isUngroundedRun(out), false, JSON.stringify(out));
  }
  assert.equal(withUngroundedLabel("يستحق العامل ثلث المكافأة.", { answer: "x", ungrounded: true }), `${UNGROUNDED_LABEL_AR}\n\nيستحق العامل ثلث المكافأة.`);
  assert.equal(withUngroundedLabel("يستحق العامل ثلث المكافأة.", { answer: "x" }), "يستحق العامل ثلث المكافأة.");
  assert.equal(withUngroundedLabel("  ", { ungrounded: true }), "  ", "no label over nothing (no export bar either)");
});

test("/ai/runs/<id>: the label is shown above an ungrounded answer and goes with copy, .txt, Word, print and «حفظ في القضية»", () => {
  const p = read("app/ai/runs/[id]/page.tsx");
  assert.ok(p.includes('import { FOLLOWUPS_LABEL_AR, isUngroundedRun, UNGROUNDED_LABEL_AR, withUngroundedLabel } from "@/lib/ai/runOutputBlocks";'));
  assert.ok(p.includes("const ungrounded = view.kind === \"output\" && isUngroundedRun(run.output);"));
  assert.ok(p.includes("const resultText = withUngroundedLabel(\n    view.blocks"), "one text for every way out");
  assert.match(p, /\{ungrounded && \(\s*<p role="note"[^>]*>\s*\{UNGROUNDED_LABEL_AR\}\s*<\/p>\s*\)\}\s*\{view\.blocks\.map/);
  // Both ways out read resultText (pinned above): SaveToCaseButton and AiResultActions.
  assert.equal((p.match(/text=\{resultText\}/g) ?? []).length, 2);
  // The quick-answer helpers are Track M's to move: the run page imports neither home.
  assert.doesNotMatch(p, /_quickAnswer/);
  assert.doesNotMatch(p, /text-(?:gray|slate|zinc)-(?:100|200)\b/);
});
