/**
 * freeMemoDay3.ts — the LAWYER30 free memo's day-3 WhatsApp nudge (owner
 * v4.5 file 03 §4, TC-23 first half; batch l21 «memo»).
 *
 * Who: a LAWYER30 free memo credit that is unused and not ended, at least 48
 * hours old (day 3) and less than 14 days old, never nudged before, whose
 * lawyer said «لا تذكرني» to nobody (popup_never_at null), who OPTED IN to
 * WhatsApp (user_settings.whatsapp_notifications = true — a missing row is
 * NOT an opt-in, the column's default is false), who did not stop the
 * LAWYER30 offers («إيقاف العروض»: the redemption's followups_stopped_at —
 * l21 fixer), who is not a PAYER (l28 fix round 1, review M4: a credit that
 * came with a paid /laws-offer order — he has no LAWYER30 redemption — gets no
 * LAWYER30 template until a paid-stage one exists) and has a Saudi mobile.
 *
 * How: like dispatchVerificationToN8n (src/lib/n8n/dispatch.ts) — inert until
 * N8N_WEBHOOK_BASE_URL is set, X-Webhook-Secret when N8N_WEBHOOK_SECRET is
 * set, never throws, 5 s timeout. It POSTs to
 * `${base}/nzamy-ops/lawyer30-day3-reminder` — the owner's contract (file 02,
 * row ٣٠; docs/security/n8n-keys-and-contracts.md; l21 fixer, review M1):
 * `user_id`, `name_two_part`, `phone`, `days_left`, `cta_url` (+ `template`,
 * the approved template's name). The n8n workflow (operator step — no n8n
 * write from here) sends nezamy_lib30_day3_free_memo_v1 through the existing
 * Zernio path.
 *
 * Pure except dispatchFreeMemoDay3 (fetch is injected for tests).
 */
import { FREE_MEMO_DAY3_TEMPLATE, FREE_MEMO_HREF } from "../membership/freeMemo.ts";

export const FREE_MEMO_DAY3_PATH = "nzamy-ops/lawyer30-day3-reminder";
const DAY_MS = 86_400_000;

export interface Day3Candidate {
  creditId: string;
  userId: string;
  createdAt: string;
  endsAt: string;
  remaining: number;
  whatsappDay3At: string | null;
  popupNeverAt: string | null;
  optedIn: boolean;
  /** «إيقاف العروض» on his LAWYER30 redemption (followups_stopped_at set). */
  offersStopped?: boolean;
  /** l28 (review M4): the credit came with a paid /laws-offer order (no LAWYER30 redemption). */
  payer?: boolean;
  phone: string | null;
  name: string | null;
}

/** E.164 Saudi mobile (+9665XXXXXXXX), else null. */
export function saudiMobile(phone: string | null | undefined): string | null {
  if (typeof phone !== "string") return null;
  const d = phone.replace(/[^\d+]/g, "");
  return /^\+9665\d{8}$/.test(d) ? d : null;
}

export function day3Due(c: Day3Candidate, now: Date): boolean {
  const t = now.getTime();
  const created = Date.parse(c.createdAt);
  const ends = Date.parse(c.endsAt);
  if (!Number.isFinite(created) || !Number.isFinite(ends)) return false;
  if (c.remaining < 1 || ends <= t) return false;
  const age = t - created;
  if (age < 2 * DAY_MS || age >= 14 * DAY_MS) return false;
  if (c.whatsappDay3At || c.popupNeverAt || c.offersStopped === true || c.payer === true) return false;
  return c.optedIn && saudiMobile(c.phone) !== null;
}

/** The owner's contract (file 02 row ٣٠): snake_case keys, plus the template's name. */
export interface Day3Payload {
  template: string;
  user_id: string;
  name_two_part: string;
  phone: string;
  days_left: number;
  cta_url: string;
}

export function day3Payload(c: Day3Candidate, siteUrl: string, now: Date = new Date()): Day3Payload | null {
  const phone = saudiMobile(c.phone);
  if (!phone) return null;
  const site = siteUrl.trim().replace(/\/+$/, "");
  const twoPart = (c.name ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 2).join(" ");
  const ends = Date.parse(c.endsAt);
  const daysLeft = Number.isFinite(ends) ? Math.max(0, Math.ceil((ends - now.getTime()) / DAY_MS)) : 0;
  return {
    template: FREE_MEMO_DAY3_TEMPLATE,
    user_id: c.userId,
    name_two_part: twoPart.slice(0, 60),
    phone,
    days_left: daysLeft,
    cta_url: /^https:\/\//.test(site) ? `${site}${FREE_MEMO_HREF}` : FREE_MEMO_HREF,
  };
}

export async function dispatchFreeMemoDay3(
  payload: Day3Payload,
  env: Record<string, string | undefined> = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<{ delivered: boolean; configured: boolean }> {
  const base = env.N8N_WEBHOOK_BASE_URL;
  if (!base) return { delivered: false, configured: false };
  try {
    const res = await fetchImpl(`${base.replace(/\/$/, "")}/${FREE_MEMO_DAY3_PATH}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(env.N8N_WEBHOOK_SECRET ? { "X-Webhook-Secret": env.N8N_WEBHOOK_SECRET } : {}),
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000),
    });
    return { delivered: res.ok, configured: true };
  } catch (err) {
    console.error("[dispatchFreeMemoDay3] failed:", (err as Error).message);
    return { delivered: false, configured: true };
  }
}
