/**
 * strategicMap.wiring.test.ts — ENH-15: the strategic case map on @xyflow/react.
 * The canvas is a React component; what must hold is pinned by reading its
 * source, like _canvas-wiring.test.ts does for the old canvas.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/dashboard/caseMap/strategicMap.wiring.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
// LF either way: body() looks for a "  };" line, which a CRLF (Windows) checkout spells with \r
const read = (f: string) => (existsSync(join(here, f)) ? readFileSync(join(here, f), "utf8").replace(/\r\n/g, "\n") : "");
const canvas = read("StrategicMapCanvas.tsx");
const card = read("CaseMapCard.tsx");
const edge = read("CaseMapEdge.tsx");
const frame = read("CaseMapGroupFrame.tsx");
const menus = read("CaseMapMenus.tsx");

test("the five canvas files exist", () => {
  for (const [name, src] of Object.entries({ canvas, card, edge, frame, menus })) {
    assert.ok(src.length > 0, `${name} missing`);
  }
});

test("the flow sits in a left-to-right wrapper (the page is RTL)", () => {
  assert.match(canvas, /dir="ltr"/);
  assert.match(canvas, /<ReactFlow\b/);
});

test("a drag is ONE moveNodes when it ends, and cards snap to an 8px grid", () => {
  assert.match(canvas, /onNodeDragStop=/);
  assert.match(canvas, /type: "moveNodes"/);
  assert.match(canvas, /snapGrid=\{\[8, 8\]\}/);
});

test("the old hand-drawn canvas is not mounted here", () => {
  for (const src of [canvas, card, edge, frame, menus]) {
    assert.doesNotMatch(src, /from ["'][^"']*CaseGraphView["']/);
    assert.doesNotMatch(src, /<CaseGraphView/);
  }
});

test("saving goes through the persistence hook", () => {
  assert.match(canvas, /useCaseMapPersistence\(/);
});

test("a failed read shows no canvas and offers «إعادة المحاولة»", () => {
  assert.match(canvas, /loadState === "readError"/);
  assert.match(canvas, /إعادة المحاولة/);
  assert.match(canvas, /retryLoad/);
});

test("the keyboard leaves text fields alone", () => {
  // the decision lives in caseMapKeys.ts (behaviour in caseMapKeys.test.ts)
  const keys = read("caseMapKeys.ts");
  assert.match(keys, /isEditableTarget\(ctx\.target\) \|\| isEditableTarget\(ctx\.active\)/);
  assert.match(keys, /historyShortcut\(/);
  assert.match(keys, /boardShortcut\(/);
  assert.match(canvas, /boardKey\(e, \{/);
});

test("Delete is ours, not xyflow's (one undo step, through the reducer)", () => {
  assert.match(canvas, /deleteKeyCode=\{null\}/);
});

test("a new connection is a neutral arrow with no label", () => {
  assert.match(canvas, /type: "connect"/);
  assert.match(canvas, /type: "neutral", label: ""/);
});

test("the conflict banner, draft offer and save chip keep the old view's words", () => {
  for (const s of ["حمّل النسخة المحفوظة", "احتفظ بنسختي", "تعديلات من زيارة سابقة لم تُحفظ", "استعدها", "تجاهلها", "محفوظة"]) {
    assert.ok(canvas.includes(s), s);
  }
});

test("an empty board says so honestly and adds nothing", () => {
  assert.match(canvas, /لوحة فارغة/);
  assert.doesNotMatch(canvas, /MOCK_|sample/i);
});

test("a card shows its kind, the urgent text badge and where it came from", () => {
  assert.match(card, /TYPE_CONFIG\[/);
  assert.match(card, /أولوية قصوى/);
  assert.match(card, /nz-urgent-glow/);
  assert.match(card, /من ملف القضية: /);
  assert.match(card, /CardMarkdownView/);
  assert.match(card, /LinkCardBody/);
  assert.match(card, /ChecklistCardBody/);
});

test("the card menu: seven colours plus default, urgent, notes, delete", () => {
  assert.match(menus, /CASE_MAP_COLORS\.map/);
  for (const s of ["افتراضي", "أولوية قصوى", "ملاحظات", "حذف"]) assert.ok(menus.includes(s), s);
});

test("arrows are drawn border to border in the three styles", () => {
  assert.match(edge, /edgeCurve\(/);
  assert.match(edge, /EDGE_CONFIG\[/);
  assert.match(edge, /strokeDasharray/);
});

test("a locked group's frame header moves all its cards", () => {
  assert.match(frame, /locked/);
  assert.match(read("caseMapModel.ts"), /export const FRAME_PREFIX = "frame:"/);
  assert.match(canvas, /\$\{FRAME_PREFIX\}\$\{f\.id\}/);
  assert.match(menus, /فك المجموعة/);
});

// ── Task 5: the toolbar ──────────────────────────────────────────────────────

const toolbar = read("StrategicMapToolbar.tsx");

/** The body of `const <name> = …` up to the next line that closes it at two spaces. */
function body(src: string, name: string): string {
  const start = src.indexOf(`const ${name} =`);
  if (start < 0) return "";
  const end = src.indexOf("\n  };\n", start);
  return src.slice(start, end < 0 ? undefined : end);
}
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

test("the toolbar's buttons come in the agreed order", () => {
  const order = ["بطاقة", "استيراد من القضية", "اقترح سنداً نظامياً", "ترتيب", "ملء", "وسيلة الإيضاح"];
  let at = -1;
  for (const s of order) {
    const i = toolbar.indexOf(s, at + 1);
    assert.ok(i > at, `«${s}» out of order or missing`);
    at = i;
  }
});

test("import and the AI card are hidden, not disabled, when not available", () => {
  assert.match(toolbar, /\{(p\.)?onImport && \(/);
  assert.match(toolbar, /\{(p\.)?onSuggest && \(/);
  assert.match(canvas, /canSeeLawyerTools\(/);
});

test("an import is ONE addNodes", () => {
  const b = body(canvas, "importCandidates");
  assert.match(b, /candidatesToNodes\(/);
  assert.equal(count(b, /dispatch\(/g), 1);
  assert.match(b, /type: "addNodes"/);
});

test("the AI card asks through askCanvasCard and adds ONE addNodes; points short → top-up", () => {
  const b = body(canvas, "suggestLawCards");
  assert.match(b, /askCanvasCard\(/);
  assert.match(b, /suggestionsToNodes\(/);
  assert.equal(count(b, /dispatch\(/g), 1);
  assert.match(b, /اختر بطاقة أو أكثر من اللوحة أولاً، ثم اضغط «اقترح سنداً نظامياً»\./);
  assert.match(toolbar, /CANVAS_CARD_TOPUP_HREF/);
  assert.match(toolbar, /اشحن رصيدك/);
});

test("«ترتيب» animates on the screen and records ONE moveNodes; leaving cancels the frame", () => {
  const b = body(canvas, "arrange");
  assert.match(b, /arrangeTargets\(/);
  assert.match(b, /arrangeFrames\(/);
  assert.match(b, /requestAnimationFrame\(/);
  assert.equal(count(b, /dispatch\(/g), 1);
  assert.match(b, /type: "moveNodes"/);
  assert.match(canvas, /useEffect\(\s*\(\)\s*=>\s*\(\)\s*=>\s*\{?\s*if \(arrangeRaf\.current !== null\) cancelAnimationFrame\(arrangeRaf\.current\)/);
});

test("zoom buttons keep the saved view in step", () => {
  assert.match(canvas, /rf\.zoomIn\(/);
  assert.match(canvas, /rf\.zoomOut\(/);
  assert.match(canvas, /rf\.fitView\(/);
  assert.match(canvas, /rf\.getViewport\(\)/);
});

test("the legend shows the eight kinds and the three arrow styles", () => {
  assert.match(toolbar, /TYPE_CONFIG/);
  assert.match(toolbar, /EDGE_TYPE_LABELS/);
});

// ── CP1 review fixes (see caseMapKeys / caseMapModel / persistence tests) ───

test("CP1: the keyboard is read on the whole page, as the old canvas did (not only after a click on the board)", () => {
  assert.match(canvas, /window\.addEventListener\("keydown", /);
  assert.match(canvas, /window\.removeEventListener\("keydown", /);
  assert.match(canvas, /boardKey\(/);
  assert.doesNotMatch(canvas, /onKeyDown=\{onKeyDown\}/);
});

test("CP1: a plain wheel scrolls the page; Ctrl+wheel and pinch zoom", () => {
  assert.match(canvas, /preventScrolling=\{false\}/);
});

test("CP1: the open fit is decided once; the saved camera is the one on screen at the change", () => {
  assert.doesNotMatch(canvas, /\bfitView=\{/, "no fitView prop: flipping it false→true re-fits when the first card arrives");
  assert.match(canvas, /fitOnOpen\.current/);
  assert.match(canvas, /readViewport: /);
  assert.match(canvas, /if \(!event\) return;\s*setView\(/, "only a person's pan / zoom changes the view state");
});

test("CP1: a card of a locked group drags the whole group (old canvas parity)", () => {
  assert.match(canvas, /lockedDragMembers\(/);
  assert.doesNotMatch(canvas, /if \(node\.type !== "frame"\) return;/);
});

test("CP1: the old canvas's aids are back — arrow names, hover neighbours, 100%, resize", () => {
  assert.match(menus, /EDGE_LABEL_PRESETS/);
  assert.match(menus, /list=\{EDGE_LABEL_LIST_ID\}/);
  assert.match(menus, /<datalist id=\{EDGE_LABEL_LIST_ID\}>/);
  assert.match(canvas, /onNodeMouseEnter=/);
  assert.match(canvas, /onNodeMouseLeave=/);
  assert.match(canvas, /hoverFocus\(/);
  assert.match(card, /faded/);
  assert.match(edge, /faded/);
  assert.match(card, /<NodeResizer\b/);
  assert.match(card, /minWidth=\{180\}/);
  assert.match(card, /minHeight=\{90\}/);
  assert.match(card, /onResizeEnd=/);
  assert.match(toolbar, /إعادة التكبير لـ 100٪/);
  assert.match(canvas, /rf\.zoomTo\(1/);
});
