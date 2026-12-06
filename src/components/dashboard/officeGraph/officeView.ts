/**
 * officeView — ENH-15: the office map page shows one of two views,
 * «خريطة المكتب» (the automatic map) or «مساحة التفكير الحر» (the lawyer's own
 * free space), kept in the URL as `?view=space` so a link opens the same view.
 * Also the address a double-clicked case node opens: the case's own map.
 */

export type OfficeView = "map" | "space";

export const OFFICE_VIEW_PARAM = "view";

/** `?view=space` → the space; anything else (or nothing) → the office map. */
export function officeViewFromParam(v: string | null): OfficeView {
  return v === "space" ? "space" : "map";
}

/** The query string for a view: the map is the bare address. */
export function officeViewQuery(v: OfficeView): string {
  return v === "space" ? `?${OFFICE_VIEW_PARAM}=space` : "";
}

/** A case node's case file, opened on «خريطة القضية»; null for anything else. */
export function caseMapHref(
  base: "lawyer" | "firm",
  link: { kind: string; id?: string } | null | undefined,
): string | null {
  if (!link || link.kind !== "case" || !link.id) return null;
  return `/dashboard/${base}/cases/${encodeURIComponent(link.id)}?tab=graph`;
}
