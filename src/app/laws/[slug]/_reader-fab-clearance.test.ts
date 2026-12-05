/**
 * N02-3/4 (batch l11): the floating buttons and the reader's columns. At lg+
 * the article column is the middle 6 of 12 (max 1280px) and the floating
 * buttons sit over the side columns; both sticky side columns carry a bottom
 * padding taller than the buttons so their last rows scroll clear.
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON "src/app/laws/[slug]/_reader-fab-clearance.test.ts"
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  READER_CONTAINER_PAD_PX,
  READER_TABS_CLEARANCE_PX,
  READER_TABS_FAB_CLEARANCE,
  readerStartFabsEndPx,
  readerTabsClearFabs,
  readerTabsStartPx,
} from "./_reader-fab-clearance.ts";

const PAGE = readFileSync(new URL("./page.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("both sticky side columns are padded clear of the floating buttons", () => {
  assert.match(PAGE, /const READER_ASIDE_FAB_CLEARANCE = "pb-24";/);
  const asides = PAGE.match(/<aside className=\{`hidden lg:block lg:col-span-3 sticky[^`]*\$\{READER_ASIDE_FAB_CLEARANCE\}`\}/g) ?? [];
  assert.equal(asides.length, 2, "the right (identity + index) and the left (links box + tools) column");
});

test("the article column stays the middle of the 12-column grid, capped at 1280px", () => {
  assert.match(PAGE, /grid grid-cols-1 lg:grid-cols-12/);
  assert.match(PAGE, /"lg:col-span-6"/);
  assert.match(PAGE, /max-w-\[1280px\] mx-auto w-full px-3 py-8 pt-32 pb-24/);
  // The page's own scroll-to-top button sits 1.25rem from the bottom, on the start side.
  assert.match(PAGE, /style=\{\{ bottom: "calc\(1\.25rem \+ env\(safe-area-inset-bottom, 0px\)\)" \}\}\n\s*className=\{`fixed z-40 \$\{isRTL \? "right-6" : "left-6"\}/);
});

test("l26: the floating buttons clear the «عرض الكل» tab at 390px and at 1280px", () => {
  // 390px (a phone): the start-side column reaches 24 + 56 = 80px; the row starts at 12 + 88 = 100px.
  assert.equal(readerStartFabsEndPx(390), 80);
  assert.equal(readerTabsStartPx(390), 100);
  assert.ok(readerTabsClearFabs(390));
  // Without the room, the row started at the container's 12px — under the column (the bug).
  assert.ok(READER_CONTAINER_PAD_PX < readerStartFabsEndPx(390));
  // 1280px: only scroll-to-top (24 + 48 = 72px) on that side; the row starts after the aside (≈332px).
  assert.equal(readerStartFabsEndPx(1280), 72);
  assert.ok(Math.abs(readerTabsStartPx(1280) - 332) < 1, String(readerTabsStartPx(1280)));
  assert.ok(readerTabsClearFabs(1280));
  for (const w of [320, 360, 768, 1023, 1024, 1440, 1920]) assert.ok(readerTabsClearFabs(w), `width ${w}`);
});

test("l26: the tabs row carries the clearance; the module's geometry is the page's", () => {
  assert.equal(READER_TABS_CLEARANCE_PX, 5.5 * 16);
  assert.match(READER_TABS_FAB_CLEARANCE, /^ms-\[5\.5rem\] max-w-\[calc\(100%-5\.5rem\)\] lg:ms-0 lg:max-w-full$/);
  assert.match(PAGE, /import \{ READER_TABS_FAB_CLEARANCE \} from "\.\/_reader-fab-clearance";/);
  assert.match(PAGE, /<div className=\{`flex flex-wrap items-center gap-1\.5 p-1 rounded-xl border [^`]*\$\{READER_TABS_FAB_CLEARANCE\} w-fit print:hidden`\}>/);
  // The numbers the module assumes.
  assert.match(PAGE, /max-w-\[1280px\] mx-auto w-full px-3 /);
  assert.match(PAGE, /grid grid-cols-1 lg:grid-cols-12 gap-6 items-start/);
  assert.match(PAGE, /className=\{`lg:hidden fixed \$\{isRTL \? "right-6" : "left-6"\} z-40 flex h-14 w-14 /);
  assert.match(PAGE, /\$\{isRTL \? "right-6" : "left-6"\} w-12 h-12 rounded-full/);
});
