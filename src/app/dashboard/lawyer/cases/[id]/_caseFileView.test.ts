import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  tabFromParam, nextTabIndex, currentStageOf, nextUpcomingHearing, createLatestWins,
  caseUrlState, caseUrlQuery, CASE_TAB_ALIASES, CASE_MAP_TAB,
} from "./_caseFileView.ts";
import { caseMapModeFromParam, CASE_MAP_MODES } from "../../../../../components/dashboard/caseBoard/caseMapMode.ts";

// ── LIVE-F10 / UX11 ──
test("?tab= is validated against the known ids", () => {
  const ids = ["overview", "hearings", "notes"];
  assert.equal(tabFromParam("hearings", ids), "hearings");
  assert.equal(tabFromParam("nope", ids), "overview");
  assert.equal(tabFromParam(null, ids), "overview");
});

// ── Owner ١٦ (batch l24): «لوحة» is a view of «خريطة القضية» ──
const LIVE_IDS = ["overview", "timeline", "tasks", "hearings", "stages", "deadlines", "documents", "team", "graph", "notes"];

test("?tab=graph opened straight from a link: the map tab, strategic view, from the URL alone", () => {
  assert.deepEqual(caseUrlState("graph", null, LIVE_IDS), { tab: "graph", map: "strategic", legacy: false });
  assert.deepEqual(caseUrlState("graph", "quick", LIVE_IDS), { tab: "graph", map: "quick", legacy: false });
  assert.deepEqual(caseUrlState("graph", "QUICK", LIVE_IDS), { tab: "graph", map: "strategic", legacy: false }, "only the exact value");
});

test("old ?tab=board links land on the quick view of the map, marked for a rewrite — never the overview", () => {
  // negative control (noted): delete the `board` row of CASE_TAB_ALIASES → this test goes red
  // (board is no longer a tab id, so tabFromParam would fall back to «overview»).
  assert.deepEqual(caseUrlState("board", null, LIVE_IDS), { tab: "graph", map: "quick", legacy: true });
  assert.deepEqual(caseUrlState("board", "anything", LIVE_IDS), { tab: "graph", map: "quick", legacy: true });
  assert.equal(CASE_TAB_ALIASES.board.tab, CASE_MAP_TAB);
});

test("aliases never shadow a real tab, and Object keys are not aliases", () => {
  assert.deepEqual(caseUrlState("notes", "quick", LIVE_IDS), { tab: "notes", map: "strategic", legacy: false }, "map is ignored off the map tab");
  assert.deepEqual(caseUrlState("toString", null, LIVE_IDS), { tab: "overview", map: "strategic", legacy: false });
  assert.deepEqual(caseUrlState("constructor", null, LIVE_IDS), { tab: "overview", map: "strategic", legacy: false });
  assert.deepEqual(caseUrlState(null, "quick", LIVE_IDS), { tab: "overview", map: "strategic", legacy: false });
  // an alias whose target is not a tab of this page is not followed
  assert.deepEqual(caseUrlState("board", null, ["overview", "notes"]), { tab: "overview", map: "strategic", legacy: false });
});

test("the query: other params kept, overview drops tab, map only for the quick view of the map", () => {
  assert.equal(caseUrlQuery("tab=board&x=1", "graph", "quick"), "tab=graph&x=1&map=quick");
  assert.equal(caseUrlQuery("tab=graph&map=quick&x=1", "graph", "strategic"), "tab=graph&x=1");
  assert.equal(caseUrlQuery("tab=graph&map=quick", "notes", "quick"), "tab=notes", "leaving the map drops map");
  assert.equal(caseUrlQuery("tab=notes&map=quick", "overview", "strategic"), "");
  assert.equal(caseUrlQuery("", "hearings", "strategic"), "tab=hearings");
  // round trip: what the query says is what the page reads back, and it is not legacy
  const qs = new URLSearchParams(caseUrlQuery("tab=board", "graph", "quick"));
  assert.deepEqual(caseUrlState(qs.get("tab"), qs.get("map"), LIVE_IDS), { tab: "graph", map: "quick", legacy: false });
});

test("the two views carry the owner's words", () => {
  assert.deepEqual(CASE_MAP_MODES.map((m) => m.label), ["خريطة استراتيجية", "لوحة سريعة"]);
  assert.equal(caseMapModeFromParam("quick"), "quick");
  assert.equal(caseMapModeFromParam(undefined), "strategic");
});

test("tab keys: RTL arrows are mirrored, Home/End jump, both ends wrap", () => {
  assert.equal(nextTabIndex("ArrowLeft", 0, 5), 1, "RTL: left is next");
  assert.equal(nextTabIndex("ArrowRight", 0, 5), 4, "RTL: right is previous, wrapping");
  assert.equal(nextTabIndex("ArrowLeft", 4, 5), 0);
  assert.equal(nextTabIndex("ArrowRight", 2, 5, "ltr"), 3);
  assert.equal(nextTabIndex("Home", 3, 5), 0);
  assert.equal(nextTabIndex("End", 0, 5), 4);
  assert.equal(nextTabIndex("Enter", 0, 5), null);
});

// ── UX11 pinned summary ──
test("current stage = the open degree with the highest position; all closed → the last, marked closed", () => {
  const s = (degree: string, position: number, closedOn: string | null) => ({ degree, position, closedOn });
  assert.equal(currentStageOf([]), null);
  assert.deepEqual(currentStageOf([s("ابتدائي", 0, "2026-01-01"), s("استئناف", 1, null)]), { stage: s("استئناف", 1, null), open: true });
  assert.deepEqual(currentStageOf([s("استئناف", 1, "2026-05-01"), s("ابتدائي", 0, "2026-01-01")]), { stage: s("استئناف", 1, "2026-05-01"), open: false });
});

test("next hearing: soonest scheduled row on or after today; cancelled / held / past never; no today → none", () => {
  const h = (status: string, date: string, time?: string) => ({ status, date, time });
  const rows = [h("cancelled", "2026-11-01"), h("held", "2026-11-02"), h("scheduled", "2026-10-29"), h("scheduled", "2026-11-05", "10:00"), h("scheduled", "2026-11-05", "09:00"), h("adjourned", "2026-11-03")];
  assert.deepEqual(nextUpcomingHearing(rows, "2026-10-30"), h("scheduled", "2026-11-05", "09:00"));
  assert.equal(nextUpcomingHearing(rows, ""), null);
  assert.equal(nextUpcomingHearing([h("cancelled", "2026-12-01")], "2026-10-30"), null);
});

// ── CODE-F11 ──
test("latest-wins: an older failure never reverts over a newer click", () => {
  const lw = createLatestWins<string>();
  const t1 = lw.begin("task-1", "todo");        // todo → inprogress
  const t2 = lw.begin("task-1", "inprogress");  // inprogress → done
  assert.deepEqual(lw.settle("task-1", t2, true, "done"), { revert: false });
  assert.deepEqual(lw.settle("task-1", t1, false, "inprogress"), { revert: false }, "stale failure ignored");
});

test("latest-wins: the latest failure reverts to the newest CONFIRMED value, not the click's closure", () => {
  const lw = createLatestWins<string>();
  const t1 = lw.begin("task-1", "todo");
  const t2 = lw.begin("task-1", "inprogress");
  assert.deepEqual(lw.settle("task-1", t1, true, "inprogress"), { revert: false });
  assert.deepEqual(lw.settle("task-1", t2, false, "done"), { revert: true, to: "inprogress" });
  // rows are independent
  const t3 = lw.begin("task-2", "done");
  assert.deepEqual(lw.settle("task-2", t3, false, "todo"), { revert: true, to: "done" });
});

test("latest-wins: a settled row starts from the fresh value on its next click", () => {
  const lw = createLatestWins<string>();
  const t1 = lw.begin("r", "todo");
  lw.settle("r", t1, true, "inprogress");
  const t2 = lw.begin("r", "inprogress");
  assert.deepEqual(lw.settle("r", t2, false, "done"), { revert: true, to: "inprogress" });
});

// ── wiring (source shape) ──
const page = readFileSync(join(import.meta.dirname, "page.tsx"), "utf8");

test("case file tabs are an ARIA tablist kept in the URL", () => {
  assert.match(page, /role="tablist"/);
  assert.match(page, /role="tab"/);
  assert.match(page, /aria-selected=\{/);
  assert.match(page, /role="tabpanel"/);
  assert.match(page, /nextTabIndex\(/);
  assert.match(page, /caseUrlState\(searchParams\.get\("tab"\), searchParams\.get\(CASE_MAP_MODE_PARAM\), TAB_IDS\)/);
  assert.match(page, /caseUrlQuery\(searchParams\.toString\(\)/);
  assert.match(page, /router\.replace\(/);
});

// ── Owner ١٦ (batch l24): wiring that only shows in source ──
const src = page.replace(/\r\n/g, "\n");
const tablistTag = src.slice(src.indexOf('role="tablist"'), src.indexOf("{CASE_TAB_GROUPS.map"));

test("the tab strip wraps — no sideways scrolling that hides tabs", () => {
  // negative control (noted): put `overflow-x-auto` back on the tablist → red.
  assert.ok(tablistTag.length > 0, "the tablist is found");
  assert.doesNotMatch(tablistTag, /overflow-x-auto|overflow-x-scroll/);
  assert.match(tablistTag, /flex flex-wrap/);
  const groupDiv = src.slice(src.indexOf("{CASE_TAB_GROUPS.map"), src.indexOf("{TABS.filter("));
  assert.match(groupDiv, /flex flex-wrap/);
  assert.doesNotMatch(groupDiv, /flex-shrink-0/, "a group may wrap inside itself");
});

test("ten tabs, no «لوحة» tab; the map tab mounts ONE of its two views at a time", () => {
  const tabs = src.slice(src.indexOf("const TABS:"), src.indexOf("const TAB_IDS"));
  assert.equal((tabs.match(/\{ id: "/g) ?? []).length, 10);
  assert.doesNotMatch(tabs, /id: "board"/);
  assert.doesNotMatch(src, /activeTab === "board"/);
  // ENH-15: the tab mounts ONE CaseMap, driven by the page's view; the shell
  // chooses by the view and never renders both (full screen is a class).
  assert.equal((src.match(/<CaseMap /g) ?? []).length, 1);
  assert.match(src, /<CaseMap caseId=\{id\} caseTitle=\{caseData\.title\} isDark=\{isDark\} mode=\{mapMode\} onModeChange=\{setMapMode\} \/>/);
  const shell = readFileSync(join(import.meta.dirname, "../../../../../components/dashboard/caseMap/CaseMap.tsx"), "utf8");
  const choices = shell.match(/mode === "quick" \? \(\s*<CaseFreeBoard caseId=\{caseId\} isDark=\{isDark\} \/>\s*\) : \(\s*<StrategicMapCanvas /g) ?? [];
  assert.equal(choices.length, 1);
  assert.equal((shell.match(/<CaseFreeBoard /g) ?? []).length, 1);
  assert.match(shell, /<CaseMapModeSwitch value=\{mode\} onChange=\{onModeChange\}/);
  // l27: and to the office side only (the company case file has none; caseMap.wiring.test.ts)
  assert.match(shell, /mode === "strategic" && office && \(\s*<CaseBoardSwitcher /, "named boards belong to the strategic map");
  assert.match(src, /if \(urlState\.legacy\) writeTabUrl\(urlState\.tab, urlState\.map\)/, "an old ?tab=board address is rewritten");
});

test("case file hearings: a cancelled sitting is never «منتهية»; next appointment from upcoming rows only", () => {
  assert.doesNotMatch(page, /"منتهية"/);
  assert.match(page, /hearingDisplayState\(/);
  assert.match(page, /nextUpcomingHearing\(/);
});

test("task and checklist toggles are latest-wins per row", () => {
  assert.match(page, /createLatestWins/);
  assert.equal((page.match(/\.settle\(/g) ?? []).length >= 2, true);
});

// ── Batch l26: the FIRM case file reads the same address as the lawyer's ──
const firmPage = readFileSync(join(import.meta.dirname, "../../../firm/cases/[id]/page.tsx"), "utf8").replace(/\r\n/g, "\n");
const firmCanvas = readFileSync(join(import.meta.dirname, "../../../firm/cases/[id]/LegalCanvas.tsx"), "utf8").replace(/\r\n/g, "\n");
const firmTabsBlock = firmPage.slice(firmPage.indexOf("const TABS:"), firmPage.indexOf("];", firmPage.indexOf("const TABS:")));
const FIRM_TAB_IDS = [...firmTabsBlock.matchAll(/\{ id: "([a-z]+)"/g)].map((m) => m[1]);

test("firm case file: the map tab's key is «graph», the lawyer page's key", () => {
  // negative control (noted): put `id: "canvas"` back in the firm TABS → red.
  assert.ok(FIRM_TAB_IDS.length >= 8, "the firm TABS block is found");
  assert.ok(FIRM_TAB_IDS.includes(CASE_MAP_TAB));
  assert.ok(!FIRM_TAB_IDS.includes("canvas"));
});

test("firm case file: ?tab=graph&map=quick opens the map in its quick view, from the URL alone", () => {
  const qs = new URLSearchParams("?tab=graph&map=quick");
  assert.deepEqual(caseUrlState(qs.get("tab"), qs.get("map"), FIRM_TAB_IDS), { tab: "graph", map: "quick", legacy: false });
  assert.deepEqual(caseUrlState("graph", null, FIRM_TAB_IDS), { tab: "graph", map: "strategic", legacy: false });
  // the old «لوحة» address lands on the same view here too
  assert.deepEqual(caseUrlState("board", null, FIRM_TAB_IDS), { tab: "graph", map: "quick", legacy: true });
});

test("firm case file: the tab and the map view are read from and written to the URL", () => {
  assert.match(firmPage, /caseUrlState\(searchParams\.get\("tab"\), searchParams\.get\(CASE_MAP_MODE_PARAM\), TAB_IDS\)/);
  assert.match(firmPage, /caseUrlQuery\(searchParams\.toString\(\)/);
  assert.match(firmPage, /router\.replace\(/);
  assert.match(firmPage, /if \(urlState\.legacy\) writeTabUrl\(urlState\.tab, urlState\.map\)/);
  assert.match(firmPage, /activeTab === "graph" && \(\s*<LegalCanvas caseId=\{id\} mode=\{mapMode\} onModeChange=\{setMapMode\} \/>/);
  assert.doesNotMatch(firmPage, /activeTab === "canvas"/);
  assert.doesNotMatch(firmPage, /useState<CaseTab>\("overview"\)/, "the tab no longer starts blind to the URL");
});

test("firm LegalCanvas: the view is a prop the page drives (mode / onModeChange)", () => {
  assert.match(firmCanvas, /mode\?: CaseMapMode/);
  assert.match(firmCanvas, /onModeChange\?: \(mode: CaseMapMode\) => void/);
  assert.match(firmCanvas, /const mode = modeProp \?\? ownMode;/);
});

test("firm case file: the tab strip wraps and every label shows on a phone", () => {
  // negative control (noted): put `overflow-x-auto` back on the strip → red.
  const start = firmPage.indexOf("{/* Tabs */}");
  const strip = firmPage.slice(start, firmPage.indexOf("{/* Content */}", start));
  assert.ok(start >= 0 && strip.length > 0, "the tab strip is found");
  assert.match(strip, /flex flex-wrap/);
  assert.doesNotMatch(strip, /overflow-x-auto|overflow-x-scroll/);
  assert.doesNotMatch(strip, /flex-shrink-0/, "a tab may wrap to the next row");
  assert.doesNotMatch(strip, /hidden sm:inline/, "the label is not hidden under sm");
});
