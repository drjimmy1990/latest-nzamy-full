/**
 * Source pins for the case canvas (N3.5 / N3.10). The pure parts have their own
 * tests; these hold the wiring that only shows in the .tsx files.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const here = import.meta.dirname;
const read = (f: string) => readFileSync(join(here, f), "utf8");
const view = read("CaseGraphView.tsx");
const hook = read("_use-case-graph-state.ts");
const extras = read("CaseGraphCardExtras.tsx");
const drawer = read("CaseImportDrawer.tsx");
const css = readFileSync(join(here, "../../../globals.css"), "utf8");

test("a loaded board is normalised and is not an undo step", () => {
  // NOTE-08 C05: the whole board (groups from viewport.groups included) goes
  // through the normaliser, and the reset carries the groups.
  assert.match(view, /const board = normalizeLoadedBoard\(saved\);\s*resetGraph\(board\.nodes, board\.edges, board\.groups\)/);
  assert.doesNotMatch(view, /setNodes\(saved\.nodes/);
  assert.match(hook, /setHistory\(emptyHistory\(\)\)/);
});

test("drags and resizes record one step per gesture, not per pointermove", () => {
  const move = hook.slice(hook.indexOf("const handlePointerMove"), hook.indexOf("const handlePointerUp"));
  assert.doesNotMatch(move, /\bsetNodes\(/, "pointermove uses the raw setter");
  assert.match(hook, /beginGesture\(\);\s*setDraggedNode\(id\)/);
  assert.match(hook, /setResizingNode\(null\);\s*endGesture\(\);/);
});

test("the shortcuts skip fields and use the physical key", () => {
  assert.match(hook, /isEditableTarget\(document\.activeElement/);
  assert.match(hook, /historyShortcut\(e\)/);
});

test("link cards open http(s) only, in a new tab without an opener", () => {
  assert.match(extras, /const safe = safeExternalUrl\(raw\)/);
  assert.match(extras, /href=\{safe\}/);
  assert.match(extras, /rel="noopener noreferrer"/);
  assert.doesNotMatch(extras, /href=\{raw\}|href=\{node\.url\}/);
});

test("urgent cards: a text badge, and the glow stops under reduced motion", () => {
  assert.match(view, /nz-urgent-glow/);
  // Row 53 (file 11): the reference's wording «أولوية قصوى», not «مستعجل».
  assert.match(view, /<Lightning size=\{8\} weight="fill" \/> أولوية قصوى/);
  assert.doesNotMatch(view, /> مستعجل|«مستعجل»|كمستعجل/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.nz-urgent-glow\s*\{\s*animation: none !important;/);
});

test("no percentages and no invented analysis on the canvas", () => {
  for (const [name, src] of [["CaseGraphView", view], ["CaseImportDrawer", drawer], ["CaseGraphCardExtras", extras]] as const) {
    // (the zoom chip «١٠٠٪» is a zoom level, not a score — so the words, not the sign)
    assert.doesNotMatch(src, /نسبة|احتمال|قوة الموقف|فرص النجاح|ميزان القوة/, `${name} shows no score`);
    assert.doesNotMatch(src, /setTimeout\([^)]*(AI|تحليل)/, `${name} fakes no AI delay`);
  }
});

test("the import drawer is only on the lawyer and firm case files", () => {
  assert.match(view, /const canImport = enableCaseImport && !!caseId;/);
  const lawyer = readFileSync(join(here, "../../lawyer/cases/[id]/page.tsx"), "utf8");
  const firm = readFileSync(join(here, "../../firm/cases/[id]/LegalCanvas.tsx"), "utf8");
  // ENH-15: both case files mount the shared shell, which turns the import on.
  const shell = readFileSync(join(here, "../../../../components/dashboard/caseMap/CaseMap.tsx"), "utf8");
  assert.match(lawyer, /<CaseMap caseId=\{id\} /);
  assert.match(firm, /<CaseMap caseId=\{caseId\} /);
  assert.match(shell, /<StrategicMapCanvas [^>]*boardId=\{board\} isDark=\{isDark\} enableCaseImport \/>/);
  const business = readFileSync(join(here, "../cases/[id]/page.tsx"), "utf8");
  assert.doesNotMatch(business, /enableCaseImport/);
});

test("l24 (owner ١٦): until the saved map is read it is covered; a failed read is said in words and read again in place", () => {
  // negative control (noted): take `loadTry` out of the read effect's deps → red
  // (the retry button would bump a counter nothing listens to).
  assert.match(view, /const \[loadTry, setLoadTry\] = useState\(0\);/);
  assert.match(view, /getCaseGraph\(caseId, boardRef\.current\)[\s\S]*?\}, \[caseId, loadTry\]\);/);
  assert.match(view, /\{caseId && loadState !== "ready" && \(\s*<div/);
  assert.match(view, /onClick=\{\(\) => setLoadTry\(\(n\) => n \+ 1\)\}/);
  assert.match(view, /تعذّرت قراءة خريطة القضية المحفوظة/);
  // «لوحة فارغة» only after a successful read (or with no case to read)
  assert.match(view, /\{isBoardEmpty && \(!caseId \|\| loadState === "ready"\) && \(/);
});

test("one live board per case page: full screen never mounts a second board", () => {
  const lawyer = readFileSync(join(here, "../../lawyer/cases/[id]/page.tsx"), "utf8");
  // ENH-15: the map tab is ONE CaseMap; full screen is a class on the same
  // element there, and it chooses one of the two views (l24, owner ١٦).
  assert.equal((lawyer.match(/<CaseMap /g) ?? []).length, 1);
  assert.doesNotMatch(lawyer, /graphFullscreen/);
  const shell = readFileSync(join(here, "../../../../components/dashboard/caseMap/CaseMap.tsx"), "utf8");
  assert.match(shell, /\{mode === "quick" \? \(\s*<CaseFreeBoard caseId=\{caseId\} isDark=\{isDark\} \/>\s*\) : \(\s*<StrategicMapCanvas key=\{`\$\{board \?\? "main"\}:\$\{rev\}`\}/);
  assert.equal((shell.match(/<StrategicMapCanvas /g) ?? []).length, 1);
});

test("an unconfirmed change is sent on unmount, and a read waits for it", () => {
  // CODE-F24: the controller's dispose() sends what is unconfirmed — in the
  // debounce or failed and waiting to retry (caseGraphAutosave.test.ts).
  assert.match(view, /void ctl\.dispose\(\);/);
  assert.match(view, /autosave\.current\?\.change\(\{ nodes, edges, viewport: groups\.length > 0 \? \{ pan, scale, groups \} : \{ pan, scale \} \}\)/);
  assert.match(view, /\[caseId, loadState, nodes, edges, pan, scale, groups\]/, "a group change is a change");
  assert.doesNotMatch(view, /pendingSave/, "the pre-ack clear is gone");
  const svc = readFileSync(join(here, "../../../../lib/services/caseGraphService.ts"), "utf8");
  const get = svc.slice(svc.indexOf("export async function getCaseGraph"), svc.indexOf("type GraphBody"));
  assert.match(get, /const pending = inflight\.get\(key\);\s*if \(pending\) await pending/);
});

test("CODE-F24: versioned saves, conflict choices, page-close guard, draft offered not applied", () => {
  const svc = readFileSync(join(here, "../../../../lib/services/caseGraphService.ts"), "utf8");
  assert.match(svc, /versions\.set\(key, data \? data\.updatedAt : null\)/);
  assert.match(svc, /baseUpdatedAt: base/);
  assert.match(svc, /if \(isDemoMode\)/);
  assert.doesNotMatch(svc, /new Date\([^)]/, "the version string is never re-parsed");
  assert.match(view, /حمّل النسخة المحفوظة/);
  assert.match(view, /احتفظ بنسختي/);
  assert.match(view, /addEventListener\("beforeunload"/);
  assert.match(view, /addEventListener\("pagehide"/);
  assert.match(view, /else setOfferedDraft\(d\)/);
  const route = readFileSync(join(here, "../../../api/v1/lawyer/case-graph/[caseId]/route.ts"), "utf8");
  const put = route.slice(route.indexOf("export async function PUT"));
  assert.match(put, /\.eq\("updated_at", baseUpdatedAt\)/);
  assert.match(put, /insertError\.code === "23505"\) return conflict\(\)/);
  assert.match(put, /status: 409/);
  const update = put.slice(put.indexOf(".update("), put.indexOf(".eq(\"case_request_id\""));
  assert.doesNotMatch(update, /owner_user_id|firm_id/, "an update never reassigns the owner");
});

test("NOTE-08 C03–C10: the canvas wiring that only shows in the .tsx files", () => {
  // C03: the drop menu links from the card the arrow came from, at the zoom-corrected point.
  assert.doesNotMatch(view, /lastFrom|nodes\[nodes\.length - 1\]/);
  assert.match(view, /from: edgeDropMenu\.fromId/);
  assert.match(hook, /fromId: drawingEdgeFrom/);
  assert.equal((hook.match(/screenToCanvas\(e\.clientX, e\.clientY/g) ?? []).length, 4, "drawing start, drawing move, drop, right-click");
  assert.doesNotMatch(hook, /e\.clientX - rect\.left - pan\.x/);
  // C04: the right-click card goes where the click was on the canvas.
  assert.match(view, /pos: cardPosCenteredAt\(\{ x: contextMenu\.canvasX, y: contextMenu\.canvasY \}\)/);
  assert.doesNotMatch(view, /contextMenu\.x - pan\.x/);
  // C05: groups reset with the board.
  assert.match(hook, /setGroupsRaw\(nextGroups\);/);
  // C06/C08: arrows, labels and the drawing line use the real rectangles.
  assert.match(view, /curvePath\(edgeCurve\(boxOf\(fromNode\), boxOf\(toNode\)\)\)/);
  assert.match(view, /curveMidpoint\(edgeCurve\(boxOf\(fromNode\), boxOf\(toNode\)\)\)/);
  assert.match(view, /color: edge\.color \|\| cnf\.color/);
  assert.match(view, /ref=\{measureNode\}\s*data-node-id=\{node\.id\}/);
  assert.doesNotMatch(view, /createCurve|createTempCurve|\+ 200\) \/ 2/);
  // C07: no clamp — the card is drawn where its arrows think it is.
  assert.doesNotMatch(view, /Math\.max\(0, node\.pos/);
  assert.match(view, /left: node\.pos\.x,\s*top: node\.pos\.y,/);
  // C09: letters by e.code, the whole selection on the clipboard.
  assert.doesNotMatch(hook, /e\.key === "[cvg]"/);
  assert.match(hook, /const action = boardShortcut\(e\)/);
  assert.match(hook, /copySelection\(board\.nodes, board\.edges, selectedNodeIds\)/);
  // C10: one delete path; menus and the details panel follow the live board.
  assert.equal((view.match(/deleteNodes\(\[/g) ?? []).length, 2, "bin button + «حذف العقدة»");
  assert.match(hook, /deleteNodes\(selectedNodeIds\)/);
  assert.doesNotMatch(view, /setNodes\(prev => prev\.filter/, "no delete path bypasses deleteNodes");
  assert.match(hook, /const selectedNodeDetail = detailId \? nodes\.find/);
  assert.match(hook, /edgeMenu: liveEdgeMenu/);
  assert.match(hook, /if \(drawingEdgeFrom\) e\.stopPropagation\(\);/);
  assert.match(view, /onPointerLeave=\{handlePointerLeave\}/);
});
