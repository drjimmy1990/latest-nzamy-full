/**
 * thinkingSpacePlacement.ts — l27 (owner 6 Dec, ENH-15 test note, P2): where a
 * new card lands on «مساحة التفكير الحر».
 *
 * A new card goes to the middle of what is on screen when that spot is free.
 * When a card already sits there (a note added, then a case, the first not
 * moved), the new one takes the nearest free spot around the middle — one
 * card and a gap away: below first, then above, then the left (the next place
 * in a right-to-left reading), then the right, then the corners and the next
 * ring out. Free means its box touches no card's box (each card's measured
 * size, so a tall card is respected). A board crowded all around the middle
 * still gets a spot: a small cascade off the middle, never exactly on it.
 *
 * Pure: `node --test` runs thinkingSpacePlacement.test.ts.
 */

export interface Point {
  x: number;
  y: number;
}

export interface Box extends Point {
  width: number;
  height: number;
}

/** A new card's size before it is drawn: the cards are 230px wide; a new note shows its colour row. */
export const NEW_CARD_SIZE = { width: 230, height: 140 } as const;
/** The room between a new card and the card next to it. */
export const CARD_GAP = 24;
/** How many rings of spots around the middle are tried before the cascade. */
export const PLACEMENT_RINGS = 3;
/** The cascade's step when every spot near the middle is taken. */
const CASCADE_STEP = 32;
/** A spot counts as free when nothing comes closer than this (half the gap: neighbours on the grid pass). */
const FREE_MARGIN = CARD_GAP / 2;

/** Do the two boxes share any area (or come within `margin` of each other)? Touching edges do not. */
export function boxesOverlap(a: Box, b: Box, margin = 0): boolean {
  return (
    a.x < b.x + b.width + margin &&
    b.x < a.x + a.width + margin &&
    a.y < b.y + b.height + margin &&
    b.y < a.y + a.height + margin
  );
}

/** The spots around the middle, in card steps, the nearest (in pixels) first. */
function ringSteps(rings: number, stepX: number, stepY: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let j = -rings; j <= rings; j++) {
    for (let i = -rings; i <= rings; i++) out.push([i, j]);
  }
  const dist = ([i, j]: [number, number]) => Math.hypot(i * stepX, j * stepY);
  // Ties: below before above (j > 0 first), then the left before the right (i < 0 first).
  return out.sort((a, b) => dist(a) - dist(b) || b[1] - a[1] || a[0] - b[0]);
}

/**
 * The top-left corner (flow coordinates) for a new card of `size`, centred on
 * `centre` when free, else on the nearest free spot around it.
 */
export function placeNewCard(
  centre: Point,
  existing: readonly Box[],
  size: { width: number; height: number } = NEW_CARD_SIZE,
): Point {
  const origin = { x: centre.x - size.width / 2, y: centre.y - size.height / 2 };
  const stepX = size.width + CARD_GAP;
  const stepY = size.height + CARD_GAP;
  for (const [i, j] of ringSteps(PLACEMENT_RINGS, stepX, stepY)) {
    const spot = { x: Math.round(origin.x + i * stepX), y: Math.round(origin.y + j * stepY) };
    const box = { ...spot, width: size.width, height: size.height };
    if (!existing.some((b) => boxesOverlap(box, b, FREE_MARGIN))) return spot;
  }
  // Crowded all around the middle: cascade off it, so the new card is at least not hidden exactly under another.
  const k = (existing.length % 6) + 1;
  return { x: Math.round(origin.x + k * CASCADE_STEP), y: Math.round(origin.y + k * CASCADE_STEP) };
}
