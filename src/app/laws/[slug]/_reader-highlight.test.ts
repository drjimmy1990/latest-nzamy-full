/**
 * Source contract for the law reader's search colours (owner note ٠٦) and the
 * coloured-diff button (owner note ١٢ §٣). The components need a DOM, so the
 * wiring is asserted on the source; the logic is tested in _highlight-html,
 * wordDiff and multiColorSearch.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const page = read("./page.tsx");
const reader = read("./_article-components.tsx");
const diffView = read("./_word-diff.tsx");

test("the reader reads ?q= and wraps the article list in one HighlightProvider", () => {
  assert.match(page, /const arrivalQuery = searchParams\?\.get\("q"\) \?\? "";/);
  // BUG-LIB-04 (S1 Task 11): the colours come from ?q= only, never the jump box.
  assert.match(page, /const highlightQuery = arrivalQuery;/);
  assert.equal((page.match(/<HighlightProvider query=/g) ?? []).length, 1);
  assert.match(page, /<HighlightProvider query=\{highlightQuery\}>/);
  assert.match(page, /<SearchLegendBar\s+onClear=\{clearHighlight\}/);
});

test("?q= only colours: it never reaches the jump box, and the jump box never filters the page", () => {
  const start = page.indexOf("const jumpArticles = useMemo(() => {");
  const end = page.indexOf("}, [jumpQuery, allArticles]);", start);
  assert.ok(start > 0 && end > start);
  const jump = page.slice(start, end);
  assert.match(jump, /jumpQuery\.trim\(\)/);
  assert.match(jump, /matchArticleJump\(jumpQuery, allArticles\)/);
  assert.doesNotMatch(jump, /arrivalQuery|highlightQuery|searchParams/);
  assert.doesNotMatch(page, /setJumpQuery\(\s*(?:arrivalQuery|searchParams)/);
  // BUG-LIB-04: the body never filters — the jump list feeds the sidebars only.
  assert.doesNotMatch(page, /filteredArticles\s*\?/);
  assert.doesNotMatch(page, /const filteredArticles\b/);
});

test("✕ drops ?q= without a scroll jump and keeps the hash", () => {
  const start = page.indexOf("const clearHighlight = useCallback(");
  const body = page.slice(start, page.indexOf("}, [searchParams, router, pathname]);", start));
  assert.match(body, /next\.delete\("q"\)/);
  assert.match(body, /window\.location\.hash/);
  assert.match(body, /router\.replace\([^;]*\{ scroll: false \}\)/);
});

test("the provider covers preamble → articles; the scoped search panel stays outside", () => {
  const open = page.indexOf("<HighlightProvider query=");
  const close = page.indexOf("</HighlightProvider>");
  assert.ok(open > 0 && close > open);
  assert.ok(page.indexOf("<ScopedSearchPanel") < open, "ScopedSearchPanel is outside the provider");
  const inside = page.slice(open, close);
  for (const piece of ["<PreambleBlock", "renderArticle", "<ReaderArrivalScroll", "<SearchLegendBar"]) {
    assert.ok(inside.includes(piece), `${piece} is inside the provider`);
  }
  // The two <ArticleBlock> renders sit inside it too.
  assert.equal((inside.match(/<ArticleBlock\b/g) ?? []).length, 2);
});

test("arrival scroll: the #hash target first, else the first mark", () => {
  const start = page.indexOf("function ReaderArrivalScroll(");
  const body = page.slice(start, page.indexOf("return null;", start));
  // Release 29: the hash, or the law article of a regulation block this reader does not see (_regulation-block.test.ts).
  const hashAt = body.indexOf("arrivalAnchorIds(hash).map((id) => document.getElementById(id))");
  const markAt = body.indexOf('querySelector<HTMLElement>("mark[data-hl-term]")');
  assert.ok(hashAt > 0 && markAt > hashAt, "the hash target is tried before the first mark");
  assert.match(body, /const hl = useHighlight\(\);/);
  assert.match(body, /if \(done\.current\) return;/);
  // Owner v9 (OWN16-21): a merged document opened by its name opens at its first article instead.
  assert.match(page, /<ReaderArrivalScroll query=\{arrivalCard \? "" : arrivalQuery\}/);
});

test("anchors land below the sticky colour bar (its live height is in the scroll margin)", () => {
  const anchors = read("./_reader-anchors.ts");
  assert.match(anchors, /READER_SCROLL_MARGIN_TOP = "calc\(8rem \+ var\(--reader-legend-h, 0px\)/);
  assert.match(page, /html\.style\.setProperty\("--reader-legend-h", `\$\{bar\?\.offsetHeight \?\? 0\}px`\)/);
  assert.match(page, /html\.style\.removeProperty\("--reader-legend-h"\)/);
});

test("MD colours every markdown line through highlightSafeHtml, never raw", () => {
  const start = reader.indexOf("export function MD(");
  const body = reader.slice(start, reader.indexOf("import { type CartEntry }", start));
  assert.equal((body.match(/markdownBoldToSafeHtml\(/g) ?? []).length, 1, "one conversion, inside safeHtml");
  // Batch l6-reader: citation chips go in between the sanitiser and the colours.
  assert.match(body, /const safeHtml = \(md: string, chips = true\) => \{\s*const html = markdownBoldToSafeHtml\(md\);\s*let linked = html;\s*if \(chips && citeOn\) linked = cachedCitationsHtml\(html, [^\n]*\);\s*return highlightSafeHtml\(linked, hlTerms, hlFocus\);\s*\};/);
  assert.match(body, /renderMarkdownTableToHtml\(block\.content \|\| "", safeHtml\)/);
  assert.match(body, /const hlTerms = highlight && hlCtx \? hlCtx\.parsed\.terms : NO_TERMS;/);
});

test("l26: each regulation item's box is coloured by the search like the merged text it replaces", () => {
  // The «عرض الكل» section (the last copy wrapper; the regulation view's comes first).
  const start = reader.lastIndexOf("<div id={`exec-reg-${article.id}`}");
  const section = reader.slice(start, reader.indexOf("{historicRegulationDetails}", start));
  assert.match(section, /<MD text=\{textUnderName\(rows\[item\.index\]\?\.text \?\? "", item\.label\)\} isDark=\{isDark\} isRTL=\{isRTL\} fontClass=\{fontClass\} \/>/);
  assert.doesNotMatch(section, /highlight=\{false\}/);
});

test("locked previews are never coloured (the paywall text stays as it was)", () => {
  const previews = reader.match(/<MD text=\{[^}]*\.slice\(0, 2\)[^\n]*\/>/g) ?? [];
  assert.equal(previews.length, 3);
  for (const p of previews) assert.match(p, /highlight=\{false\}/);
});

test("article number, title, regulation ref and the amendment history are coloured", () => {
  assert.match(reader, /<Hl text=\{mainBadgeText\} \/>/);
  assert.match(reader, /<Hl text=\{article\.title\} \/>/);
  // Owner 2026-11-07: the regulation's name is the «اللائحة التنفيذية» section's
  // subtitle — the lifted heading, else the regulation's name taken from the
  // per-article ref (never a bare ordinal; 2026-11-08 prod data).
  assert.match(reader, /<Hl text=\{regulationSubtitle\} \/>/);
  // l26 fix round 1: under a «عرض الكل» filter, the shown regulation's name before the lifted heading.
  assert.match(reader, /const regulationSubtitle = \(\(regulationFiltered \? "" : article\.regulationHeading\) \|\| regulationNameFromRefs\(mergedReg\?\.ref\) \|\| ""\)\.trim\(\);/);
  assert.match(reader, /<Hl text=\{amend\.summary\} \/>/);
  assert.match(reader, /<Hl text=\{amend\.source\} \/>/);
  // A match inside a folded part opens it.
  assert.match(reader, /open=\{historyHasHit\}/);
  assert.match(reader, /open=\{historicRegHasHit\}/);
  assert.match(reader, /const showRepealed = repealedChoice \?\? repealedHasHit;/);
  assert.match(reader, /useTextHasHighlight\(isRepealed && !isLocked \? repealedText : ""\)/);
});

test("note ١٢ §٣ → package 25-Nov §2.4: the coloured-diff toggle sits inside «الإصدارات السابقة», chained, never hidden", () => {
  const start = reader.indexOf("الإصدارات السابقة (");
  const end = reader.indexOf("</details>", start);
  const block = reader.slice(start, end);
  // O12 (batch l11, file 16 §4) → batch l16 (B-09/B-10): against the version that
  // followed it (the newest against the clean current text), its closest paragraph
  // (or the regulation's), else the whole text — diffChain + diffTargetFor, never hidden.
  assert.match(block, /<PreviousVersionText\s+oldText=\{amend\.fullText\}\s+currentText=\{diffTargetFor\(amend\.fullText, diffLinks\[i\]\.candidates\)\}\s+against=\{diffLinks\[i\]\.against\}/);
  assert.match(block, /<PreviousVersionText\s+oldText=\{part\.text\}\s+currentText=\{diffTargetFor\(part\.text, diffLinks\[i\]\.candidates\)\}\s+against=\{diffLinks\[i\]\.against\}/);
  assert.match(reader, /const diffLinks = useMemo\(\(\) => diffChain\(previousVersions, diffTargets\), \[previousVersions, diffTargets\]\);/);
  // The shortcut opens every card's diff, not only the first one.
  assert.equal((block.match(/openDiffSignal=\{diffSignal\}/g) ?? []).length, 2);
  assert.doesNotMatch(reader, /i === 0 \? diffSignal/);
  // B-07: «عُدّلت بموجب …» in the fold's own header; the separate line is gone.
  assert.doesNotMatch(reader, /data-testid="article-amended-by"/);
  const summary = reader.slice(reader.lastIndexOf("<summary", start), reader.indexOf("</summary>", start));
  assert.match(summary, /data-testid="history-amended-by"/);
  assert.match(summary, /<Hl text=\{amendedLine\.text\} \/>/);
  assert.doesNotMatch(summary, /<Link|<button/, "no link or button inside <summary>");
  assert.match(reader, /const diffTargets = useMemo\(\(\) => diffCandidates\(article\.text, mergedReg\?\.text \?\? ""\)/);
  assert.match(diffView, /"إظهار الفروق الملونة"/);
  assert.match(diffView, /diffTexts\(diffSourceText\(oldText\), diffSourceText\(currentText\)\)/);
  assert.doesNotMatch(diffView, /أطول من أن تُعرض فروقه/, "never hidden for length (diffTexts)");
  assert.match(diffView, /"مقارنةً بالصيغة التي تلتها:"/);
  // Struck through only as a deleted diff word.
  const strikes = diffView.match(/[^\n]*line-through[^\n]*/g) ?? [];
  assert.equal(strikes.filter((l) => l.includes("className")).length, 1);
  assert.match(diffView, /<del\b[\s\S]*?line-through/);
  // Dark-safe colours: no text-*-50/100 in the diff view.
  assert.doesNotMatch(diffView, /text-(?:gray|slate|emerald|red|zinc)-(?:50|100)\b/);
});
