/**
 * _reader-fab-clearance.ts — l26 (owner 4 Dec, task 10 part A): the floating
 * buttons must not cover the «عرض الكل» tab.
 *
 * Below lg the reader's floating column sits on the START side, 1.5rem from
 * the edge: the tools stack (ResearchWorkspace, 9rem up), the index button
 * (h-14 w-14, 5rem up) and scroll-to-top (w-12 h-12, 1.25rem up). The tabs row
 * is `w-fit` and starts at that same edge, so on a phone «عرض الكل» sat under
 * the column. Below lg the row starts READER_TABS_CLEARANCE_PX in from the
 * start edge (inline-start margin, so RTL and LTR both clear their side); at
 * lg+ the start-side aside already holds it clear of scroll-to-top, the only
 * button left on that side.
 *
 * The geometry is the page's own (px-3 container, gap-6 12-column grid,
 * max 1280px) — pinned against page.tsx in _reader-fab-clearance.test.ts.
 * Pure: `node --test`.
 */

/** Tailwind's lg breakpoint. */
export const READER_LG_PX = 1024;
/** `max-w-[1280px]` on the reader's container. */
export const READER_MAX_PX = 1280;
/** `px-3` on the reader's container. */
export const READER_CONTAINER_PAD_PX = 12;
/** `gap-6` on the reader's 12-column grid. */
export const READER_GRID_GAP_PX = 24;
/** `right-6` / `left-6` on every start-side floating button. */
export const READER_FAB_INSET_PX = 24;
/** The index button below lg (h-14 w-14) — the widest of the start-side column. */
export const READER_INDEX_FAB_PX = 56;
/** Scroll-to-top (w-12 h-12), the one start-side button at lg+. */
export const READER_SCROLL_TOP_FAB_PX = 48;

/** The tabs row's inline-start room below lg: 5.5rem = 88px. */
export const READER_TABS_CLEARANCE_PX = 88;
/**
 * The classes on the tabs row: `ms-[5.5rem]` below lg (the width shrinks by
 * the same amount so a long row wraps instead of overflowing), nothing at lg+.
 */
export const READER_TABS_FAB_CLEARANCE = "ms-[5.5rem] max-w-[calc(100%-5.5rem)] lg:ms-0 lg:max-w-full";

/** Where the tabs row starts, in px from the viewport's start edge (standard mode). */
export function readerTabsStartPx(viewportWidth: number): number {
  if (viewportWidth < READER_LG_PX) return READER_CONTAINER_PAD_PX + READER_TABS_CLEARANCE_PX;
  const outer = Math.max(0, (viewportWidth - READER_MAX_PX) / 2);
  const inner = Math.min(viewportWidth, READER_MAX_PX) - 2 * READER_CONTAINER_PAD_PX;
  const column = (inner - 11 * READER_GRID_GAP_PX) / 12;
  // The start aside spans 3 columns (2 gaps inside), then one gap to the article column.
  return outer + READER_CONTAINER_PAD_PX + 3 * column + 3 * READER_GRID_GAP_PX;
}

/** How far from the start edge the start-side floating buttons reach, in px. */
export function readerStartFabsEndPx(viewportWidth: number): number {
  return READER_FAB_INSET_PX + (viewportWidth < READER_LG_PX ? READER_INDEX_FAB_PX : READER_SCROLL_TOP_FAB_PX);
}

/** True when the tabs row starts past the floating buttons at this width. */
export function readerTabsClearFabs(viewportWidth: number): boolean {
  return readerTabsStartPx(viewportWidth) > readerStartFabsEndPx(viewportWidth);
}
