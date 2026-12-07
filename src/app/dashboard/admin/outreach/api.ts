/**
 * The outreach page's one way to call its API routes
 * (/api/v1/admin/outreach/**, all gated `outreach.manage` on the server).
 * Never throws: a network failure is `{ ok: false, status: 0 }` with an Arabic
 * error, a 4xx/5xx carries the route's own `{ error }` when it sent one.
 */
import type { HttpResult } from "./sendLoop";

export const API = "/api/v1/admin/outreach";

export type ApiResult<T> = { ok: true; status: number; body: T } | { ok: false; status: number; body: unknown; error: string };

const NETWORK_ERROR_AR = "تعذّر الاتصال بالخادم. تحقق من الاتصال ثم أعد المحاولة.";

function errorOf(status: number, body: unknown): string {
  if (body && typeof body === "object" && typeof (body as { error?: unknown }).error === "string") {
    const e = (body as { error: string }).error.trim();
    if (e) return e;
  }
  if (status === 401) return "انتهت الجلسة. سجّل الدخول من جديد.";
  if (status === 403) return "لا تملك صلاحية إدارة حملات واتساب.";
  if (status === 404) return "لم يُعثر على المطلوب (قد تكون الواجهة لم تُنشر بعد).";
  if (status === 429) return "طلبات كثيرة. انتظر قليلاً ثم أعد المحاولة.";
  return `تعذّر إتمام الطلب (رمز ${status}).`;
}

export async function call<T>(path: string, init?: RequestInit): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(path.startsWith("/") ? path : `${API}/${path}`, { cache: "no-store", ...init });
  } catch {
    return { ok: false, status: 0, body: null, error: NETWORK_ERROR_AR };
  }
  const body = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) return { ok: false, status: res.status, body, error: errorOf(res.status, body) };
  return { ok: true, status: res.status, body: body as T };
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
