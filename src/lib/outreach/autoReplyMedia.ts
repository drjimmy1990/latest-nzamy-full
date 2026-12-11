/**
 * Outreach — the per-campaign auto-reply with real WhatsApp media (owner's
 * emergency package 2026-12-07, Section 3 item 2; Q80).
 *
 * When a lawyer taps a material button («الفيديو والبروشور», «الفيديو ورابط
 * التفعيل», … — the trigger keywords), the webhook answers inside WhatsApp's
 * free 24-hour window with:
 *   1. the campaign's MP4 video (Zernio attachmentType "video");
 *   2. its PDF brochure (attachmentType "file") under an Arabic file name;
 *   3. a short text with the campaign page's link.
 * Each campaign kind ("track") has its own set, edited by the admins in
 * «الإعدادات» (outreach_settings.auto_replies, migration 20270101_20):
 *   founder  — باقة المحامي المؤسس (template lawyer_founder, …)
 *   library  — عرض المكتبة LAWYER30 (templates nezamy_lib30_…)
 * The reply's campaign is the one whose message the tap quoted (else the
 * contact's latest); its track is the campaign's own auto_reply_track, else
 * read from the template's name (trackOfTemplate). No track, or a track
 * with nothing to send → the old text reply (renderAutoReply) as before.
 *
 * Pure, no imports, so `node --test` loads it.
 */

export type AutoReplyTrack = "founder" | "library";
export const AUTO_REPLY_TRACKS: readonly AutoReplyTrack[] = Object.freeze(["founder", "library"]);

export const AUTO_REPLY_TRACK_AR: Readonly<Record<AutoReplyTrack, string>> = Object.freeze({
  founder: "باقة المحامي المؤسس",
  library: "عرض المكتبة (LAWYER30)",
});

/** One campaign kind's auto-reply, as stored in outreach_settings.auto_replies[track]. */
export type TrackReply = {
  /** an MP4 (H.264 + AAC, ≤ 16 MB for WhatsApp), sent as a video */
  video_url: string | null;
  /** a PDF, sent as a document */
  document_url: string | null;
  /** the document's name in WhatsApp (without it WhatsApp shows "Untitled") */
  document_name: string | null;
  /** the campaign page, put in the text as {link} */
  link_url: string | null;
  /** the follow-up text: {name} the lawyer's name, {link} the campaign page */
  text: string;
};

/**
 * The defaults — the owner's links (package 2026-12-07 §3.1). The migration
 * 20270101_20 seeds the same values (autoReplyMedia.test.ts compares them),
 * except the founder video: since L-03 (owner package 12-10) it is the
 * compressed WhatsApp cut (854×480, 4.1 MB), not the /founder page's 720p
 * player file. The webhook sends the STORED row (outreach_settings.
 * auto_replies), not these defaults: an admin changes the stored link in
 * «الإعدادات».
 */
export const DEFAULT_AUTO_REPLIES: Readonly<Record<AutoReplyTrack, TrackReply>> = Object.freeze({
  founder: Object.freeze({
    video_url: "https://nezamy.sa/media/founder/founder-promo-v6-16x9-wa.mp4",
    document_url: "https://nezamy.sa/media/founder/founder-brochure.pdf",
    document_name: "بروشور باقة المحامي المؤسس - نظامي.pdf",
    link_url: "https://nezamy.sa/founder",
    text: "شكراً لاهتمامك أ. {name}.\nأرسلنا لك فيديو المنصة وبروشور باقة المحامي المؤسس.\nتفاصيل الباقة والاشتراك: {link}\nلأي استفسار يسعدنا تواصلك.",
  }),
  library: Object.freeze({
    video_url: "https://nezamy.sa/media/laws-offer/library-researcher-v2-16x9-720p.mp4",
    document_url: "https://nezamy.sa/media/laws-offer/library-offer-brochure.pdf",
    document_name: "بروشور عرض المكتبة والمذكرة المجانية - نظامي.pdf",
    link_url: "https://nezamy.sa/laws-offer?via=wa",
    text: "شكراً لاهتمامك أ. {name}.\nأرسلنا لك فيديو المكتبة القانونية وبروشور العرض.\nتفعيل العرض: {link}\nلأي استفسار يسعدنا تواصلك.",
  }),
});

export const TRACK_TEXT_MAX = 1500;
export const DOCUMENT_NAME_MAX = 120;
const URL_MAX = 1000;

export function isTrack(x: unknown): x is AutoReplyTrack {
  return x === "founder" || x === "library";
}

/**
 * The campaign kind from a template's name: «founder» → founder;
 * «lib30» / «lawyer30» / «library» → library; anything else → null (never a
 * bare «lawyer»: lawyer_founder is the founder's).
 */
export function trackOfTemplate(templateName: string | null | undefined): AutoReplyTrack | null {
  const n = String(templateName ?? "").toLowerCase();
  if (!n) return null;
  if (n.includes("founder")) return "founder";
  if (/lib30|lawyer30|library/.test(n)) return "library";
  return null;
}

/** The campaign's own choice (auto_reply_track) first, else the template's name. */
export function resolveTrack(campaignTrack: unknown, templateName: string | null | undefined): AutoReplyTrack | null {
  return isTrack(campaignTrack) ? campaignTrack : trackOfTemplate(templateName);
}

function httpsOrNull(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (!s || s.length > URL_MAX || /\s/.test(s)) return null;
  try {
    const u = new URL(s);
    return u.protocol === "https:" && u.hostname ? s : null;
  } catch {
    return null;
  }
}

function plainOrNull(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/\s+/g, " ").trim();
  return s ? s.slice(0, max) : null;
}

/** One stored track, read defensively (a link that is not https is dropped). */
export function readTrackReply(raw: unknown): TrackReply | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  return {
    video_url: httpsOrNull(o.video_url),
    document_url: httpsOrNull(o.document_url),
    document_name: plainOrNull(o.document_name, DOCUMENT_NAME_MAX),
    link_url: httpsOrNull(o.link_url),
    text: typeof o.text === "string" ? o.text.trim().slice(0, TRACK_TEXT_MAX) : "",
  };
}

/** outreach_settings.auto_replies → the known tracks it holds (none before 20270101_20). */
export function readAutoReplies(raw: unknown): Partial<Record<AutoReplyTrack, TrackReply>> {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Partial<Record<AutoReplyTrack, TrackReply>> = {};
  for (const t of AUTO_REPLY_TRACKS) {
    const r = readTrackReply((raw as Record<string, unknown>)[t]);
    if (r) out[t] = r;
  }
  return out;
}

/** Something to send: a video, a document, a link or a text. */
export function hasTrackContent(r: TrackReply | null | undefined): r is TrackReply {
  return !!r && (!!r.video_url || !!r.document_url || !!r.link_url || r.text.trim() !== "");
}

/**
 * The follow-up text: {name} and {link} filled; a line holding {link} is
 * dropped when there is no link. A video or document that could not be sent
 * is given as a link at the end, so the lawyer still gets it. Nothing left →
 * null (no text message).
 */
export function renderTrackText(
  text: string,
  v: { name: string; link: string | null; failedVideo?: string | null; failedDocument?: string | null },
): string | null {
  const link = (v.link ?? "").trim();
  const lines = String(text ?? "")
    .split(/\r?\n/)
    .filter((line) => !(line.includes("{link}") && !link))
    .map((line) => line.split("{name}").join(v.name).split("{link}").join(link));
  if (v.failedVideo) lines.push(`الفيديو: ${v.failedVideo}`);
  if (v.failedDocument) lines.push(`البروشور: ${v.failedDocument}`);
  const out = lines.join("\n").trim();
  return out || null;
}
