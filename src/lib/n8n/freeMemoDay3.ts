/**
 * freeMemoDay3.ts — the LAWYER30 free memo's day-3 WhatsApp nudge (owner
 * v4.5 file 03 §4, TC-23 first half; batch l21 «memo»).
 *
 * Who: a LAWYER30 free memo credit that is unused and not ended, at least 48
 * hours old (day 3) and less than 14 days old, never nudged before, whose
 * lawyer said «لا تذكرني» to nobody (popup_never_at null), who OPTED IN to
 * WhatsApp (user_settings.whatsapp_notifications = true — a missing row is
 * NOT an opt-in, the column's default is false) and has a Saudi mobile.
 *
 * How: like dispatchVerificationToN8n (src/lib/n8n/dispatch.ts) — inert until
 * N8N_WEBHOOK_BASE_URL is set, X-Webhook-Secret when N8N_WEBHOOK_SECRET is
 * set, never throws, 5 s timeout. It POSTs to `${base}/lib30-day3-free-memo`
 * the template name, the mobile, the first name and the CTA link; the n8n
 * workflow (operator step — no n8n write from here) sends the approved
 * template nezamy_lib30_day3_free_memo_v1 through the existing Zernio path.
 *
 * Pure except dispatchFreeMemoDay3 (fetch is injected for tests).
 */
import { FREE_MEMO_DAY3_TEMPLATE, FREE_MEMO_HREF } from "../membership/freeMemo.ts";

export const FREE_MEMO_DAY3_PATH = "lib30-day3-free-memo";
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
  if (c.whatsappDay3At || c.popupNeverAt) return false;
  return c.optedIn && saudiMobile(c.phone) !== null;
}

export interface Day3Payload {
  template: string;
  phone: string;
  firstName: string;
  ctaUrl: string;
}

export function day3Payload(c: Day3Candidate, siteUrl: string): Day3Payload | null {
  const phone = saudiMobile(c.phone);
  if (!phone) return null;
  const site = siteUrl.trim().replace(/\/+$/, "");
  const first = (c.name ?? "").trim().split(/\s+/)[0] ?? "";
  return {
    template: FREE_MEMO_DAY3_TEMPLATE,
    phone,
    firstName: first.slice(0, 40),
    ctaUrl: /^https:\/\//.test(site) ? `${site}${FREE_MEMO_HREF}` : FREE_MEMO_HREF,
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
