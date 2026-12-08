/**
 * Outreach (lawyer WhatsApp campaigns, 2026-12-07): the pure rules of the
 * campaign routes under /api/v1/admin/outreach/campaigns — input checks, the
 * per-status counts, what outreach_claim_next's answer means for send-next,
 * and which conversations a status refresh asks Zernio about.
 *
 * Pure, relative imports only, so `node --test` loads it.
 */

import { maskPhonesInText, sanitizeVarSource } from "./zernioOutreach.ts";
import type { VarSource } from "./zernioOutreach.ts";
import { isTrack } from "./autoReplyMedia.ts";
import type { AutoReplyTrack } from "./autoReplyMedia.ts";

/**
 * A failed database / storage call of an outreach route, logged with its code
 * and its message (numbers masked: a constraint's details can echo a phone).
 * The route answers with its own fixed Arabic text, never this.
 */
export function logOutreachDbError(tag: string, err: unknown): void {
  const e = err !== null && typeof err === "object" ? (err as { code?: unknown; message?: unknown }) : null;
  const code = typeof e?.code === "string" ? e.code : "?";
  const message = maskPhonesInText(typeof e?.message === "string" ? e.message : String(err ?? "")).slice(0, 300);
  console.error(`[${tag}]`, code, message);
}

export const MESSAGE_STATUSES = ["queued", "sending", "sent", "delivered", "read", "failed", "skipped"] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];
export const CAMPAIGN_MAX_CONTACTS = 500;
export const OUTREACH_MEDIA_BUCKET = "outreach-media";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(x: unknown): x is string {
  return typeof x === "string" && UUID_RE.test(x);
}

/** Every status with its count (0 when absent). */
export function countByStatus(rows: { status?: unknown }[]): Record<MessageStatus, number> {
  const out = Object.fromEntries(MESSAGE_STATUSES.map((s) => [s, 0])) as Record<MessageStatus, number>;
  for (const r of rows) {
    const s = r.status as MessageStatus;
    if ((MESSAGE_STATUSES as readonly string[]).includes(s)) out[s] += 1;
  }
  return out;
}

/** The public URL prefix of the outreach-media bucket for this Supabase URL. */
export function outreachMediaPrefix(supabaseUrl: string | undefined): string | null {
  const base = (supabaseUrl ?? "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\//.test(base)) return null;
  return `${base}/storage/v1/object/public/${OUTREACH_MEDIA_BUCKET}/`;
}

/**
 * A header image link is accepted only when it is one of OUR uploads
 * (https, under the outreach-media bucket's public prefix, a plain file
 * name): the link goes to every recipient, so it is never free text.
 */
export function isOwnMediaUrl(url: unknown, prefix: string | null): url is string {
  if (typeof url !== "string" || !prefix || !url.startsWith("https://") || !url.startsWith(prefix)) return false;
  return /^headers\/[0-9a-f-]{36}\.(?:jpg|png)$/i.test(url.slice(prefix.length));
}

export type CampaignInput = {
  name: string;
  templateName: string;
  templateLanguage: string;
  mapping: VarSource[];
  headerMediaUrl: string | null;
  contactIds: string[];
  filters: unknown;
  /** Owner's note 4: run the create's checks and answer the count; write nothing. */
  dryRun: boolean;
  /** Owner's note 4: a super admin's deliberate re-test to the TEST numbers (retestCheck). */
  retest: boolean;
  /** §3 item 2: which auto-reply a material request gets; null → read from the template's name. */
  autoReplyTrack: AutoReplyTrack | null;
};

/** The create-campaign body, checked; errors in Arabic. */
export function parseCampaignInput(
  body: unknown,
  mediaPrefix: string | null,
): { ok: true; value: CampaignInput } | { ok: false; error: string } {
  const b = body !== null && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  if (!b) return { ok: false, error: "بيانات غير صالحة" };
  const name = typeof b.name === "string" ? b.name.replace(/\s+/g, " ").trim().slice(0, 120) : "";
  if (!name) return { ok: false, error: "اسم الحملة مطلوب" };
  const templateName = typeof b.templateName === "string" ? b.templateName.trim() : "";
  const templateLanguage = typeof b.templateLanguage === "string" ? b.templateLanguage.trim() : "";
  if (!templateName || !templateLanguage || templateName.length > 512 || templateLanguage.length > 20) {
    return { ok: false, error: "اختر قالباً" };
  }
  if (!Array.isArray(b.mapping)) return { ok: false, error: "ربط المتغيرات غير صالح" };
  const mapping: VarSource[] = [];
  for (const m of b.mapping) {
    const v = sanitizeVarSource(m);
    if (!v) return { ok: false, error: "ربط المتغيرات غير صالح" };
    mapping.push(v);
  }
  let headerMediaUrl: string | null = null;
  if (b.headerMediaUrl !== null && b.headerMediaUrl !== undefined && b.headerMediaUrl !== "") {
    if (!isOwnMediaUrl(b.headerMediaUrl, mediaPrefix)) return { ok: false, error: "صورة الرأس يجب أن تكون مرفوعة من هذه الصفحة" };
    headerMediaUrl = b.headerMediaUrl;
  }
  if (!Array.isArray(b.contactIds) || b.contactIds.length === 0) return { ok: false, error: "اختر جهات الاتصال" };
  if (!b.contactIds.every(isUuid)) return { ok: false, error: "معرّفات جهات الاتصال غير صالحة" };
  const ids = [...new Set((b.contactIds as string[]).map((s) => s.toLowerCase()))];
  if (ids.length > CAMPAIGN_MAX_CONTACTS) return { ok: false, error: `الحد الأقصى ${CAMPAIGN_MAX_CONTACTS} جهة في الحملة الواحدة` };
  const track = b.autoReplyTrack;
  if (track !== undefined && track !== null && track !== "" && !isTrack(track)) return { ok: false, error: "نوع الرد الآلي غير معروف" };
  return {
    ok: true,
    value: {
      name,
      templateName,
      templateLanguage,
      mapping,
      headerMediaUrl,
      contactIds: ids,
      filters: b.filters ?? null,
      dryRun: b.dryRun === true,
      retest: b.retest === true,
      autoReplyTrack: isTrack(track) ? track : null,
    },
  };
}

/**
 * Review M1: PostgREST puts `.in()` ids in the URL; 500 uuids (~18.5 KB) can
 * pass a proxy's line limit, so the create route reads 150 at a time (~5.5 KB).
 */
export const CONTACT_IDS_CHUNK = 150;

export function chunkIds<T>(ids: readonly T[], size: number = CONTACT_IDS_CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}

/** Review I2: the migration's seed of outreach_settings.daily_limit (and the claim's fallback). */
export const OUTREACH_DEFAULT_DAILY_LIMIT = 200;

/**
 * Review C3: a message in one of these states means the template went (or is
 * going) out to that contact — outreach_claim_next's rule, the same list.
 */
export const ALREADY_SENT_STATUSES = ["sending", "sent", "delivered", "read"] as const;

/**
 * Review M3: a failure whose outcome is unknown (our timeout, a socket cut
 * mid-request, a row the crash sweep failed) may still have reached the
 * person, so it blocks a resend and counts toward the daily limit exactly like
 * a sent message. outreach_claim_next and outreach_sent_24h apply the same
 * rule in SQL. A definite failure (a 4xx from Zernio) does not.
 */
export function mayHaveGoneOut(status: string, error: string | null | undefined): boolean {
  if ((ALREADY_SENT_STATUSES as readonly string[]).includes(status)) return true;
  if (status !== "failed" || !error) return false;
  return error === "timeout_unknown" || error === "interrupted" || error.startsWith("network_unknown");
}

/**
 * Review C3: the contacts a new campaign drops — opted out first, then those
 * already sent this template (in contacts.templates_sent, or with a message of
 * it in ALREADY_SENT_STATUSES: `messaged`).
 *
 * Owner's note 4 (2026-12-08): the confirmation's count («عدد من سيصلهم
 * القالب») is THIS partition (the create's dry run), so it already leaves them
 * out. The only resend is a super admin's re-test: `resendTo` holds the test
 * numbers retestCheck accepted; a contact whose number is in it is not
 * dropped as already sent. An opt-out is never waived. outreach_claim_next
 * applies the same rule again at each send (20270101_10).
 */
export function partitionForCampaign<T extends { id: string; opted_out_at: string | null; templates_sent?: unknown; phone_e164?: string }>(
  contacts: readonly T[],
  templateName: string,
  messaged: ReadonlySet<string>,
  resendTo?: ReadonlySet<string> | null,
): { eligible: T[]; optedOut: number; alreadySent: number } {
  const eligible: T[] = [];
  let optedOut = 0;
  let alreadySent = 0;
  for (const c of contacts) {
    if (c.opted_out_at) {
      optedOut += 1;
      continue;
    }
    const sent = Array.isArray(c.templates_sent) && c.templates_sent.includes(templateName);
    const retest = !!resendTo && typeof c.phone_e164 === "string" && resendTo.has(c.phone_e164);
    if ((sent || messaged.has(c.id)) && !retest) {
      alreadySent += 1;
      continue;
    }
    eligible.push(c);
  }
  return { eligible, optedOut, alreadySent };
}

/** A missing column (42703 / PostgREST PGRST204): the migration that adds it has not run yet. */
export function isMissingColumn(err: unknown): boolean {
  const code = err !== null && typeof err === "object" ? (err as { code?: unknown }).code : null;
  return code === "42703" || code === "PGRST204";
}

/** The migration's CHECK on outreach_settings.test_phones (20270101_10). */
export const OUTREACH_MAX_TEST_PHONES = 5;

const arDigits = (n: number) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);

/**
 * Owner's note 4: may this create be a re-test (the same template again)?
 *   - the caller's staff role (requireStaff's, never the body) is super_admin;
 *   - outreach_settings.test_phones exists (null: 20270101_10 not run → 503,
 *     never silently a normal campaign) and is not empty;
 *   - at most OUTREACH_MAX_TEST_PHONES picked, at least one found, and EVERY
 *     found contact's number is in the list.
 * So it cannot become a way to resend to real contacts: the list holds ≤ 5
 * numbers, only a super admin edits it (settings PUT) or asks for a re-test,
 * and outreach_claim_next checks the list again at each send.
 */
export function retestCheck(input: {
  role: unknown;
  testPhones: readonly string[] | null;
  contacts: readonly { phone_e164: string }[];
  requested: number;
}): { ok: true; phones: Set<string> } | { ok: false; status: 400 | 403 | 503; error: string } {
  if (input.role !== "super_admin") return { ok: false, status: 403, error: "إعادة اختبار القالب للمشرف الأعلى وحده." };
  if (input.testPhones === null) {
    return { ok: false, status: 503, error: "إعادة الاختبار تحتاج تشغيل ترحيلة قاعدة البيانات 20270101_10 أولاً." };
  }
  const phones = new Set(input.testPhones.filter((p) => typeof p === "string" && p !== ""));
  if (phones.size === 0) return { ok: false, status: 400, error: "لا أرقام اختبار في الإعدادات. أضف رقم الاختبار أولاً." };
  if (input.requested > OUTREACH_MAX_TEST_PHONES) {
    return { ok: false, status: 400, error: `إعادة الاختبار لأرقام الاختبار وحدها (${arDigits(OUTREACH_MAX_TEST_PHONES)} على الأكثر).` };
  }
  if (input.contacts.length === 0) return { ok: false, status: 400, error: "لم يُعثر على جهات الاتصال المختارة." };
  const outside = input.contacts.filter((c) => !phones.has(c.phone_e164)).length;
  if (outside > 0) {
    return { ok: false, status: 400, error: `إعادة الاختبار لأرقام الاختبار وحدها: ${arDigits(outside)} من المختارين ليس رقم اختبار.` };
  }
  return { ok: true, phones };
}

// ─── send-next ───────────────────────────────────────────────────────────────

export type ClaimedMessage = {
  id: string;
  contact_id: string;
  phone_e164: string;
  template_name: string;
  params: string[];
};

export type ClaimMeaning =
  | { kind: "reply"; body: Record<string, unknown> }
  | { kind: "send"; message: ClaimedMessage; templateLanguage: string; headerMediaUrl: string | null }
  | { kind: "bad" };

/**
 * outreach_claim_next's jsonb → what send-next does: answer at once
 * ({waitMs} / {dailyLimit} / {done} / {stopped}) or send the claimed message.
 * Anything else is "bad" (a 500: the function and this route disagree).
 */
export function claimMeaning(data: unknown): ClaimMeaning {
  const d = data !== null && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
  if (!d) return { kind: "bad" };
  if (typeof d.stopped === "string") return { kind: "reply", body: { stopped: d.stopped } };
  if (d.daily_limit === true) {
    return { kind: "reply", body: { dailyLimit: true, sent24h: Number(d.sent_24h ?? 0), limit: Number(d.limit ?? 0) } };
  }
  if (typeof d.wait_ms === "number" || (typeof d.wait_ms === "string" && /^\d+$/.test(d.wait_ms))) {
    return { kind: "reply", body: { waitMs: Math.max(0, Math.ceil(Number(d.wait_ms))) } };
  }
  if (d.done === true) return { kind: "reply", body: { done: true } };
  const m = d.message !== null && typeof d.message === "object" ? (d.message as Record<string, unknown>) : null;
  const c = d.campaign !== null && typeof d.campaign === "object" ? (d.campaign as Record<string, unknown>) : null;
  if (!m || !isUuid(m.id) || typeof m.phone_e164 !== "string" || typeof m.template_name !== "string" || !c) return { kind: "bad" };
  const params = Array.isArray(m.params) ? m.params.map((p) => String(p ?? "")) : [];
  return {
    kind: "send",
    message: {
      id: m.id,
      contact_id: String(m.contact_id ?? ""),
      phone_e164: m.phone_e164,
      template_name: m.template_name,
      params,
    },
    templateLanguage: typeof c.template_language === "string" ? c.template_language : "ar",
    headerMediaUrl: typeof c.header_media_url === "string" && c.header_media_url !== "" ? c.header_media_url : null,
  };
}

// ─── refresh-status ──────────────────────────────────────────────────────────

/** R3: at most 5 conversations per click, asked one after another ≥ 1 s apart. */
export const REFRESH_MAX_CONVERSATIONS = 5;
export const REFRESH_GAP_MS = 1000;

/**
 * Up to `max` distinct conversation ids from the candidate messages, in a
 * shuffled order (`random` injectable) so repeated clicks reach different
 * conversations rather than the same first five.
 */
export function pickConversations(
  rows: { zernio_conversation_id?: unknown }[],
  max: number = REFRESH_MAX_CONVERSATIONS,
  random: () => number = Math.random,
): string[] {
  const ids = [...new Set(rows.map((r) => r.zernio_conversation_id).filter((c): c is string => typeof c === "string" && c !== ""))];
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids.slice(0, max);
}

/**
 * Owner's note 2 (2026-12-08): «قُرئت» after the fact. WhatsApp sends no
 * «read» when the person turned read receipts off, but a reply shows the
 * earlier messages were read. The webhook marks them when a NEW reply arrives
 * (read-by-reply); «تحديث الحالات» now applies the same rule to replies that
 * are already stored, so a campaign whose replies came before that rule (or
 * whose webhook step failed) is corrected too.
 *
 * For each message still `sent` / `delivered` with a wamid and a send time:
 * the FIRST reply from the same contact received at or after the send → read
 * at that reply's time. Anything else (read, failed, queued, no wamid, no
 * reply after the send) is left alone. The caller applies each through
 * outreach_apply_status, which never moves a status backwards and keeps a
 * read_at once set — so this never un-reads and is safe to run again.
 */
export function readByReplyPlan(
  messages: readonly { zernio_message_id?: unknown; contact_id?: unknown; status?: unknown; sent_at?: unknown }[],
  replies: readonly { contact_id?: unknown; received_at?: unknown }[],
): { wamid: string; at: string }[] {
  const byContact = new Map<string, number[]>();
  for (const r of replies) {
    if (typeof r.contact_id !== "string" || r.contact_id === "" || typeof r.received_at !== "string") continue;
    const t = Date.parse(r.received_at);
    if (!Number.isFinite(t)) continue;
    const list = byContact.get(r.contact_id) ?? [];
    list.push(t);
    byContact.set(r.contact_id, list);
  }
  for (const list of byContact.values()) list.sort((a, b) => a - b);

  const out: { wamid: string; at: string }[] = [];
  for (const m of messages) {
    if (m.status !== "sent" && m.status !== "delivered") continue;
    if (typeof m.zernio_message_id !== "string" || m.zernio_message_id === "") continue;
    if (typeof m.contact_id !== "string" || typeof m.sent_at !== "string") continue;
    const sent = Date.parse(m.sent_at);
    if (!Number.isFinite(sent)) continue;
    const first = (byContact.get(m.contact_id) ?? []).find((t) => t >= sent);
    if (first === undefined) continue;
    out.push({ wamid: m.zernio_message_id, at: new Date(first).toISOString() });
  }
  return out;
}

/**
 * What to look for in one conversation (owner's live test 2026-12-07): the
 * campaign's message ids there, and the earliest send less a minute — the
 * status pull stops paging back once a page is older than that.
 */
export function conversationPullPlan(
  rows: { zernio_message_id?: unknown; zernio_conversation_id?: unknown; sent_at?: unknown }[],
  conversationId: string,
): { wantIds: string[]; since: string | null } {
  const mine = rows.filter((r) => r.zernio_conversation_id === conversationId);
  const wantIds = [...new Set(mine.map((r) => r.zernio_message_id).filter((w): w is string => typeof w === "string" && w !== ""))];
  const times = mine
    .map((r) => (typeof r.sent_at === "string" ? Date.parse(r.sent_at) : NaN))
    .filter((t) => Number.isFinite(t));
  const since = times.length > 0 ? new Date(Math.min(...times) - 60_000).toISOString() : null;
  return { wantIds, since };
}
