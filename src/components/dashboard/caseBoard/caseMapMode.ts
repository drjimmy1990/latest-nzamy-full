/**
 * caseMapMode.ts — the two views of «خريطة القضية» (owner item ١٦, batch l24).
 *
 * The free board «لوحة» used to be its own tab beside the map. The owner
 * ruled it a duplicate: one tab, «خريطة القضية», with two views —
 *
 *   strategic  «خريطة استراتيجية» — the case map (public.case_graphs and the
 *              named boards), with import from the case and the law-card
 *              suggestion;
 *   quick      «لوحة سريعة» — the free board (public.case_free_boards):
 *              add a card, write in it, link two cards.
 *
 * Nothing was moved or deleted: each view still reads and saves its own table,
 * so every card a lawyer saved on the old «لوحة» tab is in «لوحة سريعة».
 *
 * Pure and relative-import free so `node --test` loads it.
 */

export type CaseMapMode = "strategic" | "quick";

/** The URL key of the view: `?tab=graph&map=quick`. Absent = the strategic map. */
export const CASE_MAP_MODE_PARAM = "map";

export const CASE_MAP_MODES: readonly { id: CaseMapMode; label: string; title: string }[] = Object.freeze([
  { id: "strategic", label: "خريطة استراتيجية", title: "بطاقات القضية والأسهم بينها، والاستيراد من القضية، واللوحات المسمّاة" },
  { id: "quick", label: "لوحة سريعة", title: "بطاقات حرة تضيفها وتكتب فيها وتربط بينها بسحبة واحدة" },
]);

/** `?map=` → the view. Only the exact value "quick" opens the quick board. */
export function caseMapModeFromParam(value: string | null | undefined): CaseMapMode {
  return value === "quick" ? "quick" : "strategic";
}
