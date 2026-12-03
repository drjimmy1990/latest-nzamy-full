import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DASHBOARD_BAR_HEIGHT_PX,
  DASHBOARD_BAR_TOP_CSS,
  DASHBOARD_BAR_TOP_REM,
  NAVBAR_PAGE_TOP_PX,
  NO_NAVBAR_PATHS,
  dashboardBarPlacement,
} from "./libraryDashboardBarPlacement.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

/** The fixed navbar's bottom edge: pt-4 (16) + its card (py-3 24, a 40px row, 2px border). */
const NAVBAR_BOTTOM_PX = 16 + 24 + 40 + 2;

test("item ١٩.١: under the navbar on every navbar page, in the flow on a page without one", () => {
  for (const p of ["/laws", "/laws/labor-law", "/laws/orders/abc", "/laws/research", "/laws/my", "/laws/page/2", "/laws/books"]) {
    assert.equal(dashboardBarPlacement(p), "overlay", p);
  }
  assert.equal(dashboardBarPlacement("/laws/subscribe"), "inline");
  assert.equal(dashboardBarPlacement("/laws/subscribe/"), "inline");
  assert.equal(dashboardBarPlacement(null), "overlay");
});

test("item ١٩.١: the bar starts below the navbar and ends inside the pt-32 room, so no page gets a second gap", () => {
  const top = DASHBOARD_BAR_TOP_REM * 16;
  assert.ok(top >= NAVBAR_BOTTOM_PX, `bar top ${top}px is below the navbar's ${NAVBAR_BOTTOM_PX}px`);
  assert.ok(top + DASHBOARD_BAR_HEIGHT_PX <= NAVBAR_PAGE_TOP_PX, "the bar ends inside the room the page keeps");
  assert.match(DASHBOARD_BAR_TOP_CSS, /env\(safe-area-inset-top, 0px\)/, "a phone's safe area pushes the navbar, and the bar with it");
  const bar = read("./LibraryDashboardBar.tsx");
  assert.match(bar, /className="relative z-40 h-0"/, "no height in the flow, under the navbar's z-50");
  assert.match(bar, /style=\{\{ top: DASHBOARD_BAR_TOP_CSS \}\}/);
  assert.match(bar, /className="flex h-7 items-center/);
});

test("item ١٩.١: every /laws page with the navbar keeps pt-32 at its top (the bar's room); subscribe has no navbar", () => {
  const wrappers: Array<[string, RegExp]> = [
    ["../../app/laws/(index)/page.tsx", /<div className="max-w-6xl mx-auto px-4 pt-32">/],
    ["../../app/laws/[slug]/page.tsx", /px-3 py-8 pt-32 pb-24 flex items-center/],
    ["../../app/laws/[slug]/page.tsx", /<div className="print-main flex-1 max-w-\[1280px\] mx-auto w-full px-3 pt-32 pb-24">/],
    ["../../app/laws/orders/[slug]/page.tsx", /<div className="flex-1 max-w-\[1200px\] w-full mx-auto px-4 pt-32 pb-24">/],
    ["../../app/laws/orders/[slug]/page.tsx", /className=\{`min-h-screen px-4 pt-32 pb-24 /],
    ["./LibraryHub.tsx", /<div className="flex-1 pt-32">/],
    ["../../app/laws/my/MyLibraryClient.tsx", /pb-20 pt-32 /],
    ["../../app/laws/research/_components/ResearchStudio.tsx", /className=\{`min-h-dvh pt-32 /],
    ["./LibraryGuard.tsx", /max-w-\[1280px\] px-4 pt-32/],
  ];
  for (const [file, re] of wrappers) assert.match(read(file), re, file);
  // The old phone padding (pt-28, 112px) would let the bar touch the content.
  assert.doesNotMatch(read("../../app/laws/research/_components/ResearchStudio.tsx"), /min-h-dvh pt-28/);
  assert.doesNotMatch(read("../../app/laws/[slug]/page.tsx"), /px-3 pt-28 pb-24/);
  // /laws/subscribe draws no navbar, so the bar stays at the top there.
  assert.doesNotMatch(read("../../app/laws/subscribe/page.tsx"), /<Navbar\b/);
  assert.deepEqual([...NO_NAVBAR_PATHS], ["/laws/subscribe"]);
});
