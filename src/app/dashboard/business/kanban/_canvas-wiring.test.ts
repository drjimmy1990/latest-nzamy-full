/**
 * Source pins for the case canvas (N3.5 / N3.10). The pure parts have their own
 * tests; these hold the wiring that only shows in the .tsx files.
 *
 * l27 (owner 6 Dec 2026, section ٦): the old hand-drawn canvas (CaseGraphView
 * + _use-case-graph-state + CaseGraphOverlays) is deleted; every case file —
 * lawyer, firm and company — mounts «خريطة القضية» (CaseMap). The rows below
 * are pinned on the files that carry them now. Rows that only described the
 * old canvas's own pointer / gesture code (one undo step per drag, drop-menu
 * links, zoom-corrected right-click, rectangle-based arrows, no clamp, one
 * delete path) left with it: the new map's equivalents are pinned by
 * src/components/dashboard/caseMap/strategicMap.wiring.test.ts,
 * caseMapDoc.test.ts, caseMapKeys.test.ts and useCaseMapPersistence.test.ts.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const here = import.meta.dirname;
const read = (f: string) => readFileSync(join(here, f), "utf8").replace(/\r\n/g, "\n");
const map = (f: string) => read(`../../../../components/dashboard/caseMap/${f}`);
const extras = read("CaseGraphCardExtras.tsx");
const drawer = read("CaseImportDrawer.tsx");
const canvas = map("StrategicMapCanvas.tsx");
const toolbar = map("StrategicMapToolbar.tsx");
const card = map("CaseMapCard.tsx");
const shell = map("CaseMap.tsx");
const hook = map("useCaseMapPersistence.ts");
const css = read("../../../globals.css");

test("the old canvas is gone", () => {
  for (const f of ["CaseGraphView.tsx", "_use-case-graph-state.ts", "CaseGraphOverlays.tsx"]) {
    assert.equal(existsSync(join(here, f)), false, f);
  }
});

test("a loaded board is normalised and is not an undo step", () => {
  assert.match(hook, /const board = normalizeLoadedBoard\(saved\);/);
  assert.match(hook, /onLoadedRef\.current\(board, viewOf\(saved\?\.viewport\), false\)/);
  // a read (recorded = false) is a "load", which starts a fresh history
  assert.match(canvas, /dispatch\(recorded \? \{ type: "replace", doc: loaded \} : \{ type: "load", doc: loaded \}\)/);
  assert.match(map("caseMapDoc.ts"), /case "load":\s*return initialCaseMapState\(action\.doc\);/);
});

test("link cards open http(s) only, in a new tab without an opener", () => {
  assert.match(extras, /const safe = safeExternalUrl\(raw\)/);
  assert.match(extras, /href=\{safe\}/);
  assert.match(extras, /rel="noopener noreferrer"/);
  assert.doesNotMatch(extras, /href=\{raw\}|href=\{node\.url\}/);
});

test("urgent cards: a text badge, and the glow stops under reduced motion", () => {
  assert.match(card, /nz-urgent-glow/);
  // Row 53 (file 11): the reference's wording «أولوية قصوى», not «مستعجل».
  assert.match(card, /<Lightning size=\{8\} weight="fill" \/> أولوية قصوى/);
  assert.doesNotMatch(card, /> مستعجل|«مستعجل»|كمستعجل/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.nz-urgent-glow\s*\{\s*animation: none !important;/);
});

test("no percentages and no invented analysis on the canvas", () => {
  for (const [name, src] of [
    ["StrategicMapCanvas", canvas], ["StrategicMapToolbar", toolbar], ["CaseMapCard", card],
    ["CaseImportDrawer", drawer], ["CaseGraphCardExtras", extras],
  ] as const) {
    // (the zoom chip «١٠٠٪» is a zoom level, not a score — so the words, not the sign)
    assert.doesNotMatch(src, /نسبة|احتمال|قوة الموقف|فرص النجاح|ميزان القوة/, `${name} shows no score`);
    assert.doesNotMatch(src, /setTimeout\([^)]*(AI|تحليل)/, `${name} fakes no AI delay`);
  }
});

test("the import drawer is only on the lawyer and firm case files", () => {
  assert.match(canvas, /const canImport = enableCaseImport && !!caseId;/);
  const lawyer = read("../../lawyer/cases/[id]/page.tsx");
  const firm = read("../../firm/cases/[id]/LegalCanvas.tsx");
  // ENH-15: both case files mount the shared shell in its default (office) mode, which turns the import on.
  assert.match(lawyer, /<CaseMap caseId=\{id\} /);
  assert.match(firm, /<CaseMap caseId=\{caseId\} /);
  assert.doesNotMatch(lawyer + firm, /audience=/);
  assert.match(shell, /<StrategicMapCanvas [^>]*boardId=\{board\} isDark=\{isDark\} enableCaseImport=\{office\} \/>/);
  // l27: the company case file mounts the same shell in company mode — no import.
  const business = read("../cases/[id]/page.tsx");
  assert.match(business, /audience="company"/);
  assert.doesNotMatch(business, /enableCaseImport/);
});

test("l24 (owner ١٦): until the saved map is read it is covered; a failed read is said in words and read again in place", () => {
  assert.match(hook, /const \[loadTry, setLoadTry\] = useState\(0\);/);
  assert.match(hook, /getCaseGraph\(caseId, boardRef\.current\)[\s\S]*?\}, \[caseId, loadTry\]\);/);
  assert.match(hook, /retryLoad: \(\) => setLoadTry\(\(n\) => n \+ 1\)/);
  assert.match(canvas, /تعذّرت قراءة خريطة القضية المحفوظة/);
  assert.match(canvas, /جارٍ تحميل خريطة القضية المحفوظة/);
});

test("one live board per case page: full screen never mounts a second board", () => {
  const lawyer = read("../../lawyer/cases/[id]/page.tsx");
  // ENH-15: the map tab is ONE CaseMap; full screen is a class on the same
  // element there, and it chooses one of the two views (l24, owner ١٦).
  assert.equal((lawyer.match(/<CaseMap /g) ?? []).length, 1);
  assert.doesNotMatch(lawyer, /graphFullscreen/);
  const business = read("../cases/[id]/page.tsx");
  assert.equal((business.match(/<CaseMap\b/g) ?? []).length, 1);
  assert.match(shell, /\{mode === "quick" \? \(\s*<CaseFreeBoard caseId=\{caseId\} isDark=\{isDark\} \/>\s*\) : \(\s*<StrategicMapCanvas key=\{`\$\{board \?\? "main"\}:\$\{rev\}`\}/);
  assert.equal((shell.match(/<StrategicMapCanvas /g) ?? []).length, 1);
});

test("an unconfirmed change is sent on unmount, and a read waits for it", () => {
  // CODE-F24: the controller's dispose() sends what is unconfirmed — in the
  // debounce or failed and waiting to retry (caseGraphAutosave.test.ts).
  assert.match(hook, /void ctl\.dispose\(\);/);
  assert.doesNotMatch(hook, /pendingSave/, "the pre-ack clear is gone");
  const svc = read("../../../../lib/services/caseGraphService.ts");
  const get = svc.slice(svc.indexOf("export async function getCaseGraph"), svc.indexOf("type GraphBody"));
  assert.match(get, /const pending = inflight\.get\(key\);\s*if \(pending\) await pending/);
});

test("CODE-F24: versioned saves, conflict choices, page-close guard, draft offered not applied", () => {
  const svc = read("../../../../lib/services/caseGraphService.ts");
  assert.match(svc, /versions\.set\(key, data \? data\.updatedAt : null\)/);
  assert.match(svc, /baseUpdatedAt: base/);
  assert.match(svc, /if \(isDemoMode\)/);
  assert.doesNotMatch(svc, /new Date\([^)]/, "the version string is never re-parsed");
  assert.match(canvas, /حمّل النسخة المحفوظة/);
  assert.match(canvas, /احتفظ بنسختي/);
  assert.match(hook, /addEventListener\("beforeunload"/);
  assert.match(hook, /addEventListener\("pagehide"/);
  assert.match(hook, /else setOfferedDraft\(d\)/);
  const route = read("../../../api/v1/lawyer/case-graph/[caseId]/route.ts");
  const put = route.slice(route.indexOf("export async function PUT"));
  assert.match(put, /\.eq\("updated_at", baseUpdatedAt\)/);
  assert.match(put, /insertError\.code === "23505"\) return conflict\(\)/);
  assert.match(put, /status: 409/);
  const update = put.slice(put.indexOf(".update("), put.indexOf(".eq(\"case_request_id\""));
  assert.doesNotMatch(update, /owner_user_id|firm_id/, "an update never reassigns the owner");
});
