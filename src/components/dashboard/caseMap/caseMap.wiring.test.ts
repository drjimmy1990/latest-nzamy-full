/**
 * caseMap.wiring.test.ts — ENH-15: the shared «خريطة القضية» shell (one bar,
 * two views, full screen) and where it is mounted. Pinned by reading source.
 *
 * Control (noted): put a second `<StrategicMapCanvas` under a `full &&` branch
 * in CaseMap.tsx → "full screen never remounts" goes red.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/dashboard/caseMap/caseMap.wiring.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const src = (rel: string) => {
  const p = join(here, rel);
  return existsSync(p) ? readFileSync(p, "utf8").replace(/\r\n/g, "\n") : "";
};
const shell = src("CaseMap.tsx");
const slot = src("CaseMapToolbarSlot.tsx");
const canvas = src("StrategicMapCanvas.tsx");
const quick = src("../caseBoard/CaseFreeBoard.tsx");
const lawyer = src("../../../app/dashboard/lawyer/cases/[id]/page.tsx");
const legal = src("../../../app/dashboard/firm/cases/[id]/LegalCanvas.tsx");
const business = src("../../../app/dashboard/business/cases/[id]/page.tsx");

const importsOrMounts = (s: string, name: string) =>
  new RegExp(`from ["'][^"']*${name}["']|import\\(["'][^"']*${name}["']\\)|<${name}\\b`).test(s);

test("the shell and its toolbar slot exist", () => {
  assert.ok(shell.length > 0, "CaseMap.tsx");
  assert.ok(slot.length > 0, "CaseMapToolbarSlot.tsx");
  assert.match(slot, /export function CaseMapToolbarProvider/);
  assert.match(slot, /export function CaseMapToolbarPortal/);
  assert.match(slot, /createPortal\(/);
});

test("the shell never mounts the old hand-drawn canvas", () => {
  assert.equal(importsOrMounts(shell, "CaseGraphView"), false);
});

test("ONE view at a time, chosen by the mode, under one conditional", () => {
  assert.equal((shell.match(/<StrategicMapCanvas\b/g) ?? []).length, 1);
  assert.equal((shell.match(/<CaseFreeBoard\b/g) ?? []).length, 1);
  assert.match(shell, /mode === "quick"\s*\?\s*\(?\s*<CaseFreeBoard [^>]*\/>\s*\)?\s*:\s*\(?\s*<StrategicMapCanvas\s/);
  assert.match(shell, /key=\{`\$\{board \?\? "main"\}:\$\{rev\}`\}/, "a board change or rename reloads the map");
});

test("full screen only toggles a class on the same element: the views never remount", () => {
  assert.match(shell, /fixed inset-0 z-\[200\]/);
  assert.doesNotMatch(shell, /\{full && \(?\s*<(StrategicMapCanvas|CaseFreeBoard)/);
  assert.doesNotMatch(shell, /\{!full && \(?\s*<(StrategicMapCanvas|CaseFreeBoard)/);
  assert.match(shell, /isEditableTarget\(/, "Escape leaves full screen unless a text field is focused");
});

test("one bar: mode switch, the named boards (strategic only), the slot, full screen", () => {
  assert.match(shell, /<CaseMapModeSwitch value=\{mode\} onChange=\{onModeChange\}/);
  assert.match(shell, /mode === "strategic" && \(?\s*<CaseBoardSwitcher /);
  assert.match(shell, /<CaseMapToolbarProvider target=\{slot\}>/);
  assert.match(shell, /ملء الشاشة/);
  assert.match(shell, /خروج/);
});

test("both views put their buttons in the shared bar", () => {
  assert.match(canvas, /<CaseMapToolbarPortal/);
  assert.match(quick, /<CaseMapToolbarPortal/);
});

test("the lawyer and firm case files mount the shell, not the old canvas", () => {
  assert.match(lawyer, /<CaseMap caseId=\{id\} caseTitle=\{caseData\.title\} isDark=\{isDark\} mode=\{mapMode\} onModeChange=\{setMapMode\} \/>/);
  assert.match(lawyer, /dynamic\(\(\) => import\("@\/components\/dashboard\/caseMap\/CaseMap"\), \{\s*ssr: false/);
  assert.equal(importsOrMounts(lawyer, "CaseGraphView"), false);
  assert.doesNotMatch(lawyer, /graphFullscreen/);
  assert.match(legal, /<CaseMap /);
  assert.equal(importsOrMounts(legal, "CaseGraphView"), false);
});

test("the business case page keeps the old canvas (out of scope)", () => {
  assert.equal(importsOrMounts(business, "CaseGraphView"), true);
});
