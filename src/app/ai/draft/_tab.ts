/**
 * l28 Track M item F (owner ٩): «الصائغ القانوني» has two tabs —
 *   - «صياغة مذكرة جديدة»: the drafter, as it was;
 *   - «مراجعة وفحص ثغرات مذكرة PDF»: what /ai/brief-check was — the brief-check
 *     report (tool id brief-check, unchanged) — the AI review only since owner
 *     package v3 (the team's memo-review order is refused by the route).
 * ?tab=review opens the second; anything else, the first. /ai/brief-check answers
 * 308 to BRIEF_REVIEW_HREF (next.config.ts), its query kept.
 *
 * Pure: no imports, so node --test runs it and pure registries may import it.
 */

export type DraftTab = "draft" | "review";

export const DRAFT_TABS: readonly DraftTab[] = ["draft", "review"];

export const DRAFT_TAB_LABELS_AR: Readonly<Record<DraftTab, string>> = {
  draft: "صياغة مذكرة جديدة",
  review: "مراجعة وفحص ثغرات مذكرة PDF",
};

/** The review tab's address: the hub card, the quick tile, the sign-in return and the redirect's target. */
export const BRIEF_REVIEW_HREF = "/ai/draft?tab=review";

export function draftTabFor(param: string | null | undefined): DraftTab {
  return param === "review" ? "review" : "draft";
}

/** The page's address for a tab, keeping the rest of the query (?mode=, ?from=, ?use=). */
export function draftTabHref(tab: DraftTab, search: string): string {
  const query = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  query.delete("tab");
  if (tab === "review") query.set("tab", "review");
  const rest = query.toString();
  return rest ? `/ai/draft?${rest}` : "/ai/draft";
}
