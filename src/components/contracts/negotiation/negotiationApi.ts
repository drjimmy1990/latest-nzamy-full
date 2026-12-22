/** negotiationApi.ts — the page's calls to /api/v1/ai/negotiations. Never throws: an answer that did not come is `status` 0. */

const FAILED = "تعذّر الاتصال — تحقق من اتصالك ثم أعد المحاولة";

export type Reply<T> = { ok: true; body: T } | { ok: false; status: number; code: string | null; error: string };

export async function negotiationsApi<T>(method: "GET" | "POST" | "PUT" | "DELETE", id: string | null, body?: unknown): Promise<Reply<T>> {
  try {
    const res = await fetch(`/api/v1/ai/negotiations${id ? `/${encodeURIComponent(id)}` : ""}`, {
      method, cache: "no-store", ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
    const json = (await res.json().catch(() => null)) as (T & { error?: string; code?: string }) | null;
    if (res.ok && json) return { ok: true, body: json };
    return { ok: false, status: res.status, code: json?.code ?? null, error: json?.error ?? FAILED };
  } catch {
    return { ok: false, status: 0, code: null, error: FAILED };
  }
}
