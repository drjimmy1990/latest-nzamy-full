/**
 * serviceRequestRateLimit.ts — owner q٦٦ (batch l27, replies of 6 Dec 2026):
 * a server-side limit on service requests, «3 طلبات كل 15 دقيقة / 10 طلبات
 * يومياً للحساب الواحد», with a polite message — so nobody floods the team's
 * queue.
 *
 *   * COUNTED FROM THE DATABASE, not an in-memory bucket: the account's own
 *     public.service_requests rows (requester_user_id = the session's id,
 *     created_at), read with the service role on the index 20261228_20 adds.
 *     A restart or a second server process changes nothing.
 *   * «A DAY» IS THE RIYADH DAY (midnight to midnight, UTC+3), the convention
 *     of the platform's other per-account daily limits (20261108_41: the
 *     drafter's daily runs count from date_trunc('day', now() at time zone
 *     'Asia/Riyadh')). The 15 minutes are a rolling window.
 *   * NOT COUNTED, NOT LIMITED: a lawyer's or firm's OWN record — a case, a
 *     hearing, a consultation he files to himself (assigned_to = the
 *     requester; the route's own rule for such rows) — and an admin. These
 *     are bookkeeping, not requests to the team. The route also answers an
 *     idempotent retry (the same client-made id, already stored) with the
 *     stored row before any refusal: never refused, never counted twice.
 *   * FAIL-OPEN HERE, HELD IN THE DATABASE: a count that cannot be read
 *     (logged) refuses nothing at this step — a client's real request is
 *     never lost to a read error. The database holds the same limit itself
 *     (20261228_30, trg_03_service_requests_request_limit: created_at stamped
 *     by the server, one count at a time per account, the same exemptions),
 *     so a direct write to /rest/v1/service_requests, a back-dated
 *     created_at or requests sent at the same instant are refused too; the
 *     route answers that refusal with the same 429 (isServiceRequestLimitDbError).
 *
 * Pure + one read with its IO injected; relative / type-only imports, so the
 * client may import the message helpers and `node --test` loads it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

/** Requests in the rolling window. */
export const SERVICE_REQUEST_BURST_MAX = 3;
/** The rolling window: 15 minutes. */
export const SERVICE_REQUEST_BURST_WINDOW_MS = 15 * 60 * 1000;
/** Requests in one Riyadh day. */
export const SERVICE_REQUEST_DAILY_MAX = 10;
/** The 429 body's code (the client reads the Arabic `error`). */
export const SERVICE_REQUEST_LIMIT_CODE = "service_request_rate_limited";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Asia/Riyadh is UTC+3 all year (no daylight saving). */
const RIYADH_OFFSET_MS = 3 * 60 * 60 * 1000;
/** Rows read: enough to see the day's limit and the window's newest rows. */
const READ_LIMIT = 20;

/** The instant today's Riyadh day began (Riyadh midnight), in ms. */
export function riyadhDayStartMs(nowMs: number): number {
  const local = nowMs + RIYADH_OFFSET_MS;
  return local - (((local % DAY_MS) + DAY_MS) % DAY_MS) - RIYADH_OFFSET_MS;
}

export type ServiceRequestLimitDecision =
  | { ok: true }
  | { ok: false; scope: "burst" | "daily"; retryAfterSec: number };

/**
 * May the account file one more request now? `createdAtMs`: the created_at of
 * its counted requests (any order; older ones are ignored).
 */
export function serviceRequestLimitDecision(createdAtMs: readonly number[], nowMs: number): ServiceRequestLimitDecision {
  const windowStart = nowMs - SERVICE_REQUEST_BURST_WINDOW_MS;
  const dayStart = riyadhDayStartMs(nowMs);
  const inWindow = createdAtMs.filter((t) => t > windowStart).sort((a, b) => b - a);
  const today = createdAtMs.filter((t) => t >= dayStart);
  const dailyWaitMs = today.length >= SERVICE_REQUEST_DAILY_MAX ? dayStart + DAY_MS - nowMs : null;
  // free again when the third newest leaves the window (then at most two remain)
  const burstWaitMs = inWindow.length >= SERVICE_REQUEST_BURST_MAX
    ? inWindow[SERVICE_REQUEST_BURST_MAX - 1] + SERVICE_REQUEST_BURST_WINDOW_MS - nowMs
    : null;
  if (dailyWaitMs === null && burstWaitMs === null) return { ok: true };
  const waitMs = Math.max(dailyWaitMs ?? 0, burstWaitMs ?? 0);
  return { ok: false, scope: dailyWaitMs !== null ? "daily" : "burst", retryAfterSec: Math.max(1, Math.ceil(waitMs / 1000)) };
}

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const arNum = (n: number) => String(n).replace(/\d/g, (d) => AR_DIGITS[Number(d)]);

/** «دقيقة واحدة / دقيقتين / ٥ دقائق / ١٤ دقيقة». */
function minutesAr(n: number): string {
  if (n <= 1) return "دقيقة واحدة";
  if (n === 2) return "دقيقتين";
  if (n <= 10) return `${arNum(n)} دقائق`;
  return `${arNum(n)} دقيقة`;
}

/** The two messages' opening words: how the client tells them from any other error. */
const BURST_LEAD_AR = "تلقّينا منك عدة طلبات في وقت قصير.";
const DAILY_LEAD_AR = "بلغتَ الحد اليومي لطلبات الخدمة";

/** The polite refusal, in fusha. */
export function serviceRequestLimitMessageAr(d: Extract<ServiceRequestLimitDecision, { ok: false }>): string {
  if (d.scope === "daily") {
    return `${DAILY_LEAD_AR} (${arNum(SERVICE_REQUEST_DAILY_MAX)} طلبات في اليوم). يمكنك إرسال طلب جديد بعد منتصف الليل بتوقيت الرياض، وطلباتك السابقة قيد المتابعة لدى فريق نظامي.`;
  }
  const minutes = Math.max(1, Math.ceil(d.retryAfterSec / 60));
  return `${BURST_LEAD_AR} حرصاً على جودة الخدمة يُقبل ${arNum(SERVICE_REQUEST_BURST_MAX)} طلبات كل ${arNum(SERVICE_REQUEST_BURST_WINDOW_MS / 60_000)} دقيقة؛ يُرجى المحاولة بعد ${minutesAr(minutes)}.`;
}

/** True for one of the two refusals above. */
export function isServiceRequestLimitMessage(text: unknown): text is string {
  return typeof text === "string" && (text.startsWith(BURST_LEAD_AR) || text.startsWith(DAILY_LEAD_AR));
}

/**
 * The client: the refusal's text out of a thrown error — an Error whose
 * message is the server's `error` (apiMutate), or a WorkflowApiError that
 * carries it as `serverMessage` — or null for any other failure.
 */
export function serviceRequestLimitNotice(err: unknown): string | null {
  if (!err || typeof err !== "object") return null;
  const e = err as { serverMessage?: unknown; message?: unknown };
  if (isServiceRequestLimitMessage(e.serverMessage)) return e.serverMessage;
  if (isServiceRequestLimitMessage(e.message)) return e.message;
  return null;
}

export type ServiceRequestLimitRefusal = {
  status: 429;
  error: string;
  scope: "burst" | "daily";
  retryAfterSec: number;
};

/**
 * The database's own refusal (20261228_30 raises exactly this code as the
 * message, P0001) — read from `message` alone, never echoed to the person.
 */
export function isServiceRequestLimitDbError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const message = (err as { message?: unknown }).message;
  return typeof message === "string" && message.trim() === SERVICE_REQUEST_LIMIT_CODE;
}

/**
 * The 429 when the database refused but the route's own re-read finds no
 * reason (the two clocks a moment apart, or a read error): the 15-minute
 * wording, try again in a minute.
 */
export function serviceRequestLimitFallback(): ServiceRequestLimitRefusal {
  const retryAfterSec = 60;
  return {
    status: 429,
    error: serviceRequestLimitMessageAr({ ok: false, scope: "burst", retryAfterSec }),
    scope: "burst",
    retryAfterSec,
  };
}

/**
 * The route's check: null = file it (or the count could not be read);
 * otherwise the 429 to answer with. `admin` is the service client; `userId`
 * the session's id — never a value from the body. `lawyerSide` (a lawyer or
 * a firm account, an active firm member or a firm's owner — the database's
 * own test): their own records — rows assigned
 * to themselves — are not requests to the team and are not counted. Anyone
 * else's row is counted whatever its assigned_to: any requester may send his
 * own id there (the N16 guard allows it), so it must not open a way round.
 */
export async function serviceRequestLimitRefusal(
  admin: Pick<SupabaseClient, "from">,
  userId: string,
  nowMs: number,
  lawyerSide: boolean,
): Promise<ServiceRequestLimitRefusal | null> {
  const since = new Date(Math.min(riyadhDayStartMs(nowMs), nowMs - SERVICE_REQUEST_BURST_WINDOW_MS)).toISOString();
  try {
    let query = admin
      .from("service_requests")
      .select("created_at")
      .eq("requester_user_id", userId)
      .gte("created_at", since);
    // a lawyer's own record (assigned to himself) is not a request to the team
    if (lawyerSide) query = query.or(`assigned_to.is.null,assigned_to.neq.${userId}`);
    const { data, error } = await query
      .order("created_at", { ascending: false })
      .limit(READ_LIMIT);
    if (error) {
      console.error("[service-requests] request limit not read:", error.code ?? "no-code");
      return null;
    }
    const times = ((data ?? []) as Array<{ created_at?: unknown }>).map((r) => Date.parse(String(r.created_at)));
    if (times.some((t) => !Number.isFinite(t))) {
      console.error("[service-requests] request limit: an unreadable created_at");
      return null;
    }
    const d = serviceRequestLimitDecision(times, nowMs);
    if (d.ok) return null;
    return { status: 429, error: serviceRequestLimitMessageAr(d), scope: d.scope, retryAfterSec: d.retryAfterSec };
  } catch (err) {
    console.error("[service-requests] request limit threw:", err instanceof Error ? err.name : "error");
    return null;
  }
}
