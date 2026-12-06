/**
 * l27 (owner 6 Dec §٥.٢, screenshot 02) — /laws/research:
 *  - the workspace fills the screen: no 74ch strip between wide empty margins;
 *    the thread and the question box share one wide column, the answer's text
 *    alone keeps a comfortable line;
 *  - the faint «المكتبة» link is now a clear switch in the header:
 *    «📖 التصفح التقليدي للمكتبة» (the library, /laws) | «✨ الباحث الذكي» (here);
 *  - the «… — قريباً» line under the history list is gone (the durable history
 *    is deferred); the list of this visit's questions stays.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test "src/app/laws/research/_components/researchStudioLayout.test.ts"
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const STUDIO = readFileSync(new URL("./ResearchStudio.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
/** Code only: comments may name what was removed. */
const CODE = STUDIO.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "").replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");

test("full width: one wide reading column for the thread and the question box, no 74ch strip", () => {
  assert.doesNotMatch(CODE, /max-w-\[74ch\]/);
  assert.match(CODE, /const READING_COLUMN = "mx-auto w-full max-w-\[64rem\] 2xl:max-w-\[76rem\]";/);
  assert.equal((CODE.match(/\$\{READING_COLUMN\}|\{READING_COLUMN\}/g) ?? []).length, 2, "the thread and the question box");
  // The answer's own text keeps a comfortable line inside it, through its existing hook.
  assert.match(CODE, /const ANSWER_MEASURE = "\[&_\[data-research=answer\]\]:max-w-\[88ch\]";/);
  assert.match(CODE, /className=\{`\$\{READING_COLUMN\} \$\{ANSWER_MEASURE\} space-y-6`\}/);
  // A wider history column on a wide screen; the examples in one row there.
  assert.match(CODE, /hidden w-72 shrink-0 border-l p-3\.5 lg:block 2xl:w-80/);
  assert.match(CODE, /sm:grid-cols-2 xl:grid-cols-4/);
});

test("the switch: the library's own page and this one, the current one marked, in both themes", () => {
  const start = CODE.indexOf('aria-label="التبديل بين تصفح المكتبة والباحث الذكي"');
  assert.ok(start > 0, "a labelled switch in the header");
  const nav = CODE.slice(CODE.lastIndexOf("<nav", start), CODE.indexOf("</nav>", start));
  assert.ok(CODE.lastIndexOf("<header", start) > -1 && CODE.indexOf("</header>", start) > start, "inside the header");
  assert.match(nav, /<Link\s+href="\/laws"/);
  assert.match(nav, /<span aria-hidden="true">📖<\/span> التصفح التقليدي للمكتبة/);
  assert.match(nav, /aria-current="page"/);
  assert.match(nav, /<span aria-hidden="true">✨<\/span> الباحث الذكي/);
  assert.match(nav, /isDark \?/, "its own dark colours");
  assert.doesNotMatch(nav, /text-(?:gray|slate)-(?:50|100|200)\b/, "no surface gray as text");
  // On a phone it takes its own row under the title; the tour button shows its icon
  // alone there (named for screen readers), so title + tools keep one row: two rows, not three.
  assert.match(nav, /order-last flex w-full/);
  assert.match(nav, /sm:order-none sm:w-auto/);
  assert.match(CODE, /aria-label="جولة في الواجهة"[^>]*>\s*<Question [^>]*\/> <span className="hidden sm:inline">جولة في الواجهة<\/span>/);
  // The faint ghost link is gone.
  assert.doesNotMatch(CODE, /<Link href="\/laws" className=\{ghost\}>المكتبة<\/Link>/);
  assert.match(CODE, /className=\{`flex min-h-14 flex-wrap items-center justify-between/);
});

test("no «قريباً» promise under the history list; this visit's questions are still listed", () => {
  assert.doesNotMatch(CODE, /حفظ سجل أبحاثك/);
  assert.doesNotMatch(CODE, /ومزامنته بين أجهزتك/);
  assert.match(CODE, /أبحاث هذه الجلسة/);
  assert.match(CODE, /shown\.map\(\(t\) => \(/);
  assert.match(CODE, /مسودة التجميع/);
});
