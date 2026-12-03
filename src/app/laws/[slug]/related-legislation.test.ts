/**
 * Owner package 1–2 Dec, item ١٠: on /laws/[slug] the separate files linked to
 * the law (parent_law_id — not merged into it) show in a short bar
 * «تشريعات مرتبطة:» right above the law's text, first three, then
 * «عرض المزيد (N)». Before, they were reachable only inside the
 * «التشريعات الفرعية» tab. Pure selection in _regulation-options.ts, then
 * source contracts on the page (client modules).
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test "src/app/laws/*\/related-legislation.test.ts"
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { REG_OPTIONS_SHOWN, regulationOptions, relatedLegislation } from "./_regulation-options.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const PAGE = read("./page.tsx");
const SECTION = read("./_sub-legislation.tsx");

const TOURISM = regulationOptions({
  instruments: [{ ref: "R1", label: "اللائحة التنفيذية لنظام السياحة" }],
  index: [{ name: "اللائحة التنفيذية لنظام السياحة", entries: [{ card: [0, 0] }] }],
  children: [
    { slug: "inspection", title: "لائحة التفتيش على الأنشطة السياحية" },
    { slug: "fines", title: "جدول المخالفات والعقوبات", status: "amended" },
    { slug: "licences", title: "لائحة التراخيص السياحية" },
    { slug: "old", title: "لائحة ملغاة", status: "repealed" },
    { slug: "guides", title: "لائحة المرشدين السياحيين" },
  ],
});

test("item ١٠: only the separate (linked) files, never the merged regulations; three, then the rest counted", () => {
  const first = relatedLegislation(TOURISM, false);
  assert.deepEqual(first.shown.map((o) => o.slug), ["inspection", "fines", "licences"]);
  assert.equal(first.shown.length, REG_OPTIONS_SHOWN);
  assert.equal(first.more, 2, "«عرض المزيد (2)»");
  assert.ok(first.shown.every((o) => o.kind === "linked"), "a merged regulation is part of this file: not «مرتبط»");
  const all = relatedLegislation(TOURISM, true);
  assert.deepEqual(all.shown.map((o) => o.slug), ["inspection", "fines", "licences", "old", "guides"]);
  assert.equal(all.more, 0);
  assert.equal(all.shown[3].status, "repealed", "status travels to the chip, which calls it out");
});

test("item ١٠: no linked files → nothing (merged-only, empty, two or fewer → no button)", () => {
  const mergedOnly = regulationOptions({ legacyNames: ["اللائحة التنفيذية", "الضوابط"], children: [] });
  assert.deepEqual(relatedLegislation(mergedOnly, false), { shown: [], more: 0 });
  assert.deepEqual(relatedLegislation([], true), { shown: [], more: 0 });
  const two = regulationOptions({ children: [{ slug: "a", title: "أ" }, { slug: "b", title: "ب" }] });
  assert.deepEqual(relatedLegislation(two, false).more, 0);
});

test("item ١٠: the bar sits under the tabs, right above the law's text, in «عرض الكل» and «النظام فقط»", () => {
  const start = PAGE.indexOf("{/* CENTER COLUMN: Articles list */}");
  const column = PAGE.slice(start, PAGE.indexOf("<HighlightProvider query=", start));
  const options = column.indexOf("<SubLegislationOptions");
  const bar = column.indexOf("<RelatedLegislationBar");
  const summary = column.indexOf("<LawSummaryBox");
  assert.ok(options > -1 && bar > -1 && summary > -1);
  assert.ok(options < bar && bar < summary, `order: options ${options} < bar ${bar} < summary ${summary}`);
  assert.match(
    column,
    /\{\(viewMode === "all" \|\| viewMode === "law"\) && \(\s*<RelatedLegislationBar key=\{law\.slug\} options=\{regOptions\} isDark=\{isDark\} isRTL=\{isRTL\} \/>/,
  );
  assert.match(PAGE, /import \{ RelatedLegislationBar, SubLegislationOptions \} from "\.\/_sub-legislation";/);
});

test("item ١٠: the bar's words, its button, its links; no gray-100/200 text", () => {
  const bar = SECTION.slice(SECTION.indexOf("export function RelatedLegislationBar"), SECTION.indexOf("export function SubLegislationOptions"));
  assert.match(bar, /"تشريعات مرتبطة:"/);
  assert.match(bar, /`عرض المزيد \(\$\{more\}\)`/);
  assert.match(bar, /relatedLegislation\(options, showAll\)/);
  assert.match(bar, /if \(shown\.length === 0\) return null;/);
  assert.match(bar, /<LinkedChip key=\{o\.key\} o=\{o\} isDark=\{isDark\} isRTL=\{isRTL\} \/>/);
  // Each chip opens the file's own page (the same chip the tab's options use).
  assert.match(SECTION, /href=\{`\/laws\/\$\{encodeURIComponent\(o\.slug\)\}`\}/);
  assert.doesNotMatch(SECTION, /text-gray-(?:100|200)\b/);
});
