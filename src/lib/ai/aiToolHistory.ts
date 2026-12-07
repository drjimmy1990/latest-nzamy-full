/**
 * aiToolHistory.ts — batch l28 Track H (owner item ٨): «سجل أعمالك السابقة في
 * هذه الأداة», the drawer on every real AI tool page that lists the user's own
 * runs of THAT page's tools and opens one again at no charge.
 *
 *   toolsForPath      the tools a page runs: AI_TOOL_PAGES reversed on the
 *                     path alone (the query is stripped on both sides, so
 *                     /ai/assistant is both quick-answer and assistant);
 *   reopenHref        where a run opens: its tool's page with `run=<id>`, whose
 *                     useAiRun("<tool>") reads the stored run back (GET
 *                     /api/v1/ai/runs/<id>, no POST, nothing charged) — or
 *                     /ai/runs/<id> for a tool on AI_REOPEN_FALLBACK, whose
 *                     screen cannot be drawn from one stored run;
 *   canOpenFullHistory «سجلّي كاملاً» (/dashboard/lawyer/ai/history) only for
 *                     the account types that page's layout admits.
 *
 * Pure, relative imports only — `node --test` loads it (l28-history.test.ts).
 */
import { AI_TOOL_PAGES } from "./toolLabels.ts";

type PageMap = Readonly<Record<string, string | null>>;

/** The query parameter a tool page reads to open a stored run. */
export const AI_RUN_PARAM = "run";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "/ai/assistant?mode=quick#x" → "/ai/assistant"; a trailing slash is dropped. */
function pathOnly(href: string): string {
  const path = href.split(/[?#]/)[0] ?? "";
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

/**
 * The tools whose page is `pathname`, in the map's order. Nothing for the hub,
 * a page no tool maps to (a calculator, a «قريباً» page, a mocked page), a tool
 * with no page of its own (floating, the library assistant), or the test echo
 * tools.
 */
export function toolsForPath(pathname: string | null | undefined, pages: PageMap = AI_TOOL_PAGES): string[] {
  if (typeof pathname !== "string" || !pathname) return [];
  const here = pathOnly(pathname);
  if (!here || here === "/ai") return [];
  return Object.keys(pages).filter((tool) => {
    const page = pages[tool];
    return typeof page === "string" && !tool.startsWith("echo-") && pathOnly(page) === here;
  });
}

/** `href` with `run=<id>`: `?run=` on a bare page, `&run=` after its own query; an older run= is replaced. */
export function withRunParam(href: string, runId: string): string {
  const hashAt = href.indexOf("#");
  const base = hashAt >= 0 ? href.slice(0, hashAt) : href;
  const hash = hashAt >= 0 ? href.slice(hashAt) : "";
  const queryAt = base.indexOf("?");
  const path = queryAt >= 0 ? base.slice(0, queryAt) : base;
  const kept = (queryAt >= 0 ? base.slice(queryAt + 1) : "")
    .split("&")
    .filter((pair) => pair !== "" && pair.split("=")[0] !== AI_RUN_PARAM);
  kept.push(`${AI_RUN_PARAM}=${encodeURIComponent(runId)}`);
  return `${path}?${kept.join("&")}${hash}`;
}

/**
 * Tools whose result screen cannot be drawn from one stored run (decided by
 * reading each page at l28; Track M's merged pages included). Their runs open
 * on /ai/runs/<id>, which has copy, Word and print beside «حفظ في القضية».
 * Every other tool with a page redraws its own screen from `?run=` once its
 * page calls useAiRun("<tool>").
 */
export const AI_REOPEN_FALLBACK: Readonly<Record<string, string>> = Object.freeze({
  assistant:
    "the chat is the page's own list of messages, sent by its own client (not useAiRun); one stored run is one reply of a conversation that spans several runs",
  "legal-opinion-consult":
    "the answer panel (AiOpinionPanel) is drawn only on the opinion wizard's «submit» step with the consult type chosen — page state a stored run does not carry",
  "legal-opinion-letter":
    "the letter panel is drawn only on step 4 of LetterWorkflow, after the letter's type, parties and subject were filled in — page state a stored run does not carry",
  wargaming:
    "the simulation result is drawn inside the wizard's «submit» step (step state), after the case setup and the targets",
  "contracts-pro":
    "the draft is drawn only on the contracts wizard's «submit» step in draft mode (useContractsState step and mode)",
  "contract-review":
    "the review report is drawn only on the contracts wizard's «submit» step in review mode (useContractsState step and mode)",
  "contract-negotiator":
    "its page is deleted (308 to /ai/contracts?mode=review); the review screen runs contract-review, whose output has another shape",
  "contract-drafter":
    "the draft is step 4 of a wizard whose mode, step and contract type are page state (useSessionState); the run does not carry the type",
  "najiz-optimizer":
    "the result screen needs the free pass's report (emojis, blanks, lengths) computed from the pasted memo, which the run does not store",
  "legal-drafter":
    "one memo spans several runs (the issues phase, the draft phase, each section edit) held by three hooks in StepAiDraft",
});

/** Where a run opens from the drawer: its tool's screen, or /ai/runs/<id>; null for a bad id. */
export function reopenHref(tool: string, runId: string, pages: PageMap = AI_TOOL_PAGES): string | null {
  if (!UUID.test(runId)) return null;
  const page = Object.prototype.hasOwnProperty.call(pages, tool) ? pages[tool] : null;
  if (!page || Object.prototype.hasOwnProperty.call(AI_REOPEN_FALLBACK, tool)) return `/ai/runs/${runId}`;
  return withRunParam(page, runId);
}

/** The run id a page was opened with (`?run=<uuid>`), or null. */
export function reopenRunIdFrom(search: string | null | undefined): string | null {
  if (typeof search !== "string" || !search) return null;
  let value: string | null = null;
  try {
    value = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search).get(AI_RUN_PARAM);
  } catch {
    return null;
  }
  return value && UUID.test(value) ? value : null;
}

/** The accounts /dashboard/lawyer/layout.tsx admits — the only ones «سجلّي كاملاً» may link to it. */
export const FULL_HISTORY_ACCOUNT_TYPES: ReadonlySet<string> = new Set(["lawyer", "firm", "provider", "admin"]);

export function canOpenFullHistory(userType: string | null | undefined): boolean {
  return typeof userType === "string" && FULL_HISTORY_ACCOUNT_TYPES.has(userType);
}

/**
 * The tools the drawer lists on this page, or none: the drawer is not drawn on
 * the hub, for a visitor, while the session loads, or on a page with no tool.
 */
export function historyDrawerTools(
  s: { pathname: string | null | undefined; loading: boolean; isLoggedIn: boolean },
  pages: PageMap = AI_TOOL_PAGES,
): string[] {
  if (s.loading || !s.isLoggedIn) return [];
  return toolsForPath(s.pathname, pages);
}
