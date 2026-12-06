/**
 * l26 (owner 4 Dec, task 10 part A): the related files of a law move out of
 * the strip under the tabs («تشريعات مرتبطة:», owner 1–2 Dec item ١٠) into a
 * header button «تشريعات مرتبطة (N)» next to the title's actions, which opens
 * a popup. The list is the law API's `relatedLegislation`: the parent_law_id
 * children, then the owner's related / affects / repeals links
 * (src/app/api/library/laws/[slug]/_related-legislation.ts). Pure reading and
 * grouping in _related-laws.ts, then source contracts on the page and the
 * popup (client modules).
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test "src/app/laws/[slug]/related-legislation.test.ts"
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  RELATED_RELATION_ORDER,
  readRelatedLegislation,
  relatedGroupsHeaded,
  relatedLawGroups,
  relatedLawsButtonLabel,
} from "./_related-laws.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const PAGE = read("./page.tsx");
const MODAL = read("./_related-laws-modal.tsx");
const SECTION = read("./_sub-legislation.tsx");
const OPTIONS = read("./_regulation-options.ts");

test("the payload is read as a whitelist: malformed rows and unknown relations dropped, one row per slug", () => {
  const items = readRelatedLegislation([
    { slug: "a", title: "لائحة أ", type: "لائحة", status: "active", relation: "child" },
    { slug: "b", title: "", type: "قرار", status: "repealed", relation: "repeals" },
    { slug: "a", title: "مكرر", type: "", status: "", relation: "related" },
    { slug: "", title: "بلا رابط", relation: "related" },
    { slug: "c", title: "ج", relation: "superseded_by" },
    { slug: "d", title: "د", type: 7, status: "something-else", relation: "affects", extra: "never kept" },
    null,
    "junk",
  ]);
  assert.deepEqual(items, [
    { slug: "a", title: "لائحة أ", type: "لائحة", status: "active", relation: "child" },
    { slug: "b", title: "b", type: "قرار", status: "repealed", relation: "repeals" },
    { slug: "d", title: "د", type: "", status: "status_undeclared", relation: "affects" },
  ]);
  assert.deepEqual(readRelatedLegislation(undefined), []);
  assert.deepEqual(readRelatedLegislation({ slug: "x" }), []);
});

test("the popup groups by relation in a fixed order and names each group by its direction", () => {
  const groups = relatedLawGroups(
    readRelatedLegislation([
      { slug: "r1", title: "ر١", relation: "repeals" },
      { slug: "c1", title: "ف١", relation: "child" },
      { slug: "x1", title: "ص١", relation: "related" },
      { slug: "c2", title: "ف٢", relation: "child" },
    ]),
  );
  assert.deepEqual(RELATED_RELATION_ORDER, ["child", "related", "affects", "repeals"]);
  assert.deepEqual(groups.map((g) => [g.relation, g.items.map((i) => i.slug)]), [
    ["child", ["c1", "c2"]],
    ["related", ["x1"]],
    ["repeals", ["r1"]],
  ]);
  assert.equal(groups[0].labelAr, "تشريعات فرعية");
  assert.equal(groups[1].labelAr, "تشريعات ذات صلة");
  assert.equal(groups[2].labelAr, "تشريعات ألغاها هذا التشريع", "repeals T: THIS law repealed T");
  assert.equal(relatedLawGroups([]).length, 0);
});

test("the header button reads «تشريعات مرتبطة (N)»", () => {
  assert.equal(relatedLawsButtonLabel(5, true), "تشريعات مرتبطة (5)");
  assert.equal(relatedLawsButtonLabel(1, false), "Related legislation (1)");
});

// l27 (owner 6 Dec §٦.٢, screenshot 06): the button said «تشريعات مرتبطة (9)» and
// the popup «تشريعات فرعية (9)» — one name for one list.
test("l27: the popup is titled exactly as the button; one group gets no second heading", () => {
  const children = readRelatedLegislation([
    { slug: "c1", title: "ف١", relation: "child" },
    { slug: "c2", title: "ف٢", relation: "child" },
  ]);
  assert.equal(relatedGroupsHeaded(relatedLawGroups(children)), false, "only sub-legislation: the title says it all");
  const mixed = readRelatedLegislation([
    { slug: "c1", title: "ف١", relation: "child" },
    { slug: "x1", title: "ص١", relation: "related" },
  ]);
  assert.equal(relatedGroupsHeaded(relatedLawGroups(mixed)), true, "two kinds: each is named under the title");
  assert.equal(relatedGroupsHeaded([]), false);
  // The popup's title is the button's own label, and a group heading only when headed.
  assert.match(MODAL, /const title = relatedLawsButtonLabel\(items\.length, isRTL\);/);
  assert.match(MODAL, /const headed = relatedGroupsHeaded\(groups\);/);
  assert.match(MODAL, /\{headed && \(\s*<h3/);
  assert.doesNotMatch(MODAL, /`تشريعات مرتبطة \(\$\{items\.length\}\)`/, "no second copy of the wording");
});

test("the button sits with the title's actions, before Print, and is hidden when there is none", () => {
  const header = PAGE.slice(PAGE.indexOf("{/* ── Law header ── */}"), PAGE.indexOf("{/* T28-23: a repealed law stays readable"));
  const actions = header.slice(header.indexOf('<div className="flex flex-wrap gap-2 print:hidden">'));
  assert.ok(actions.length > 0, "the actions row");
  const button = actions.indexOf("relatedLawsButtonLabel(relatedLaws.length, isRTL)");
  const print = actions.indexOf("onClick={() => window.print()}");
  assert.ok(button > -1 && print > -1 && button < print, `button ${button} before print ${print}`);
  assert.match(actions, /\{relatedLaws\.length > 0 && \(\s*<button/);
  assert.match(actions, /onClick=\{\(\) => setShowRelatedLaws\(true\)\}/);
  assert.match(actions, /aria-haspopup="dialog"/);
  // The popup itself, fed from the law, closed by its own handler.
  assert.match(PAGE, /import \{ RelatedLawsModal \} from "\.\/_related-laws-modal";/);
  assert.match(PAGE, /<RelatedLawsModal\s+items=\{relatedLaws\}\s+open=\{showRelatedLaws\}\s+onClose=\{closeRelatedLaws\}/);
  assert.match(PAGE, /const relatedLaws = law\?\.relatedLegislation \?\? EMPTY_RELATED_LAWS;/);
  // The mapping is a whitelist: named, or it is lost.
  assert.match(PAGE, /relatedLegislation: readRelatedLegislation\(data\.relatedLegislation\),/);
});

test("no strip under the tabs any more; the old bar and its selector are gone", () => {
  assert.doesNotMatch(PAGE, /RelatedLegislationBar/);
  assert.doesNotMatch(SECTION, /export function RelatedLegislationBar/);
  assert.doesNotMatch(SECTION, /"تشريعات مرتبطة:"/);
  assert.doesNotMatch(OPTIONS, /export function relatedLegislation\b/);
  assert.match(PAGE, /import \{ SubLegislationOptions \} from "\.\/_sub-legislation";/);
  // Under the tabs: the tab's options, then the موجز — nothing between them.
  const start = PAGE.indexOf("{/* CENTER COLUMN: Articles list */}");
  const column = PAGE.slice(start, PAGE.indexOf("<HighlightProvider query=", start));
  const options = column.indexOf("<SubLegislationOptions");
  const summary = column.indexOf("<LawSummaryBox");
  assert.ok(options > -1 && summary > options);
  assert.doesNotMatch(column.slice(options, summary), /data-testid="law-related-legislation"|<nav\b/);
});

test("the popup: a labelled dialog, Esc and the backdrop close it, each file opens its own page, status called out", () => {
  assert.match(MODAL, /^"use client";/);
  assert.match(MODAL, /export function RelatedLawsModal\(/);
  assert.match(MODAL, /role="dialog"/);
  assert.match(MODAL, /aria-modal="true"/);
  assert.match(MODAL, /e\.key === "Escape"/);
  assert.match(MODAL, /if \(!open \|\| items\.length === 0\) return null;/);
  assert.match(MODAL, /href=\{`\/laws\/\$\{encodeURIComponent\(item\.slug\)\}`\}/);
  assert.match(MODAL, /relatedLawGroups\(items\)/);
  assert.match(MODAL, /status && status\.tone !== "effective"/);
  assert.match(MODAL, /z-\[10002\]/);
  // Dark mode: explicit ternaries, never the remapped gray-50/100/200 as text.
  assert.match(MODAL, /isDark \?/);
  assert.doesNotMatch(MODAL, /text-gray-(?:50|100|200)\b|border-gray-(?:50|100|200)\b/);
});
