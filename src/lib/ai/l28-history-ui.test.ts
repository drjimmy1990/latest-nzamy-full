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
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("the /ai layout mounts the drawer once, beside the top-up host", () => {
  const layout = read("app/ai/layout.tsx");
  assert.equal((layout.match(/<AiToolHistoryDrawer \/>/g) ?? []).length, 1);
  assert.ok(layout.indexOf("<TopUpModalHost />") < layout.indexOf("<AiToolHistoryDrawer />"));
  assert.ok(layout.includes('import AiToolHistoryDrawer from "@/components/ai/AiToolHistoryDrawer";'));
});

test("the drawer: the page's tools from its path; nothing on /ai, for a visitor, while loading or with no tool", () => {
  const d = read("components/ai/AiToolHistoryDrawer.tsx");
  assert.ok(d.includes("historyDrawerTools({ pathname, loading: user.loading, isLoggedIn: user.isLoggedIn })"));
  assert.ok(d.includes("const pathname = usePathname();"));
  assert.ok(d.includes("if (tools.length === 0) return null;"));
  assert.ok(d.includes('export const AI_TOOL_HISTORY_TITLE = "سجل أعمالك السابقة في هذه الأداة";'));
  assert.ok(d.includes("<AiHistoryList isDark={isDark} tools={tools} openInTool onNavigate={() => setOpen(false)} />"));
  // The trigger: the free middle of the left edge, never a bottom corner (the floating buttons), hidden in print.
  assert.match(d, /className=\{`fixed left-0 top-1\/2 z-\[44\] -translate-y-1\/2 print:hidden /);
  assert.doesNotMatch(d, /\bbottom-\d/);
  // The panel is a labelled dialog that closes on Escape, on the backdrop and on another page.
  assert.ok(d.includes('role="dialog"') && d.includes('aria-modal="true"') && d.includes('aria-labelledby="ai-tool-history-title"'));
  assert.ok(d.includes('if (e.key === "Escape") setOpen(false);'));
  assert.match(d, /useEffect\(\(\) => \{\s*setOpen\(false\);\s*\}, \[pathname\]\);/);
  assert.doesNotMatch(d, /text-(?:gray|slate|zinc)-(?:100|200)\b/, "no surface gray as text (dark-mode trap)");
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
  // A run of the page the person is on: a fresh load, so the page's useAiRun reads ?run=.
  assert.ok(l.includes("if (href.split(/[?#]/)[0] !== window.location.pathname) return;"));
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
  assert.match(p, /\{view\.kind === "output" && !sayeghMemo && view\.blocks\.length > 0 && \(\s*<SaveToCaseButton/);
  assert.ok(p.includes("<SaveToCaseButton\n          text={resultText}"));
  const bar = p.slice(p.indexOf("<AiResultActions"), p.indexOf("/>", p.indexOf("<AiResultActions")));
  assert.ok(bar.includes("text={resultText}"));
  assert.ok(bar.includes("showSaveToCase={false}"), "one «حفظ في القضية», not two");
  assert.ok(bar.includes("showCollector={false}"));
  assert.ok(p.includes("{view.kind === \"output\" && !sayeghMemo && !notCourtReady && resultText.trim() !== \"\" && ("), "a memo with blanks is not exported");
  assert.ok(p.includes(".filter((b) => b.heading !== FOLLOWUPS_LABEL_AR)"), "the suggested questions are not part of the exported answer");
  const actions = read("components/AiResultActions.tsx");
  assert.ok(actions.includes('import("@/lib/docx/plainDocx")'), "Word is the plain package");
  assert.ok(actions.includes("<AiResultPrint"), "print / PDF");
});
