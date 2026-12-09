/**
 * The outreach page's one way to call its API routes
 * (/api/v1/admin/outreach/**, all gated `outreach.manage` on the server).
 * Never throws: a network failure is `{ ok: false, status: 0 }` with an Arabic
 * error, a 4xx/5xx carries the route's own `{ error }` when it sent one.
 *
 * Owner's note 3 (2026-12-08): the 502 he saw on the first «تحديث الحالات» and
 * on the campaign's page was the app restarting behind nginx — nginx's own
 * HTML error page, no JSON from our route. Such a gateway failure now reads as
 * GATEWAY_ERROR_AR, and the IDEMPOTENT calls (callIdempotent: the campaign
 * read, the status refresh — it only mirrors statuses, never sends) are asked
 * again after short waits. A create, a send or a cancel is never retried here.
 */
import type { HttpResult } from "./sendLoop";

export const API = "/api/v1/admin/outreach";

export type ApiResult<T> = { ok: true; status: number; body: T } | { ok: false; status: number; body: unknown; error: string };

const NETWORK_ERROR_AR = "تعذّر الاتصال بالخادم. تحقق من الاتصال ثم أعد المحاولة.";
export const GATEWAY_ERROR_AR = "الخادم غير متاح لحظياً (يُعاد تشغيله أو مشغول). انتظر ثوانيَ ثم أعد المحاولة.";
/** The waits before the 2nd and 3rd try of an idempotent call (the restart seen in the logs took ~2 s). */
export const IDEMPOTENT_RETRY_WAITS_MS: readonly number[] = Object.freeze([1000, 2000]);

function routeError(body: unknown): string | null {
  if (body && typeof body === "object" && typeof (body as { error?: unknown }).error === "string") {
    const e = (body as { error: string }).error.trim();
    if (e) return e;
  }
  return null;
}

/** No answer, or a 502 / 503 / 504 that is not our route's own JSON error: the gateway, not the route. */
export function isGatewayFailure(status: number, body: unknown): boolean {
  if (status === 0) return true;
  return (status === 502 || status === 503 || status === 504) && routeError(body) === null;
}

function errorOf(status: number, body: unknown): string {
  const own = routeError(body);
  if (own) return own;
  if (isGatewayFailure(status, body)) return GATEWAY_ERROR_AR;
  if (status === 401) return "انتهت الجلسة. سجّل الدخول من جديد.";
  if (status === 403) return "لا تملك صلاحية إدارة حملات واتساب.";
  if (status === 404) return "لم يُعثر على المطلوب (قد تكون الواجهة لم تُنشر بعد).";
  if (status === 429) return "طلبات كثيرة. انتظر قليلاً ثم أعد المحاولة.";
  return `تعذّر إتمام الطلب (رمز ${status}).`;
}

/** call() with an injected fetch (tests). */
export async function callWith<T>(fetchImpl: typeof fetch, path: string, init?: RequestInit): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetchImpl(path.startsWith("/") ? path : `${API}/${path}`, { cache: "no-store", ...init });
  } catch {
    return { ok: false, status: 0, body: null, error: NETWORK_ERROR_AR };
  }
  const body = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) return { ok: false, status: res.status, body, error: errorOf(res.status, body) };
  return { ok: true, status: res.status, body: body as T };
}

export function call<T>(path: string, init?: RequestInit): Promise<ApiResult<T>> {
  return callWith<T>(fetch, path, init);
}

/** callIdempotent() with an injected fetch and sleep (tests). */
export async function callIdempotentWith<T>(
  fetchImpl: typeof fetch,
  sleep: (ms: number) => Promise<void>,
  path: string,
  init?: RequestInit,
): Promise<ApiResult<T>> {
  let r = await callWith<T>(fetchImpl, path, init);
  for (const wait of IDEMPOTENT_RETRY_WAITS_MS) {
    if (r.ok || !isGatewayFailure(r.status, r.body)) return r;
    await sleep(wait);
    r = await callWith<T>(fetchImpl, path, init);
  }
  return r;
}

/**
 * For calls that are safe to repeat ONLY (a read, or a POST that changes
 * nothing a second time): a gateway failure is asked again after 1 s and 2 s.
 */
export function callIdempotent<T>(path: string, init?: RequestInit): Promise<ApiResult<T>> {
  return callIdempotentWith<T>(fetch, (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)), path, init);
}

export function jsonInit(method: "POST" | "PUT" | "PATCH", payload?: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  };
}

/** POST send-next for the loop: the raw status, body and Retry-After, never a throw. */
export async function postSendNext(campaignId: string): Promise<HttpResult> {
  try {
    const res = await fetch(`${API}/campaigns/${encodeURIComponent(campaignId)}/send-next`, {
      method: "POST",
      cache: "no-store",
    });
    const body = (await res.json().catch(() => null)) as unknown;
    const ra = Number(res.headers.get("Retry-After"));
    return { kind: "response", status: res.status, body, retryAfterMs: Number.isFinite(ra) && ra > 0 ? ra * 1000 : null };
  } catch {
    return { kind: "network" };
  }
}
