/**
 * _mode.ts — l28 Track M item A (owner ٩): «المستشار القانوني الذكي» at
 * /ai/assistant runs two registry tools, each with its own price, roles and
 * history (the ids stay as they were):
 *   - «سؤال سريع» runs `quick-answer` (every registered account);
 *   - «محادثة وتحليل استجوابي» runs `assistant` (lawyer and firm; the admin
 *     passes every lawyer tool).
 * The old /ai/quick-answer is a 308 to `?mode=quick` (next.config.ts).
 *
 * Pure: relative imports only, so `node --test` loads it.
 */
import { canSeeLawyerTools } from "../../../lib/ai/lawyerOnlyTools.ts";

export const ADVISOR_TITLE_AR = "المستشار القانوني الذكي";
export const ADVISOR_PATH = "/ai/assistant";

export const ADVISOR_MODES = ["quick", "chat"] as const;
export type AdvisorMode = (typeof ADVISOR_MODES)[number];

/** The two tabs, in the owner's words. */
export const ADVISOR_MODE_LABELS_AR: Readonly<Record<AdvisorMode, string>> = {
  quick: "سؤال سريع",
  chat: "محادثة وتحليل استجوابي",
};

/**
 * The mode the page opens in: `?mode=quick|chat` when it is exactly one of the
 * two; otherwise chat for the accounts that may run it (the lawyer and the
 * firm, the plan's default, and the admin: l28 fix round 1, M7) and the quick
 * question for every other account and a visitor.
 */
export function advisorModeFor(param: string | null | undefined, userType: string | null | undefined): AdvisorMode {
  if (param === "quick" || param === "chat") return param;
  return canRunAdvisorChat(userType) ? "chat" : "quick";
}

export function advisorModeHref(mode: AdvisorMode): string {
  return `${ADVISOR_PATH}?mode=${mode}`;
}

/**
 * May this account run the chat? The page's own gate, the same rule as the
 * lawyer-only pages (lawyer, firm, admin). The run route still refuses any
 * other role with 403 (tools.ts, untouched).
 */
export function canRunAdvisorChat(userType: string | null | undefined): boolean {
  return canSeeLawyerTools(userType);
}
