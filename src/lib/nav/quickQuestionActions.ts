/**
 * quickQuestionActions.ts — profile review 2026-12-10, item E-04.
 *
 * The quick legal question (tool "quick-answer", /ai/assistant?mode=quick) is a
 * live tool an admin can switch off (tool-status). While tool-status says it is
 * not usable, no welcome-banner action links to it; while the answer is not in
 * yet (null) or yes, the actions stay as written — the provider home's rule.
 *
 * Pure (no imports) so node --test can run it.
 */

/** The quick question's address: /ai/assistant with mode=quick (the plain assistant is another screen). */
export function isQuickQuestionHref(href: string | null | undefined): boolean {
  if (typeof href !== "string") return false;
  const [beforeHash] = href.split("#");
  const cut = beforeHash.indexOf("?");
  const path = (cut === -1 ? beforeHash : beforeHash.slice(0, cut)).replace(/\/+$/, "");
  if (path !== "/ai/assistant" || cut === -1) return false;
  return new URLSearchParams(beforeHash.slice(cut + 1)).get("mode") === "quick";
}

/**
 * The actions to draw. `quickAnswerUsable` is useToolUsable("quick-answer"):
 * only `false` drops the quick-question actions. Returns the same array when
 * nothing goes.
 */
export function withoutQuickQuestionActions<T extends { href: string }>(
  actions: readonly T[],
  quickAnswerUsable: boolean | null,
): readonly T[] {
  if (quickAnswerUsable !== false) return actions;
  const kept = actions.filter((action) => !isQuickQuestionHref(action.href));
  return kept.length === actions.length ? actions : kept;
}
