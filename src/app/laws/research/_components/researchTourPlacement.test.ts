/**
 * l27 (owner 6 Dec §٥.١, screenshot 01): the tour's card sat in one place and
 * its gold frame in another. The card is now anchored to the target as it is
 * drawn at that moment: under it when there is room, above it otherwise, and
 * inside the screen whatever happens; aligned to the target's right edge in a
 * right-to-left page, its left edge in a left-to-right one. The tour measures
 * again whenever the target, the page or the card change size, on scroll and
 * on resize, and points at the NEWEST answer, not the first.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test "src/app/laws/research/_components/researchTourPlacement.test.ts"
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TOUR_GAP, TOUR_MARGIN, placeTourCard } from "./researchTourPlacement.ts";

const VP = { width: 1366, height: 768 };
const CARD = { width: 340, height: 190 };

test("room below: the card sits under the target, a gap away, its right edge on the target's (RTL)", () => {
  const target = { top: 100, left: 400, width: 600, height: 80 };
  const p = placeTourCard(target, CARD, VP, true);
  assert.equal(p.side, "below");
  assert.equal(p.top, 100 + 80 + TOUR_GAP);
  assert.equal(p.left + p.width, 400 + 600, "right edges line up");
  assert.equal(p.width, 340);
});

test("left-to-right: the card's left edge on the target's", () => {
  const target = { top: 100, left: 400, width: 600, height: 80 };
  const p = placeTourCard(target, CARD, VP, false);
  assert.equal(p.left, 400);
});

test("no room below (the question box at the bottom): the card flips above the target", () => {
  const target = { top: 600, left: 300, width: 700, height: 120 };
  const p = placeTourCard(target, CARD, VP, true);
  assert.equal(p.side, "above");
  assert.equal(p.top + CARD.height + TOUR_GAP, 600, "its bottom a gap above the target");
  assert.equal(p.left + p.width, 1000);
});

test("the card's real height decides: a taller card flips where a short one fits below", () => {
  const target = { top: 380, left: 300, width: 700, height: 120 };
  assert.equal(placeTourCard(target, { width: 340, height: 150 }, VP, true).side, "below");
  assert.equal(placeTourCard(target, { width: 340, height: 300 }, VP, true).side, "above");
});

test("room on neither side (a long answer taller than the screen): the card stays inside the screen", () => {
  const target = { top: -400, left: 300, width: 700, height: 2000 };
  const p = placeTourCard(target, CARD, VP, true);
  assert.equal(p.side, "over");
  assert.ok(p.top >= TOUR_MARGIN && p.top + CARD.height <= VP.height - TOUR_MARGIN, `inside: ${p.top}`);
});

test("a target near the screen's left edge in RTL: the card is pushed back inside", () => {
  const target = { top: 100, left: 0, width: 200, height: 60 };
  const p = placeTourCard(target, CARD, VP, true);
  assert.equal(p.left, TOUR_MARGIN);
});

test("a target near the right edge in LTR: the card is pulled back inside", () => {
  const target = { top: 100, left: 1300, width: 60, height: 60 };
  const p = placeTourCard(target, CARD, VP, false);
  assert.equal(p.left + p.width, VP.width - TOUR_MARGIN);
});

test("a phone: the card narrows to the screen less the margins, and stays inside", () => {
  const phone = { width: 360, height: 740 };
  const target = { top: 560, left: 8, width: 344, height: 150 };
  const p = placeTourCard(target, { width: 340, height: 230 }, phone, true);
  assert.equal(p.width, 360 - 2 * TOUR_MARGIN);
  assert.equal(p.left, TOUR_MARGIN);
  assert.equal(p.side, "above");
  assert.ok(p.top >= TOUR_MARGIN);
});

test("a card taller than the screen starts at the top margin", () => {
  const p = placeTourCard({ top: 300, left: 100, width: 300, height: 50 }, { width: 340, height: 2000 }, VP, true);
  assert.equal(p.top, TOUR_MARGIN);
});

// ── Wiring (source contracts) ────────────────────────────────────────────────

const TOUR = readFileSync(new URL("./ResearchTour.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("the tour points at the newest target, measured again on every change", () => {
  // The last match: the newest answer, not the first one on the page.
  assert.match(TOUR, /querySelectorAll<HTMLElement>\(`\[data-research="\$\{step\.target\}"\]`\)/);
  assert.match(TOUR, /all\[all\.length - 1\]/);
  assert.doesNotMatch(TOUR, /document\.querySelector<HTMLElement>\(/, "never the first match");
  // Re-measured on size changes of the target, the page and the card, on scroll and on resize.
  assert.match(TOUR, /new ResizeObserver\(/);
  assert.match(TOUR, /\.observe\(document\.documentElement\)/);
  assert.match(TOUR, /\.observe\(cardRef\.current\)/);
  assert.match(TOUR, /window\.addEventListener\("scroll", onChange, true\)/);
  assert.match(TOUR, /window\.addEventListener\("resize", onChange\)/);
  assert.match(TOUR, /requestAnimationFrame\(/);
  // Placed from the card's real size by the pure function, never a fixed 190px height.
  assert.match(TOUR, /placeTourCard\(box, cardSize, viewport, box\.rtl\)/);
  assert.doesNotMatch(TOUR, /\b190\b/);
  // Hidden until measured, so it never shows in a wrong place first.
  assert.match(TOUR, /visibility: "hidden"/);
});
