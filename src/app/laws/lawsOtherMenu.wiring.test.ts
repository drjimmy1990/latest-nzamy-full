/**
 * Owner video, 13 Dec 2026 (package v6): on /laws the category bar's «أخرى»
 * menu opened clipped — one category visible at a time, scrolling inside a
 * sliver. The menu is `absolute`, and it sat inside the bar's
 * `overflow-x-auto` scroller; a non-visible overflow-x makes overflow-y auto
 * too, so the scroller cut the menu off.
 *
 * Fixed: the tabs scroll in their own inner box; «أخرى» and its menu sit next
 * to that box, inside the same frame, outside any overflow container. The menu
 * opens from the bar's far end (left in RTL, right in LTR) so it stays on the
 * screen when the bar fills a phone's width.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const page = strip(readFileSync(join(import.meta.dirname, "(index)", "page.tsx"), "utf8")).replace(/\r\n/g, "\n");

const rowStart = page.indexOf('{activeType === "laws" && (\n            <div className="mb-8');
const otherAt = page.indexOf('aria-label={isRTL ? "فئات أخرى" : "Other categories"}');

/** Unclosed <div>s (not <motion.div>) between two offsets — the elements still open there. */
function openDivsBetween(from: number, to: number): string[] {
  const open: string[] = [];
  const re = /<div\b((?:[^<>]|=>|\$\{[^}]*\})*?)(\/?)>|<\/div>/g;
  const slice = page.slice(from, to);
  for (const m of slice.matchAll(re)) {
    if (m[0] === "</div>") open.pop();
    else if (m[2] !== "/") open.push(m[1]);
  }
  return open;
}

test("/laws «أخرى»: the menu is not inside the tabs' overflow scroller", () => {
  assert.ok(rowStart > 0 && otherAt > rowStart, "the category row and its «أخرى» button");
  const open = openDivsBetween(rowStart, otherAt);
  for (const attrs of open) {
    assert.doesNotMatch(attrs, /overflow-(x-)?(auto|hidden|scroll)/, `«أخرى» is inside an overflow box: ${attrs.trim()}`);
  }
  // The tabs still scroll sideways on a phone — in their own inner box.
  const row = page.slice(rowStart, otherAt);
  assert.match(row, /className="flex min-w-0 items-center overflow-x-auto scrollbar-none whitespace-nowrap"/);
});

test("/laws «أخرى»: the menu opens from the bar's far end and scrolls itself when long", () => {
  const menuAt = page.indexOf("lawOtherCategories.map", otherAt);
  const menu = page.slice(otherAt, menuAt);
  assert.match(menu, /absolute top-full mt-2 w-56[^"`]*max-h-\[min\(420px,60vh\)\] overflow-y-auto/);
  assert.match(menu, /\$\{isRTL \? "left-0" : "right-0"\}/);
});
