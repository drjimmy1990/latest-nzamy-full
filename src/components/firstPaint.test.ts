/**
 * Batch seo1 (perf): the first viewport of /, /pricing and /services is drawn
 * by the server HTML as it finally looks.
 *
 * framer-motion prints a motion element's `initial` into the server HTML
 * (style="opacity:0;transform:…"), so a heading animated in from opacity 0
 * stays invisible until the scripts run. `initial={false}` prints the
 * `animate` state instead. Below-the-fold `whileInView` entrances are kept.
 *
 * Also pinned here: the navbar is in place from the first paint and its logo
 * loads eagerly; the home heading's three words are separated by spaces in
 * its text; the home services tabs point at a panel that exists; the
 * /services role cards keep clear of the footer banner.
 *
 * Source-read (.tsx cannot load under node --test); the build's HTML is the
 * real check (seo1-perf report: opacity:0 counts before/after).
 *
 * Negative controls (run on the old code): every test below fails on
 * 4c8b2df5 — the hero column, the pricing/services h1 and p, and the navbar
 * all had `initial={{ … }}`, the logo had no loading="eager", the H1 spans
 * had no {" "}, the tabs had static aria-controls and no tabpanel, and the
 * role section was "pb-10 px-4".
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/firstPaint.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
// Drop JSX and line comments so a comment can explain without counting.
const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");

function between(src: string, from: string, to: string): string {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `marker found: ${from}`);
  const b = src.indexOf(to, a + from.length);
  assert.ok(b > a, `marker found: ${to}`);
  return src.slice(a, b + to.length);
}

/** The opening tag that starts at the first `<tag` after `from`. */
function openingTag(src: string, from: string, tag: string): string {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `marker found: ${from}`);
  const b = src.indexOf(`<${tag}`, a);
  assert.ok(b >= 0, `<${tag} after ${from}`);
  const end = src.indexOf(">", b);
  return src.slice(b, end + 1);
}

test("home hero: the text column, its badge and the visual column are not faded in from the server", () => {
  const hero = strip(read("./Hero.tsx"));
  const column = between(hero, '<div className="grid items-center gap-12', "</h1>");
  // The gold underline under the last word may still grow in (decoration only).
  assert.doesNotMatch(column, /initial=\{\{\s*opacity/, "nothing up to the h1 starts hidden");
  assert.equal((column.match(/initial=\{false\}/g) ?? []).length, 2, "column + badge");
  const p = between(hero, "</h1>", "</p>");
  assert.doesNotMatch(p, /initial=\{\{/);
  const visual = hero.slice(hero.indexOf("rotateX, rotateY, perspective") - 400, hero.indexOf("rotateX, rotateY, perspective"));
  assert.match(visual, /initial=\{false\}/, "the visual column");
  assert.doesNotMatch(visual.slice(visual.lastIndexOf("<motion.div")), /initial=\{\{/);
});

test("home hero: the h1's words are separated by spaces in its text", () => {
  const h1 = between(strip(read("./Hero.tsx")), "<h1 ", "</h1>");
  assert.match(h1, /"شريكك" : "Your Smart"\}<\/span>\{" "\}/);
  assert.match(h1, /"القانوني" : "Legal"\}<\/span>\{" "\}/);
});

test("pricing hero: badge, h1 and p are drawn by the server", () => {
  const src = strip(read("./pricing/PricingHero.tsx"));
  const top = between(src, '<div className="relative mx-auto max-w-[1400px] px-4 text-center">', "</motion.p>");
  assert.doesNotMatch(top, /initial=\{\{/);
  assert.match(openingTag(src, "relative mx-auto max-w-[1400px]", "motion.h1"), /initial=\{false\}/);
  assert.match(openingTag(src, "relative mx-auto max-w-[1400px]", "motion.p"), /initial=\{false\}/);
});

test("/services hero: badge, h1 and p are drawn by the server", () => {
  const src = strip(read("../app/services/page.tsx"));
  const top = between(src, '<section className="relative pt-32 pb-16', "</motion.p>");
  assert.doesNotMatch(top, /initial=\{\{/);
  assert.equal((top.match(/initial=\{false\}/g) ?? []).length, 3);
});

test("/services: with no role chosen the role cards keep clear of the footer banner", () => {
  const src = strip(read("../app/services/page.tsx"));
  assert.match(src, /<section className=\{`\$\{role \? "pb-10" : "pb-24"\} px-4`\}>/);
  // The banner's upward overlap this padding is sized against.
  assert.match(read("./Footer.tsx"), /-mt-16 sm:-mt-24 md:-mt-32/);
});

test("navbar: in place from the first paint, and the logo loads eagerly", () => {
  const nav = strip(read("./Navbar.tsx"));
  const tag = openingTag(nav, "return (\n    <motion.nav", "motion.nav");
  assert.match(tag, /initial=\{false\}/);
  assert.doesNotMatch(nav, /initial=\{\{ y: -100 \}\}/);
  const at = nav.indexOf('src="/logo.png"');
  assert.ok(at > 0, "the header logo");
  const logo = nav.slice(nav.lastIndexOf("<Image", at), nav.indexOf("/>", at));
  assert.match(logo, /loading="eager"/);
});

test("home services tabs: each tab has an id, and only the selected one points at the panel, which exists", () => {
  const src = strip(read("./ServicesBento.tsx"));
  for (const tab of ["individual", "business"]) {
    assert.match(src, new RegExp(`id="services-${tab}-tab"`));
    assert.match(
      src,
      new RegExp(`aria-controls=\\{activeTab === "${tab}" \\? "services-${tab}-panel" : undefined\\}`),
    );
  }
  assert.doesNotMatch(src, /aria-controls="services-/, "no static reference to a panel that is not drawn");
  assert.match(src, /role="tabpanel"\s+id=\{`services-\$\{activeTab\}-panel`\}\s+aria-labelledby=\{`services-\$\{activeTab\}-tab`\}/);
});

/* ── seo1 review: /about hero, /pricing first row ── */
// Negative controls: on bd9a84f5 the about hero's badge, h1, p and figures
// had `initial={{ opacity: 0, … }}`, and the pricing card, its features, its
// bonus pill and the price's AnimatePresence had no first-row exception —
// both tests below fail there (and the built about.html / pricing.html had
// opacity:0 on the h1 and the first card).

test("/about hero: badge, h1, text and the figure cards are drawn by the server", () => {
  const src = strip(read("../app/about/page.tsx"));
  const hero = between(src, '<div className="mb-16 text-center">', "<section className={`py-24");
  assert.doesNotMatch(hero, /initial=\{\{/, "nothing in the hero starts hidden");
  assert.equal((hero.match(/initial=\{false\}/g) ?? []).length, 4, "badge, h1, p, figure card");
  // l21 fixer (correctness L10): no section of /about starts hidden any more —
  // a crawler or a no-JS visitor reads every block.
  assert.doesNotMatch(src, /initial=\{\{\s*opacity:\s*0/);
});

test("/pricing: the first row of cards, their features, bonus pill and first price are drawn by the server", () => {
  const src = strip(read("./pricing/PricingCards.tsx"));
  const card = between(src, "function SpotlightCard(", "function LawyerCreditsLayout(");
  assert.match(card, /initial=\{firstRow \? false : \{ opacity: 0, y: 40 \}\}/, "the card");
  assert.match(card, /initial=\{firstRow \? false : \{ opacity: 0, scale: 0\.85 \}\}/, "the bonus pill");
  assert.match(card, /initial=\{firstRow \? false : \{ opacity: 0, x: -6 \}\}/, "each feature");
  // The only other entrance is the keyed price, under AnimatePresence initial={false}.
  assert.deepEqual(card.match(/initial=\{\{ opacity: 0[^}]*\}\}/g), ["initial={{ opacity: 0, y: -8 }}"], "nothing else in a card starts hidden");
  assert.match(card, /<AnimatePresence mode="wait" initial=\{false\}>/, "the first price is drawn as is");
  assert.match(src, /const FIRST_ROW_CARDS = 4;/);
  assert.match(src, /index=\{i\} isLawyer=\{false\} isAr=\{isAr\} firstRow=\{i < FIRST_ROW_CARDS\}/, "the main grid's first row");
  assert.match(src, /index=\{i\} isLawyer isAr=\{isAr\} firstRow=\{i === 0\}/, "the lawyer subscription card");
  // The compact top-up cards below keep their entrance.
  for (const m of src.matchAll(/<SpotlightCard [^>]*compact[^>]*\/>/g)) assert.doesNotMatch(m[0], /firstRow/);
  const hero = strip(read("./pricing/PricingHero.tsx"));
  assert.match(hero, /initial=\{hydrated \? \{ opacity: 0, y: 10 \} : false\}/, "the audience note under the heading");
});
