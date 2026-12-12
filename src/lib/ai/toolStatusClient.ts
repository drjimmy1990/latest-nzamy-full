/**
 * toolStatusClient.ts — a screen's reading of GET /api/v1/ai/tool-status.
 *
 * Only a 200 whose body says `usable: true` is a yes. A refusal, a frozen account's
 * 403, a broken reply or a network error all read as "not usable", so a screen
 * never shows a tool's price or form on a doubt (q296, R31).
 *
 * A 429 says nothing about the tool, so it gets one more ask after Retry-After. The
 * screen stays on «جارٍ التحقق…» meanwhile. A second 429 reads as "not usable" until
 * the page is opened again.
 *
 * Pure (the fetch is handed in), so `node --test` runs it. The hook is useToolUsable.
 */

export function toolStatusUrl(tool: string): string {
  return `/api/v1/ai/tool-status?tool=${encodeURIComponent(tool)}`;
}

/** The tool-status bucket's window: a longer Retry-After is not believed. */
const RETRY_AFTER_MAX_MS = 60_000;
const RETRY_AFTER_DEFAULT_MS = 1000;

function waitAfter429(res: Response): number {
  const raw = res.headers.get("retry-after") ?? "";
  return /^\d+$/.test(raw) ? Math.min(Number(raw) * 1000, RETRY_AFTER_MAX_MS) : RETRY_AFTER_DEFAULT_MS;
}

export async function readToolUsable(
  tool: string,
  fetchImpl: (url: string, init?: RequestInit) => Promise<Response> = (url, init) => fetch(url, init),
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<boolean> {
  return (await readToolStatus(tool, fetchImpl, wait)).usable;
}

/**
 * The whole answer: `licence` is set only when the server said the one thing
 * missing is the account's verified licence (owner س٢١٤, batch l16) — with
 * the lawyer's verification link, or null for a firm. Same doubt rule: any
 * other reply reads as not usable, with no licence reason.
 */
export interface ToolStatusAnswer {
  usable: boolean;
  licence: { verifyHref: string | null } | null;
  /**
   * 2026-12-13: set only when the server said the account is an office with no
   * paid office plan (reason office_plan) — with the prices link (a foreign or
   * missing link falls back to /pricing). Absent otherwise.
   */
  officePlan?: { linkHref: string };
}

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
type Waiter = (ms: number) => Promise<void>;
type StatusBody = { usable?: unknown; reason?: unknown; verifyHref?: unknown; linkHref?: unknown } | null;

/** The route's reply: its HTTP status and parsed body (one more ask after a 429). Throws on a network error. */
async function fetchToolStatus(tool: string, fetchImpl: Fetcher, wait: Waiter): Promise<{ status: number; body: StatusBody }> {
  let res = await fetchImpl(toolStatusUrl(tool), { cache: "no-store" });
  if (res.status === 429) {
    await wait(waitAfter429(res));
    res = await fetchImpl(toolStatusUrl(tool), { cache: "no-store" });
  }
  if (res.status !== 200) return { status: res.status, body: null };
  return { status: 200, body: (await res.json()) as StatusBody };
}

/** Only a same-site path is ever followed from here. */
function sameSiteHref(raw: unknown): string | null {
  return typeof raw === "string" && /^\/(?!\/)[a-z0-9/_-]*$/i.test(raw) ? raw : null;
}

export async function readToolStatus(
  tool: string,
  fetchImpl: Fetcher = (url, init) => fetch(url, init),
  wait: Waiter = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<ToolStatusAnswer> {
  const no: ToolStatusAnswer = { usable: false, licence: null };
  try {
    const { status, body } = await fetchToolStatus(tool, fetchImpl, wait);
    if (status !== 200) return no;
    if (body?.usable === true) return { usable: true, licence: null };
    if (body?.reason === "licence") return { usable: false, licence: { verifyHref: sameSiteHref(body.verifyHref) } };
    if (body?.reason === "office_plan") return { usable: false, licence: null, officePlan: { linkHref: sameSiteHref(body.linkHref) ?? "/pricing" } };
    return no;
  } catch {
    return no;
  }
}

/**
 * Owner 2026-12-08 note 1: why a tool is not usable, so a screen (the /laws
 * library assistant) says the real reason instead of «قيد التفعيل» for every
 * refusal. The server's reasons (src/lib/ai/toolStatus.ts ToolRefusalReason)
 * pass through; a 401 is `signed_out`; every other doubt (a 403, a second 429,
 * a 5xx, a broken body, no or an unknown reason, a network error) is
 * `unavailable` — never a verdict about the tool. `verifyHref` only with the
 * licence reason, and only a same-site path.
 */
export type ToolAccessReason = "role" | "consultant_blocked" | "licence" | "office_plan" | "tool_off" | "unavailable" | "signed_out";

export interface ToolAccess {
  usable: boolean;
  reason: ToolAccessReason | null;
  verifyHref: string | null;
}

const SERVER_REASONS: ReadonlySet<string> = new Set(["role", "consultant_blocked", "licence", "office_plan", "tool_off", "unavailable"]);

export async function readToolAccess(
  tool: string,
  fetchImpl: Fetcher = (url, init) => fetch(url, init),
  wait: Waiter = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<ToolAccess> {
  const unavailable: ToolAccess = { usable: false, reason: "unavailable", verifyHref: null };
  try {
    const { status, body } = await fetchToolStatus(tool, fetchImpl, wait);
    if (status === 401) return { usable: false, reason: "signed_out", verifyHref: null };
    if (status !== 200) return unavailable;
    if (body?.usable === true) return { usable: true, reason: null, verifyHref: null };
    const reason = typeof body?.reason === "string" && SERVER_REASONS.has(body.reason) ? (body.reason as ToolAccessReason) : null;
    if (!reason) return unavailable;
    return { usable: false, reason, verifyHref: reason === "licence" ? sameSiteHref(body?.verifyHref) : null };
  } catch {
    return unavailable;
  }
}
