/**
 * aiToolHistory.ts — batch l28 Track H (owner item ٨): «سجل أعمالك السابقة في
 * هذه الأداة», the drawer on every real AI tool page that lists the user's own
 * runs of THAT page's tools and opens one again at no charge.
 *
 *   toolsForPath      the tools a page runs: AI_TOOL_PAGES reversed on the
 *                     path alone (the query is stripped on both sides, so
 *                     /ai/assistant is both quick-answer and assistant);
 *                     plus AI_HISTORY_EXTRA_TOOLS (a tool that runs on a page
 *                     the map does not give it, such as sayegh-v2 on /ai/draft);
 *   reopenHref        where a run opens: for a tool on AI_REOPEN_IN_TOOL, its
 *                     page with `run=<id>`, whose useAiRun("<tool>") reads the
 *                     stored run back (GET /api/v1/ai/runs/<id>, no POST,
 *                     nothing charged); for every other tool /ai/runs/<id>;
 *   canOpenFullHistory «سجلّي كاملاً» (/dashboard/lawyer/ai/history) only where
 *                     the edge lets the session in: ROUTE_ACCESS for that page,
 *                     or an admin, and never an independent consultant.
 *
 * Pure, relative imports only — `node --test` loads it (l28-history.test.ts).
 */
import { AI_TOOL_PAGES } from "./toolLabels.ts";
import { isRouteAllowedFor } from "../auth/routeAccess.ts";
import { isConsultantAllowedPath, isIndependentConsultantSession } from "../auth/consultantScope.ts";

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
 * Tools that run on a page the map does not give them (AI_TOOL_PAGES is Track
 * M's, and a tool with null there has no page a run could reopen on). Listed in
 * that page's drawer; their runs open on /ai/runs/<id>.
 *   sayegh-v2  «الصائغ القانوني»: SayeghV2Studio inside /ai/draft (staff only
 *              until SAYEGH_V2_LAWYER_PATH_BUILT).
 */
export const AI_HISTORY_EXTRA_TOOLS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  "/ai/draft": Object.freeze(["sayegh-v2"]),
  "/ai/draft/stages": Object.freeze(["sayegh-v2"]),
  "/ai/draft/review": Object.freeze(["brief-check"]),
  "/ai/contracts/negotiate": Object.freeze(["contract-negotiator"]),
});

/**
 * The tools whose page is `pathname`, in the map's order, then the page's
 * extras. Nothing for the hub, a page no tool maps to (a calculator, a
 * «قريباً» page, a mocked page), a tool with no page of its own (floating, the
 * library assistant), or the test echo tools.
 */
export function toolsForPath(
  pathname: string | null | undefined,
  pages: PageMap = AI_TOOL_PAGES,
  extra: Readonly<Record<string, readonly string[]>> = AI_HISTORY_EXTRA_TOOLS,
): string[] {
  if (typeof pathname !== "string" || !pathname) return [];
  const here = pathOnly(pathname);
  if (!here || here === "/ai") return [];
  const own = Object.keys(pages).filter((tool) => {
    const page = pages[tool];
    return typeof page === "string" && !tool.startsWith("echo-") && pathOnly(page) === here;
  });
  const more = Object.prototype.hasOwnProperty.call(extra, here) ? extra[here] : [];
  return [...own, ...more.filter((tool) => !tool.startsWith("echo-") && !own.includes(tool))];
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
 * Review I-3: the tools whose page draws a stored run from `?run=` — an
 * ALLOW-list, so a new tool page, or a page that drops its tool argument in a
 * refactor, opens /ai/runs/<id> (copy, Word, print, «حفظ في القضية») and never
 * an empty form. Each one's page result is the hook's own state:
 *   quick-answer      _QuickAnswerMode (answer)          useAiRun("quick-answer")
 *   communicate       ShortMessagePanel (output.text)    useAiRun("communicate")
 *   business-letter   BusinessLetterTool (output.text)   useAiRun("business-letter")
 *   analyze-strength  _StrengthPath (asStrengthReport)   useAiRun("analyze-strength")
 *   brief-check       _BriefReviewTab (asBriefCheckReport) useAiRun("brief-check")
 *   case-brief        CaseBriefStudio (asCaseBrief)      useAiRun("case-brief")
 *   simple-contract   SimpleContractTool                 useAiRun("simple-contract") (on base today)
 * The first five pass the tool argument in the M integration commit, with the
 * wiring test (l28-hf-report.md, "Edits to apply after M merges").
 *
 * Not on it, read at l28: the assistant (its own chat client; one run is one
 * reply of a conversation), legal-opinion-consult/-letter (drawn only on the
 * wizard's last step), wargaming, contracts-pro and contract-review (the
 * wizard's «submit» step), contract-negotiator (page deleted), contract-drafter
 * (step state), najiz-optimizer (needs the free pass's report), legal-drafter
 * (one memo spans several runs), sayegh-v2 (no page in the map).
 */
export const AI_REOPEN_IN_TOOL: ReadonlySet<string> = new Set([
  "quick-answer",
  "communicate",
  "business-letter",
  "analyze-strength",
  "brief-check",
  "case-brief",
  "simple-contract",
]);

/** Where a run opens from the drawer: its tool's screen (AI_REOPEN_IN_TOOL), or /ai/runs/<id>; null for a bad id. */
export function reopenHref(tool: string, runId: string, pages: PageMap = AI_TOOL_PAGES): string | null {
  if (!UUID.test(runId)) return null;
  const page = Object.prototype.hasOwnProperty.call(pages, tool) ? pages[tool] : null;
  if (!page || !AI_REOPEN_IN_TOOL.has(tool)) return `/ai/runs/${runId}`;
  return withRunParam(page, runId);
}

/**
 * Review minor 3: `href` without `run=` (the rest of its query and its hash
 * kept; relative or absolute). useAiRun puts it in the address once a run is
 * drawn, so a top-up return (TopUpModalHost keeps pathname + search) or a
 * tab switch never carries an old run back.
 */
export function withoutRunParam(href: string): string {
  const hashAt = href.indexOf("#");
  const base = hashAt >= 0 ? href.slice(0, hashAt) : href;
  const hash = hashAt >= 0 ? href.slice(hashAt) : "";
  const queryAt = base.indexOf("?");
  if (queryAt < 0) return href;
  const kept = base
    .slice(queryAt + 1)
    .split("&")
    .filter((pair) => pair !== "" && pair.split("=")[0] !== AI_RUN_PARAM);
  return `${base.slice(0, queryAt)}${kept.length > 0 ? `?${kept.join("&")}` : ""}${hash}`;
}

/**
 * Review minor 3: «افتح النتيجة» marks its run in the tab's session before the
 * page loads. A page opened with `?run=` while a tool draft waits to be
 * restored (the top-up return: TopUpModalHost, useToolDraft) restores the
 * draft and leaves the run alone, unless the person just pressed «افتح
 * النتيجة» for THAT run (a draft lives two hours; a deliberate open wins).
 */
export const AI_REOPEN_INTENT_KEY = "nzamy:ai-reopen";

type IntentStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function markReopenIntent(storage: IntentStore | null | undefined, runId: string): void {
  if (!storage || !UUID.test(runId)) return;
  try {
    storage.setItem(AI_REOPEN_INTENT_KEY, runId);
  } catch {
    // no session storage: a waiting draft wins, as without the mark
  }
}

export function hasReopenIntent(storage: IntentStore | null | undefined, runId: string): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(AI_REOPEN_INTENT_KEY) === runId;
  } catch {
    return false;
  }
}

export function forgetReopenIntent(storage: IntentStore | null | undefined): void {
  if (!storage) return;
  try {
    storage.removeItem(AI_REOPEN_INTENT_KEY);
  } catch {
    // nothing kept, nothing to clear
  }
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

/** «سجلّي كاملاً». */
export const FULL_HISTORY_PATH = "/dashboard/lawyer/ai/history";

/**
 * Review I-2: the link shows only where the edge lets the session in. The
 * layout's guard admits more (it also wraps the /ai shells); the proxy sends a
 * firm or provider account home from /dashboard/lawyer (ROUTE_ACCESS), and an
 * independent consultant home from any /dashboard/lawyer page off his list
 * (consultantScope). An admin passes the edge.
 */
export function canOpenFullHistory(s: {
  userType: string | null | undefined;
  practiceKind?: unknown;
  isFirmMember?: boolean;
}): boolean {
  const userType = s.userType;
  if (typeof userType !== "string" || !userType) return false;
  if (userType === "admin") return true;
  if (!isRouteAllowedFor(FULL_HISTORY_PATH, userType)) return false;
  if (isIndependentConsultantSession(userType, s.practiceKind, !!s.isFirmMember) && !isConsultantAllowedPath(FULL_HISTORY_PATH)) return false;
  return true;
}

/**
 * Review minor 2: /ai/analyze draws the case-brief studio only for a lawyer,
 * firm or admin who is not an independent consultant (nor the admin's preview
 * of one); everyone else gets the mocked SmartAnalyzer, which runs no tool.
 * The page's own condition (src/app/ai/analyze/page.tsx), mirrored and pinned
 * in l28-history.test.ts.
 */
function pageDrawsItsTool(
  here: string,
  s: { userType?: string | null; practiceKind?: unknown; isFirmMember?: boolean; simulatesConsultant?: boolean },
): boolean {
  if (here !== "/ai/analyze") return true;
  const consultantView = !!s.simulatesConsultant || isIndependentConsultantSession(s.userType, s.practiceKind, !!s.isFirmMember);
  return !consultantView && (s.userType === "lawyer" || s.userType === "firm" || s.userType === "admin");
}

/**
 * The tools the row «سجل أعمالك السابقة في هذه الأداة» lists on this page, or
 * none: not on the hub, for a visitor, while the session loads, on a page with
 * no tool, or where the page draws a mock instead of its tool. The /ai layout
 * draws the row only when the page itself is drawn (not a lock, a notice or
 * the wait), and the row drops the tools tool-status calls «قريباً».
 */
export function historyDrawerTools(
  s: {
    pathname: string | null | undefined;
    loading: boolean;
    isLoggedIn: boolean;
    userType?: string | null;
    practiceKind?: unknown;
    isFirmMember?: boolean;
    simulatesConsultant?: boolean;
  },
  pages: PageMap = AI_TOOL_PAGES,
): string[] {
  if (s.loading || !s.isLoggedIn) return [];
  if (typeof s.pathname !== "string" || !pageDrawsItsTool(pathOnly(s.pathname), s)) return [];
  return toolsForPath(s.pathname, pages);
}
