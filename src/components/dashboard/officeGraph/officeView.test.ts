/**
 * officeView.test.ts — ENH-15: the office map page has two views, «خريطة المكتب»
 * and «مساحة التفكير الحر» (?view=space), and double-clicking a case on the
 * office map opens that case's map (?tab=graph).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/dashboard/officeGraph/officeView.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { OFFICE_VIEW_PARAM, caseMapHref, officeViewFromParam, officeViewQuery } from "./officeView.ts";

const src = (f: string) => {
  const p = join(import.meta.dirname, f);
  return existsSync(p) ? readFileSync(p, "utf8").replace(/\r\n/g, "\n") : "";
};

test("?view=space opens the thinking space; anything else is the office map", () => {
  assert.equal(OFFICE_VIEW_PARAM, "view");
  assert.equal(officeViewFromParam(null), "map");
  assert.equal(officeViewFromParam("space"), "space");
  assert.equal(officeViewFromParam("x"), "map");
  assert.equal(officeViewFromParam(""), "map");
});

test("the map is the bare URL; the space is ?view=space", () => {
  assert.equal(officeViewQuery("map"), "");
  assert.equal(officeViewQuery("space"), "?view=space");
});

test("a case node opens its case file on the map tab, its id encoded", () => {
  assert.equal(caseMapHref("firm", { kind: "case", id: "REQ-1/2" }), "/dashboard/firm/cases/REQ-1%2F2?tab=graph");
  assert.equal(caseMapHref("lawyer", { kind: "case", id: "c1" }), "/dashboard/lawyer/cases/c1?tab=graph");
});

test("anything but a case with an id opens nothing", () => {
  assert.equal(caseMapHref("lawyer", { kind: "client", id: "c1" }), null);
  assert.equal(caseMapHref("lawyer", { kind: "hearings" }), null);
  assert.equal(caseMapHref("lawyer", { kind: "case" }), null);
  assert.equal(caseMapHref("lawyer", { kind: "case", id: "" }), null);
  assert.equal(caseMapHref("lawyer", null), null);
  assert.equal(caseMapHref("lawyer", undefined), null);
});

test("the office map: a double-click opens the case map; a single click still opens the side panel", () => {
  const view = src("OfficeGraphView.tsx");
  assert.match(view, /onNodeDoubleClick=\{/);
  assert.match(view, /caseMapHref\(base, /);
  assert.match(view, /router\.push\(/);
  assert.match(view, /zoomOnDoubleClick=\{false\}/, "a double-click never zooms instead");
});

test("the page: one switch, the view in the URL without a history entry, one view at a time", () => {
  const page = src("OfficeGraphPage.tsx");
  const sw = src("OfficeViewSwitch.tsx");
  assert.match(sw, /خريطة المكتب/);
  assert.match(sw, /مساحة التفكير الحر/);
  assert.match(sw, /aria-pressed=\{/);
  assert.match(page, /useSearchParams\(\)/);
  assert.match(page, /<Suspense\b/, "useSearchParams needs a Suspense boundary on a static route");
  assert.match(page, /router\.replace\(/);
  assert.doesNotMatch(page, /router\.push\(/);
  assert.match(page, /<OfficeViewSwitch value=\{view\}/);
  assert.match(page, /view === "map" \? \(?\s*<OfficeGraphView /, "the office map unmounts while the space is open");
});
