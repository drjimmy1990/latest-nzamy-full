/**
 * journal.ts — «المجلة التشريعية», phase 1 (owner Q190–Q195, batch l13).
 * Pure: no I/O, relative imports only, so `node --test` loads it and the
 * client pages can import it. The database reads and writes live in
 * journalServer.ts; the PDF in journalPdf.ts.
 *
 *   ENTRY   one news item an admin types in (Q195 manual entry first):
 *           title, the legislation's date, issuing body, source link, impact
 *           lines, badge «معدّل» / «سريان وشيك», effective date; draft until
 *           an admin approves it (Q194: «محامي المنصة» is not named yet).
 *   VIEW    Q190 (ب): a visitor reads the title and the date ONLY; a
 *           subscriber reads the badge, the effective date, the impact lines,
 *           the issuing body and the link as well. shapeEntryForViewer() is
 *           the one place that decides it — the page, the issue page and the
 *           PDF all call it, so no view can show a visitor more.
 *   ISSUE   one per Gregorian month (Q192), keyed by the 1st of the month it
 *           covers (Riyadh date), built on the 1st of the next month from the
 *           approved entries not yet in an issue, approved by an admin before
 *           it is sent.
 *   E-MAIL  Q191 (أ): registered accounts that turned on «النشرة» in their
 *           settings. The message is the same for everyone and carries the
 *           visitor view only (titles + dates) with a link to the issue, which
 *           shapes itself for whoever opens it.
 */
import { describeDateAr, toArabicDigits } from "../services/hijri.ts";
import { SECTION_LABELS } from "../ai/graphRouting.ts";

// ── l21 (library/journal delivery of 30 Nov §1.1–1.6) ───────────────────────
//   * every news item may carry a PICTURE (shown to every viewer — owner
//     11-29), a library SECTION (00–29, the library's thirty sections) and
//     LINKS into the library (the law and its articles — subscriber only);
//   * an issue carries its cover, web banner and share card, and a date until
//     which every REGISTERED account reads it in full (owner 11-29: the first
//     issue, one month from its sending — openWindowOnSend()).

// ── switch ───────────────────────────────────────────────────────────────────

/** The feature flag (src/lib/featureFlags/featureFlags.ts), default OFF. */
export const JOURNAL_FLAG = "legislative_journal_enabled" as const;

// ── entries ──────────────────────────────────────────────────────────────────

export type JournalBadge = "amended" | "imminent_effect";
export type JournalEntryStatus = "draft" | "approved";

export const JOURNAL_BADGES: Readonly<Record<JournalBadge, string>> = Object.freeze({
  amended: "معدّل",
  imminent_effect: "سريان وشيك",
});

export const ENTRY_LIMITS = Object.freeze({
  titleMin: 3,
  titleMax: 300,
  issuingBodyMax: 200,
  urlMax: 1000,
  impactLinesMax: 10,
  impactLineMax: 500,
  /** 20261220_60: ≤ 30 links of ≤ 300-character labels (one delivered label is 216). */
  linksMax: 30,
  linkLabelMax: 300,
  linkPathMax: 506,
});

/** One link from a news item into the library (stored as a site path /laws/…). */
export interface JournalLibraryLink {
  label: string;
  url: string;
  /** A link to one article of the law (shown as a chip). */
  article?: boolean;
}

/** A row of public.journal_entries as the server reads it. */
export interface JournalEntryRow {
  id: string;
  title: string;
  published_on: string;
  issuing_body: string | null;
  source_url: string | null;
  impact_lines: string[] | null;
  badge: JournalBadge | null;
  effective_on: string | null;
  status: JournalEntryStatus;
  approved_at?: string | null;
  created_at?: string | null;
  /** 20261220_60 */
  source_key?: string | null;
  section_code?: string | null;
  image_path?: string | null;
  library_links?: unknown;
  /** «أبرز العدد» (the approved mock-up's three large items). */
  is_featured?: boolean | null;
}

/** The columns every entry read selects (20261220_60 columns included: run it before the deploy). */
export const ENTRY_COLUMNS =
  "id, title, published_on, issuing_body, source_url, impact_lines, badge, effective_on, status, approved_at, approved_by, created_at, updated_at, source_key, section_code, image_path, library_links, is_featured";

/**
 * The journal gate's columns (batch l26, 20261226_20), read APART from
 * ENTRY_COLUMNS: the public reads and the admin pages select ENTRY_COLUMNS,
 * and the code may be deployed before the SQL runs (a missing column is
 * 42703 for the whole select). Only the gate (journalGateServer.ts) and the
 * build step (journalAutoServer.ts) read these, and a missing column there
 * approves nothing.
 *   auto_review_state   pending (Layer 1 passed, the model check waits) |
 *                       approved | held; null: never gated (typed in, or
 *                       uploaded before 20261226_20)
 *   auto_review_reason  why (≤ 300 characters)
 *   auto_checked_at     when the sweep decided (or alerted about an upload-time hold)
 *   returned_at / _by   an admin returned it to draft (q٤٢: never approved
 *                       automatically again); never cleared
 */
export const ENTRY_GATE_COLUMNS = "id, auto_review_state, auto_review_reason, auto_checked_at, returned_at, returned_by";

/** The fields an admin may set (create / edit). */
export interface JournalEntryInput {
  title: string;
  published_on: string;
  issuing_body: string | null;
  source_url: string | null;
  impact_lines: string[];
  badge: JournalBadge | null;
  effective_on: string | null;
  section_code: string | null;
  image_path: string | null;
  library_links: JournalLibraryLink[];
  is_featured: boolean;
}

// ── sections, pictures, library links (20261220_60) ─────────────────────────

/** The library's thirty sections (00–29), the same names as the library and the graph. */
export const JOURNAL_SECTIONS: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(Object.entries(SECTION_LABELS).filter(([k]) => /^(0[0-9]|1[0-9]|2[0-9])$/.test(k))),
);

export function isSectionCode(v: unknown): v is string {
  return typeof v === "string" && Object.hasOwn(JOURNAL_SECTIONS, v);
}

/** The section's name, or "". */
export function sectionLabel(code: string | null | undefined): string {
  return code && isSectionCode(code) ? JOURNAL_SECTIONS[code] : "";
}

/** Same rule as the database check: a file the site hosts under /journal/<YYYY-MM>/. */
export const JOURNAL_MEDIA_PATH = /^\/journal\/[0-9]{4}-[0-9]{2}\/[a-z0-9_]{1,80}\.(webp|png|jpg)$/;

/** A hosted picture path, or null (remote addresses and anything else refused). */
export function cleanMediaPath(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return JOURNAL_MEDIA_PATH.test(s) ? s : null;
}

const SITE_HOSTS = new Set(["nezamy.sa", "www.nezamy.sa"]);

/**
 * A library link → the site path "/laws/…", or null. Accepts the path itself
 * or the full https://nezamy.sa/laws/… address (the delivery's form); refuses
 * every other host, scheme, space or "..".
 */
export function cleanLibraryPath(v: unknown): string | null {
  if (typeof v !== "string") return null;
  let s = v.trim();
  if (!s || /\s/.test(s)) return null;
  if (/^https?:\/\//i.test(s)) {
    let u: URL;
    try {
      u = new URL(s);
    } catch {
      return null;
    }
    if (!SITE_HOSTS.has(u.hostname.toLowerCase()) || u.username || u.password || u.port) return null;
    s = `${u.pathname}${u.search}${u.hash}`;
  }
  if (!s.startsWith("/laws/") || s.length <= "/laws/".length || s.length > ENTRY_LIMITS.linkPathMax) return null;
  if (s.includes("..") || s.includes("//") || s.includes("\\")) return null;
  return s;
}

/**
 * Library links from the API (an array of {label,url,article?}) or from the
 * admin form's textarea (one link per line: «التسمية | الرابط»; a link with
 * a #fragment is an article link). Problems are reported, never dropped.
 */
export function libraryLinksFrom(v: unknown): ParseResult<JournalLibraryLink[]> {
  let raw: Array<{ label: unknown; url: unknown; article?: unknown }>;
  if (v === null || v === undefined || v === "") return { ok: true, value: [] };
  if (typeof v === "string") {
    raw = [];
    for (const line of v.split(/\r?\n/)) {
      const t = line.trim();
      if (!t) continue;
      const cut = t.lastIndexOf("|");
      if (cut <= 0) return { ok: false, error: "اكتب كل رابط في سطر: التسمية | الرابط" };
      const url = t.slice(cut + 1).trim();
      raw.push({ label: t.slice(0, cut), url, article: url.includes("#") });
    }
  } else if (Array.isArray(v)) {
    raw = v.map((x) => (x && typeof x === "object" ? (x as { label: unknown; url: unknown; article?: unknown }) : { label: null, url: null }));
  } else {
    return { ok: false, error: "روابط المكتبة غير صالحة" };
  }
  if (raw.length > ENTRY_LIMITS.linksMax) return { ok: false, error: `روابط المكتبة ${ENTRY_LIMITS.linksMax} على الأكثر` };
  const out: JournalLibraryLink[] = [];
  for (const r of raw) {
    const label = typeof r.label === "string" ? r.label.replace(/\s+/g, " ").trim() : "";
    if (!label) return { ok: false, error: "لكل رابط تسمية" };
    if (label.length > ENTRY_LIMITS.linkLabelMax) return { ok: false, error: `تسمية الرابط ${ENTRY_LIMITS.linkLabelMax} حرف على الأكثر` };
    const url = cleanLibraryPath(r.url);
    if (!url) return { ok: false, error: "روابط المكتبة تبدأ بـ /laws/ أو https://nezamy.sa/laws/ وبلا مسافات" };
    out.push(r.article === true ? { label, url, article: true } : { label, url });
  }
  return { ok: true, value: out };
}

/** Stored links as the viewer gets them: only well-formed /laws/ paths survive. */
export function storedLibraryLinks(v: unknown): JournalLibraryLink[] {
  if (!Array.isArray(v)) return [];
  const out: JournalLibraryLink[] = [];
  for (const x of v.slice(0, ENTRY_LIMITS.linksMax)) {
    const one = libraryLinksFrom([x]);
    if (one.ok && one.value.length === 1) out.push(one.value[0]);
  }
  return out;
}

/** The admin textarea form of stored links. */
export function libraryLinksToText(v: unknown): string {
  return storedLibraryLinks(v).map((l) => `${l.label} | ${l.url}`).join("\n");
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar day as YYYY-MM-DD, else false. */
export function isIsoDay(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const m = ISO_DAY.exec(v);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d && y >= 1900 && y <= 2200;
}

/** An absolute http(s) link without spaces, else null. */
export function cleanSourceUrl(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (!s || s.length > ENTRY_LIMITS.urlMax || /\s/.test(s)) return null;
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:" ? s : null;
  } catch {
    return null;
  }
}

const isBadge = (v: unknown): v is JournalBadge => v === "amended" || v === "imminent_effect";

/** Impact lines from a textarea (one per line) or an array: trimmed, empty dropped. */
export function impactLinesFrom(v: unknown): string[] {
  const raw = Array.isArray(v) ? v : typeof v === "string" ? v.split(/\r?\n/) : [];
  return raw
    .map((x) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim() : ""))
    .filter((x) => x !== "");
}

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * The admin form → a valid entry, or the first problem in plain Arabic.
 * `partial` (an edit): only the fields present are checked and returned.
 */
export function parseEntryInput(body: unknown, partial = false): ParseResult<Partial<JournalEntryInput>> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "بيانات غير صالحة" };
  const b = body as Record<string, unknown>;
  const has = (k: string) => Object.hasOwn(b, k);
  const out: Partial<JournalEntryInput> = {};

  if (!partial || has("title")) {
    const title = typeof b.title === "string" ? b.title.replace(/\s+/g, " ").trim() : "";
    if (title.length < ENTRY_LIMITS.titleMin) return { ok: false, error: "اكتب عنوان الخبر (ثلاثة أحرف على الأقل)" };
    if (title.length > ENTRY_LIMITS.titleMax) return { ok: false, error: `العنوان أطول من ${ENTRY_LIMITS.titleMax} حرف` };
    out.title = title;
  }
  if (!partial || has("published_on")) {
    if (!isIsoDay(b.published_on)) return { ok: false, error: "اختر تاريخ الخبر" };
    out.published_on = b.published_on;
  }
  if (!partial || has("issuing_body")) {
    const body = typeof b.issuing_body === "string" ? b.issuing_body.replace(/\s+/g, " ").trim() : "";
    if (body.length > ENTRY_LIMITS.issuingBodyMax) return { ok: false, error: `اسم الجهة المصدرة أطول من ${ENTRY_LIMITS.issuingBodyMax} حرف` };
    out.issuing_body = body || null;
  }
  if (!partial || has("source_url")) {
    const raw = typeof b.source_url === "string" ? b.source_url.trim() : "";
    if (raw) {
      const url = cleanSourceUrl(raw);
      if (!url) return { ok: false, error: "الرابط يجب أن يبدأ بـ https:// أو http:// وبلا مسافات" };
      out.source_url = url;
    } else {
      out.source_url = null;
    }
  }
  if (!partial || has("impact_lines")) {
    const lines = impactLinesFrom(b.impact_lines);
    if (lines.length > ENTRY_LIMITS.impactLinesMax) return { ok: false, error: `سطور الأثر ${ENTRY_LIMITS.impactLinesMax} على الأكثر` };
    if (lines.some((l) => l.length > ENTRY_LIMITS.impactLineMax)) return { ok: false, error: `كل سطر أثر ${ENTRY_LIMITS.impactLineMax} حرف على الأكثر` };
    out.impact_lines = lines;
  }
  if (!partial || has("badge")) {
    if (b.badge === null || b.badge === undefined || b.badge === "") out.badge = null;
    else if (isBadge(b.badge)) out.badge = b.badge;
    else return { ok: false, error: "الشارة غير معروفة" };
  }
  if (!partial || has("effective_on")) {
    if (b.effective_on === null || b.effective_on === undefined || b.effective_on === "") out.effective_on = null;
    else if (isIsoDay(b.effective_on)) out.effective_on = b.effective_on;
    else return { ok: false, error: "تاريخ النفاذ غير صالح" };
  }
  if (!partial || has("section_code")) {
    if (b.section_code === null || b.section_code === undefined || b.section_code === "") out.section_code = null;
    else if (isSectionCode(b.section_code)) out.section_code = b.section_code;
    else return { ok: false, error: "القسم غير معروف" };
  }
  if (!partial || has("image_path")) {
    const raw = typeof b.image_path === "string" ? b.image_path.trim() : "";
    if (!raw) out.image_path = null;
    else {
      const path = cleanMediaPath(raw);
      if (!path) return { ok: false, error: "مسار الصورة مثل /journal/2026-11/news_x.webp (ملف مرفوع مع الموقع)" };
      out.image_path = path;
    }
  }
  if (!partial || has("library_links")) {
    const links = libraryLinksFrom(b.library_links);
    if (!links.ok) return links;
    out.library_links = links.value;
  }
  if (!partial || has("is_featured")) out.is_featured = b.is_featured === true;
  return { ok: true, value: out };
}

// ── the viewer's view (Q190 ب) ───────────────────────────────────────────────

export type JournalViewer = "visitor" | "subscriber";

export interface PublicJournalEntry {
  id: string;
  title: string;
  publishedOn: string;
  /** Every viewer (owner 11-29): the news picture, a hosted path or null. */
  imagePath: string | null;
  /** Subscriber only. */
  badge?: JournalBadge | null;
  effectiveOn?: string | null;
  impactLines?: string[];
  issuingBody?: string | null;
  sourceUrl?: string | null;
  sectionCode?: string | null;
  libraryLinks?: JournalLibraryLink[];
}

/** Exactly the keys a visitor's entry carries (pinned by journal.test.ts). */
export const VISITOR_ENTRY_KEYS = Object.freeze(["id", "title", "publishedOn", "imagePath"] as const);

/**
 * THE rule: a visitor gets the title, the date and the picture and NOTHING
 * else (the keys are absent, not empty — no impact, no effective date, no
 * badge, no section, no link reaches his browser); a subscriber gets the rest
 * too. Unapproved rows are never shaped — the caller must only pass approved
 * ones, and a draft passed by mistake returns null.
 */
export function shapeEntryForViewer(row: JournalEntryRow, viewer: JournalViewer): PublicJournalEntry | null {
  if (!row || row.status !== "approved") return null;
  const base: PublicJournalEntry = { id: row.id, title: row.title, publishedOn: row.published_on, imagePath: cleanMediaPath(row.image_path) };
  if (viewer !== "subscriber") return base;
  return {
    ...base,
    badge: isBadge(row.badge) ? row.badge : null,
    effectiveOn: row.effective_on ?? null,
    impactLines: Array.isArray(row.impact_lines) ? row.impact_lines.filter((l) => typeof l === "string" && l.trim() !== "") : [],
    issuingBody: row.issuing_body ?? null,
    sourceUrl: cleanSourceUrl(row.source_url),
    sectionCode: isSectionCode(row.section_code) ? row.section_code : null,
    libraryLinks: storedLibraryLinks(row.library_links),
  };
}

/** What a visitor is told is kept for subscribers (page, PDF, /journal). */
export const VISITOR_LOCK_NOTE_AR = "الأثر وتاريخ النفاذ والشارة وروابط المكتبة لمشتركي مكتبة نظامي.";

/** A count in Arabic digits. */
export function toArabicCount(n: number): string {
  return toArabicDigits(n);
}

/** How many news items the page shows large («أبرز العدد», as in the approved mock-up). */
export const FEATURED_COUNT = 3;

/**
 * «أبرز العدد» of an issue: its items marked is_featured, in issue order, at
 * most FEATURED_COUNT; none marked → its first FEATURED_COUNT items.
 */
export function pickFeatured(inIssueOrder: ReadonlyArray<{ id: string; featured: boolean }>): string[] {
  const marked = inIssueOrder.filter((x) => x.featured);
  return (marked.length ? marked : inIssueOrder).slice(0, FEATURED_COUNT).map((x) => x.id);
}

/** «الأربعاء ١٠ نوفمبر ٢٠٢٦ م · ٢٠ جمادى الأولى ١٤٤٨ هـ», or the raw value. */
export function dateAr(iso: string | null | undefined): string {
  if (!iso) return "";
  return describeDateAr(iso.slice(0, 10)) ?? iso;
}

// ── months and issues ────────────────────────────────────────────────────────

const AR_MONTHS = [
  "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
  "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر",
] as const;

const RIYADH_OFFSET_MS = 3 * 60 * 60 * 1000;

/** Today's date in Riyadh (UTC+3, no daylight saving) as YYYY-MM-DD. */
export function riyadhToday(now: Date = new Date()): string {
  return new Date(now.getTime() + RIYADH_OFFSET_MS).toISOString().slice(0, 10);
}

/** The 1st of the month `iso` falls in. */
export function monthStart(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

/** The 1st of the month `delta` months from the month of `iso`. */
export function shiftMonthStart(iso: string, delta: number): string {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7)) - 1 + delta;
  const d = new Date(Date.UTC(y, m, 1));
  return d.toISOString().slice(0, 10);
}

/** The month the issue built today covers: the previous Gregorian month (Riyadh). */
export function issuePeriodFor(now: Date = new Date()): string {
  return shiftMonthStart(monthStart(riyadhToday(now)), -1);
}

/** "YYYY-MM" (the admin's month picker) → the 1st of that month, or null. */
export function periodFromMonthInput(v: unknown): string | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}$/.test(v)) return null;
  const iso = `${v}-01`;
  return isIsoDay(iso) ? iso : null;
}

/** The date stamp of a news card: «١٣» · «نوفمبر» · «٢٠٢٦» (deterministic: no Intl, same on server and browser). */
export function dayStampAr(iso: string): { day: string; month: string; year: string } | null {
  if (!isIsoDay(iso)) return null;
  return { day: toArabicDigits(Number(iso.slice(8, 10))), month: AR_MONTHS[Number(iso.slice(5, 7)) - 1], year: toArabicDigits(iso.slice(0, 4)) };
}

/** «بعد ٢٧ يوماً» / «اليوم» / «حلّ تاريخه» from `today` (Riyadh YYYY-MM-DD) to `iso`; "" when either is unknown. */
export function daysLeftAr(iso: string | null | undefined, today: string): string {
  if (!iso || !isIsoDay(iso) || !isIsoDay(today)) return "";
  const n = Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  if (n > 0) return `بعد ${toArabicDigits(n)} يوماً`;
  return n === 0 ? "اليوم" : "حلّ تاريخه";
}

/** «نوفمبر ٢٠٢٦ م» */
export function periodLabelAr(periodMonth: string): string {
  const y = Number(periodMonth.slice(0, 4));
  const m = Number(periodMonth.slice(5, 7));
  return `${AR_MONTHS[m - 1] ?? ""} ${toArabicDigits(y)} م`;
}

/** «مجلة نظامي التشريعية — عدد نوفمبر ٢٠٢٦ م» */
export function issueTitleAr(periodMonth: string): string {
  return `مجلة نظامي التشريعية — عدد ${periodLabelAr(periodMonth)}`;
}

export type JournalIssueStatus = "draft" | "approved" | "sending" | "sent";

export const ISSUE_STATUS_AR: Readonly<Record<JournalIssueStatus, string>> = Object.freeze({
  draft: "بانتظار الاعتماد",
  approved: "معتمد — لم يُرسل",
  sending: "جارٍ الإرسال",
  sent: "أُرسل",
});

export interface JournalIssueRow {
  id: string;
  period_month: string;
  title: string;
  status: JournalIssueStatus;
  built_at?: string | null;
  approved_at?: string | null;
  sent_at?: string | null;
  send_started_at?: string | null;
  /** 20261220_60 */
  cover_path?: string | null;
  banner_path?: string | null;
  social_path?: string | null;
  open_to_registered_until?: string | null;
}

export const ISSUE_COLUMNS =
  "id, period_month, title, status, built_at, approved_at, approved_by, send_started_at, sent_at, created_at, cover_path, banner_path, social_path, open_to_registered_until";

/** Issues a visitor may open: an admin approved them. */
export function issueIsPublic(issue: Pick<JournalIssueRow, "status"> | null | undefined): boolean {
  return !!issue && (issue.status === "approved" || issue.status === "sending" || issue.status === "sent");
}

/**
 * Owner 11-29: an issue whose open_to_registered_until is still ahead is read
 * in full by every REGISTERED account (a visitor stays a visitor).
 */
export function issueOpenToRegistered(
  issue: Pick<JournalIssueRow, "open_to_registered_until"> | null | undefined,
  now: Date = new Date(),
): boolean {
  const until = issue?.open_to_registered_until;
  if (!until) return false;
  const t = Date.parse(until);
  return Number.isFinite(t) && t > now.getTime();
}

/**
 * THE viewer of one issue (page, PDF, and the /journal items it carries): a
 * subscriber (or admin) stays one; a signed-in account inside the issue's
 * open window reads it as a subscriber; everyone else is a visitor.
 */
export function viewerForIssue(
  base: JournalViewer,
  signedIn: boolean,
  issue: Pick<JournalIssueRow, "open_to_registered_until"> | null | undefined,
  now: Date = new Date(),
): JournalViewer {
  if (base === "subscriber") return "subscriber";
  return signedIn && issueOpenToRegistered(issue, now) ? "subscriber" : "visitor";
}

/** The same instant one calendar month later (31 Jan → 28/29 Feb, never into March). */
export function plusOneMonth(now: Date): Date {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth() + 1;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(now.getUTCDate(), lastDay), now.getUTCHours(), now.getUTCMinutes(), now.getUTCSeconds()));
}

/**
 * Owner 11-29 («العدد الأول … مدة شهر من تاريخ إرساله»): when an issue starts
 * sending, the FIRST issue ever sent (no other issue sending or sent) without
 * a window yet is opened to every registered account for one calendar month.
 * Any other case → null (nothing to stamp; an admin may still set the date).
 */
export function openWindowOnSend(
  issue: Pick<JournalIssueRow, "open_to_registered_until">,
  otherIssuesSentBefore: number,
  now: Date = new Date(),
): string | null {
  if (issue.open_to_registered_until) return null;
  if (otherIssuesSentBefore !== 0) return null;
  return plusOneMonth(now).toISOString();
}

/**
 * The owner's word is ONE month from the sending: an admin may shorten or
 * close the window, never stretch it past one calendar month after the issue
 * started sending. null (closed) is always allowed.
 *
 * l21 (review money L7, re-review N1): an issue not yet sent counts its month
 * from its approval (approved_at), not from today — so the window can never be
 * pushed forward day after day, nor by closing and reopening it. Only a draft
 * (never approved) counts from `now`. Any date inside that month may be saved
 * again (the admin card re-saves the day it shows).
 */
export function openUntilAllowed(
  untilIso: string | null,
  sendStartedAt: string | null | undefined,
  now: Date = new Date(),
  approvedAt: string | null | undefined = null,
): boolean {
  if (untilIso === null) return true;
  const until = Date.parse(untilIso);
  if (!Number.isFinite(until)) return false;
  const startMs = sendStartedAt ? Date.parse(sendStartedAt) : NaN;
  const approvedMs = approvedAt ? Date.parse(approvedAt) : NaN;
  const base = Number.isFinite(startMs) ? new Date(startMs) : Number.isFinite(approvedMs) ? new Date(approvedMs) : now;
  return until <= plusOneMonth(base).getTime() + 86_400_000;
}

/** The admin's date picker (YYYY-MM-DD) → the end of that Riyadh day as ISO, "" → null, else undefined (invalid). */
export function openUntilFromInput(v: unknown): string | null | undefined {
  if (v === null || v === "") return null;
  if (!isIsoDay(v)) return undefined;
  return new Date(`${v}T23:59:59+03:00`).toISOString();
}

/**
 * Which approved entries a new issue for `periodMonth` takes: approved, not
 * yet in any issue, dated before the 1st of the following month — so an item
 * approved late for an earlier month is carried by the next issue instead of
 * being lost. Oldest first.
 */
export function entriesForIssue<T extends Pick<JournalEntryRow, "id" | "status" | "published_on">>(
  rows: readonly T[],
  periodMonth: string,
  alreadyInIssue: ReadonlySet<string>,
): T[] {
  const end = shiftMonthStart(periodMonth, 1);
  return rows
    .filter((r) => r.status === "approved" && !alreadyInIssue.has(r.id) && isIsoDay(r.published_on) && r.published_on < end)
    .sort((a, b) => (a.published_on === b.published_on ? a.id.localeCompare(b.id) : a.published_on.localeCompare(b.published_on)));
}

// ── PDF availability ─────────────────────────────────────────────────────────

/** True when the server has a headless Chromium to print the issue (env CHROMIUM_PATH). */
export function pdfConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return (env.CHROMIUM_PATH ?? "").trim() !== "";
}

/** Site paths of an issue: the print page (always) and the PDF (when configured). */
export function issuePaths(issueId: string): { page: string; pdf: string } {
  const id = encodeURIComponent(issueId);
  return { page: `/journal/issues/${id}`, pdf: `/api/v1/journal/issues/${id}/pdf` };
}
