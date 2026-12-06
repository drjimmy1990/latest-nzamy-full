/**
 * Where the research tour's card goes (l27, owner 6 Dec §٥.١, screenshot 01:
 * the gold frame was on one place and the card on another).
 *
 * The card is anchored to the target as it is drawn now (the tour measures
 * the target, the page and the card again on every change — ResearchTour):
 *  - under the target when the card's real height fits there, else above it,
 *    else (a long answer taller than the screen) wherever it stays inside;
 *  - its right edge on the target's right edge in a right-to-left page (the
 *    start of the line), its left edge on the target's left in a left-to-right
 *    one; always inside the screen, narrowed on a phone.
 *
 * Pure: `node --test` runs researchTourPlacement.test.ts.
 */

export interface TourRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface TourSize {
  width: number;
  height: number;
}

export interface TourPlacement {
  top: number;
  left: number;
  /** The card's width: its own, or the screen less the margins on a phone. */
  width: number;
  /** under the target, above it, or over it (no room on either side). */
  side: "below" | "above" | "over";
}

/** The room between the target and the card. */
export const TOUR_GAP = 14;
/** The least room between the card and the screen's edge. */
export const TOUR_MARGIN = 12;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

export function placeTourCard(target: TourRect, card: TourSize, viewport: TourSize, rtl: boolean): TourPlacement {
  const width = Math.max(0, Math.min(card.width, viewport.width - 2 * TOUR_MARGIN));
  const startLeft = rtl ? target.left + target.width - width : target.left;
  const left = clamp(startLeft, TOUR_MARGIN, Math.max(TOUR_MARGIN, viewport.width - TOUR_MARGIN - width));

  const bottom = target.top + target.height;
  const roomBelow = viewport.height - TOUR_MARGIN - (bottom + TOUR_GAP);
  const roomAbove = target.top - TOUR_GAP - TOUR_MARGIN;
  const maxTop = Math.max(TOUR_MARGIN, viewport.height - TOUR_MARGIN - card.height);

  if (card.height <= roomBelow) return { top: bottom + TOUR_GAP, left, width, side: "below" };
  if (card.height <= roomAbove) return { top: target.top - TOUR_GAP - card.height, left, width, side: "above" };
  // Neither side has room: keep the card on the screen, on the side with more of it.
  const wanted = roomBelow >= roomAbove ? bottom + TOUR_GAP : target.top - TOUR_GAP - card.height;
  return { top: clamp(wanted, TOUR_MARGIN, maxTop), left, width, side: "over" };
}
