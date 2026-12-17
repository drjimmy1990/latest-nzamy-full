/**
 * journalRender.ts — the issue as a print-ready HTML page (also the PDF's
 * source) and the issue e-mail (owner Q192/Q193, batch l13). Server side:
 * it imports the shared e-mail template, so client pages import ./journal.ts
 * instead. Relative imports only, for `node --test`.
 */
import { toArabicDigits } from "../services/hijri.ts";
import { escapeHtml, renderEmailAr, type EmailTemplateInput } from "../email/sendEmail.ts";
import {
  JOURNAL_BADGES,
  VISITOR_LOCK_NOTE_AR,
  cleanMediaPath,
  cleanSourceUrl,
  dateAr,
  periodLabelAr,
  sectionLabel,
  storedLibraryLinks,
  type JournalViewer,
  type PublicJournalEntry,
} from "./journal.ts";
import { itemsCountAr, riyadhDateTimeAr } from "./journalAuto.ts";
import { BASE_URL, DEFAULT_OG, DEFAULT_OG_SIZE, SITE_NAME } from "../seo.ts";

// ── the issue as a print-ready page (also the PDF's source) ─────────────────

export interface IssueHtmlInput {
  title: string;
  periodMonth: string;
  entries: readonly PublicJournalEntry[];
  viewer: JournalViewer;
  /** The PDF link, when the server can make one. */
  pdfHref?: string | null;
  /** True for the PDF render itself (no "save" hint). */
  forPdf?: boolean;
  /** An admin preview of an issue not yet approved. */
  preview?: boolean;
  /** l21: the issue's cover (a hosted /journal/… path), printed first. */
  coverPath?: string | null;
  /**
   * l21: a hosted picture path → the address to print. The page uses the
   * path itself (same origin); the PDF passes data: URIs (journalMedia.ts),
   * because its browser refuses every network request. null → no picture.
   */
  mediaSrc?: (path: string) => string | null;
  /** l21: a /laws/… path → the link to print (absolute in the PDF). */
  siteHref?: (path: string) => string;
  /** L-02: the page's link-preview tags (og:*, twitter:*) — the page route only, never the PDF. */
  share?: IssueShare | null;
}

/** What a shared link to an issue shows (L-02, owner package 12-10). */
export interface IssueShare {
  /** the page's own absolute address */
  url: string;
  description: string;
  /** absolute; the size only when it is known (the site's default picture) */
  image: { url: string; width?: number; height?: number };
}

/**
 * The share tags of an issue's page: its own address, a line built from the
 * period only (no item field), and its share card (social_path, a hosted
 * /journal/… picture) — else the site's picture at its known size.
 */
export function issueShare(issue: { id: string; period_month: string; social_path?: string | null }): IssueShare {
  const social = cleanMediaPath(issue.social_path);
  return {
    url: `${BASE_URL}/journal/issues/${encodeURIComponent(issue.id)}`,
    description: `العدد الشهري — ${periodLabelAr(issue.period_month)} — من المجلة التشريعية في منصة نظامي.`,
    image: social ? { url: `${BASE_URL}${social}` } : { url: DEFAULT_OG, ...DEFAULT_OG_SIZE },
  };
}

/** og:* and twitter:* <meta> tags, every value escaped. */
function shareTagsHtml(title: string, share: IssueShare): string {
  const e = escapeHtml;
  const og = (k: string, v: string | number) => `<meta property="og:${k}" content="${e(v)}">`;
  const tw = (k: string, v: string) => `<meta name="twitter:${k}" content="${e(v)}">`;
  return [
    og("type", "article"),
    og("site_name", SITE_NAME),
    og("locale", "ar_SA"),
    og("title", title),
    og("description", share.description),
    og("url", share.url),
    og("image", share.image.url),
    ...(share.image.width && share.image.height ? [og("image:width", share.image.width), og("image:height", share.image.height)] : []),
    tw("card", "summary_large_image"),
    tw("title", title),
    tw("description", share.description),
    tw("image", share.image.url),
  ].join("");
}

/**
 * A standalone RTL page (A4 print CSS, system fonts, no script): every value
 * is escaped, a link is printed only when it is http(s) or a /laws/ site
 * path, a picture only when it is a hosted /journal/… file. The visitor
 * version carries titles, dates and pictures only, because it is built from
 * shapeEntryForViewer() output.
 */
export function renderIssueHtml(input: IssueHtmlInput): string {
  const e = escapeHtml;
  const src = (path: string | null | undefined): string | null => {
    const clean = cleanMediaPath(path);
    if (!clean) return null;
    return input.mediaSrc ? input.mediaSrc(clean) : clean;
  };
  const href = (path: string) => (input.siteHref ? input.siteHref(path) : path);
  const items = input.entries
    .map((it) => {
      const lines: string[] = [];
      const pic = src(it.imagePath);
      if (pic) lines.push(`<img class="pic" src="${e(pic)}" alt="">`);
      lines.push(`<h2>${e(it.title)}</h2>`);
      lines.push(`<p class="meta">تاريخ الخبر: ${e(dateAr(it.publishedOn))}</p>`);
      if (input.viewer === "subscriber") {
        const section = sectionLabel(it.sectionCode);
        if (section) lines.push(`<p class="meta">القسم: ${e(section)}</p>`);
        if (it.badge && JOURNAL_BADGES[it.badge]) lines.push(`<p class="badge">${e(JOURNAL_BADGES[it.badge])}</p>`);
        if (it.issuingBody) lines.push(`<p class="meta">الجهة المصدرة: ${e(it.issuingBody)}</p>`);
        if (it.effectiveOn) lines.push(`<p class="meta">تاريخ النفاذ: ${e(dateAr(it.effectiveOn))}</p>`);
        if (it.impactLines && it.impactLines.length) {
          lines.push(`<p class="meta"><strong>الأثر:</strong></p><ul>${it.impactLines.map((l) => `<li>${e(l)}</li>`).join("")}</ul>`);
        }
        const links = storedLibraryLinks(it.libraryLinks);
        if (links.length) {
          const laws = links.filter((l) => !l.article).map((l) => `<a href="${e(href(l.url))}">على نظامي: ${e(l.label)}</a>`);
          const arts = links.filter((l) => l.article).map((l) => `<a class="chip" href="${e(href(l.url))}">${e(l.label)}</a>`);
          lines.push(`<p class="meta links">${[...laws, ...arts].join(" ")}</p>`);
        }
        const url = cleanSourceUrl(it.sourceUrl);
        if (url) lines.push(`<p class="meta">المصدر الرسمي: <a href="${e(url)}">${e(url)}</a></p>`);
      }
      return `<article>${lines.join("")}</article>`;
    })
    .join("");

  const notes: string[] = [];
  if (input.preview) notes.push(`<p class="note">معاينة للمسؤول: هذا العدد لم يُعتمد بعد ولا يراه غيرك.</p>`);
  if (input.viewer === "visitor") {
    notes.push(`<p class="note">${e(VISITOR_LOCK_NOTE_AR)}</p>`);
  }
  if (!input.forPdf) {
    notes.push(
      input.pdfHref
        ? `<p class="note screen-only"><a href="${e(input.pdfHref)}">تنزيل العدد بصيغة PDF</a> — أو احفظه من أمر الطباعة في متصفحك.</p>`
        : `<p class="note screen-only">لحفظ العدد بصيغة PDF استخدم أمر الطباعة في متصفحك واختر «حفظ بصيغة PDF».</p>`,
    );
  }

  // Owner addendum of 7 Dec, confirmed in v9 (16 Dec 2026, OWN15-07 ج): the page had no way back to
  // the journal. Links only (the page runs no script); off the paper, and never in the PDF.
  const bar = input.forPdf
    ? ""
    : `<nav class="bar screen-only" aria-label="شريط المجلة"><a href="/journal">العودة إلى المجلة التشريعية</a>` +
      (input.pdfHref ? `<a class="btn" href="${e(input.pdfHref)}">تنزيل PDF</a>` : "") +
      `</nav>`;
  const cover = src(input.coverPath);
  const body = input.entries.length ? items : `<p>لا توجد أخبار في هذا العدد.</p>`;
  return (
    `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="robots" content="noindex">` +
    (input.share && !input.forPdf ? shareTagsHtml(input.title, input.share) : "") +
    `<title>${e(input.title)}</title><style>` +
    `@page{size:A4;margin:18mm 16mm}` +
    `body{font-family:Tahoma,"Segoe UI","Noto Naskh Arabic","Noto Sans Arabic",Arial,sans-serif;color:#111;background:#fff;margin:0;padding:24px;line-height:1.8}` +
    `main{max-width:760px;margin:0 auto}` +
    `.cover{display:block;width:100%;max-width:520px;margin:0 auto 18px;border:1px solid #ccc;break-after:page}` +
    `header{border-bottom:2px solid #0B3D2E;padding-bottom:10px;margin-bottom:18px}` +
    `h1{font-size:24px;margin:0 0 4px;color:#0B3D2E}` +
    `.period{color:#333;margin:0}` +
    `article{border-bottom:1px solid #ccc;padding:12px 0;break-inside:avoid}` +
    `.pic{display:block;width:100%;max-height:300px;object-fit:cover;border-radius:6px;margin:0 0 8px}` +
    `h2{font-size:18px;margin:0 0 4px}` +
    `.meta{margin:2px 0;color:#222;font-size:14px}` +
    `.links a{margin-inline-end:10px}` +
    `.chip{display:inline-block;border:1px solid #C8A762;border-radius:999px;padding:0 8px;text-decoration:none}` +
    `.badge{display:inline-block;border:1px solid #C8A762;background:#0B3D2E;color:#f0dcab;border-radius:4px;padding:0 8px;margin:4px 0;font-size:13px}` +
    `ul{margin:4px 0 4px 0;padding-right:20px}` +
    `.note{font-size:13px;color:#333}` +
    `a{color:#7D5F1C}` +
    `.bar{position:sticky;top:0;z-index:1;display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 18px;padding:8px 14px;border-radius:12px;background:#0B3D2E}` +
    `.bar a{color:#F6F7F5;font-size:14px;font-weight:700;line-height:28px;text-decoration:none}.bar a:hover{text-decoration:underline}` +
    `.bar .btn{border:1px solid #C8A762;border-radius:999px;padding:0 14px;color:#f0dcab}` +
    `@media print{body{padding:0}.screen-only{display:none}}` +
    `</style></head><body><main>` +
    bar +
    (cover ? `<img class="cover" src="${e(cover)}" alt="غلاف العدد">` : "") +
    `<header><h1>${e(input.title)}</h1><p class="period">العدد الشهري — ${e(periodLabelAr(input.periodMonth))}</p></header>` +
    notes.join("") +
    body +
    `<footer><p class="note">منصة نظامي — المجلة التشريعية.</p></footer>` +
    `</main></body></html>`
  );
}

// ── the issue e-mail ─────────────────────────────────────────────────────────

/** At most this many titles are listed in the e-mail; the rest are counted. */
export const EMAIL_TITLES_MAX = 25;

export const NEWSLETTER_FOOTER_AR: readonly string[] = [
  "وصلتك هذه الرسالة لأنك فعّلت «النشرة الإخبارية» في إعدادات حسابك على منصة نظامي.",
  "لإيقافها: الإعدادات ← الخصوصية ← النشرة الإخبارية.",
];

export interface IssueEmailInput {
  title: string;
  periodMonth: string;
  /** The visitor view: titles and dates. */
  entries: readonly Pick<PublicJournalEntry, "title" | "publishedOn">[];
  /** Absolute link to the issue page (null without NEXT_PUBLIC_SITE_URL). */
  pageHref: string | null;
  /** Absolute link to the PDF, only when the server can make one. */
  pdfHref: string | null;
}

/** The one message every recipient gets (no per-recipient data inside). */
export function issueEmailMessage(input: IssueEmailInput): { subject: string; html: string; text: string } {
  const listed = input.entries.slice(0, EMAIL_TITLES_MAX);
  const more = input.entries.length - listed.length;
  const paragraphs = [
    `صدر عدد ${periodLabelAr(input.periodMonth)} من مجلة نظامي التشريعية، وفيه ${toArabicDigits(input.entries.length)} من الأخبار التشريعية.`,
    "يرى المشتركون في مكتبة نظامي مع كل خبر شارته وتاريخ نفاذه وأثره عند فتح العدد في المنصة.",
  ];
  if (more > 0) paragraphs.push(`وأخبار أخرى عددها ${toArabicDigits(more)} في العدد نفسه.`);
  if (input.pdfHref && input.pageHref) paragraphs.push(`لقراءة العدد في المتصفح: ${input.pageHref}`);
  const template: EmailTemplateInput = {
    heading: input.title,
    paragraphs,
    details: listed.map((it) => [it.title, dateAr(it.publishedOn)] as const),
    action: input.pdfHref
      ? { label: "تنزيل العدد (PDF)", href: input.pdfHref }
      : input.pageHref
        ? { label: "قراءة العدد", href: input.pageHref }
        : null,
    footer: NEWSLETTER_FOOTER_AR,
  };
  const { html, text } = renderEmailAr(template);
  return { subject: input.title, html, text };
}

/** The e-mail's idempotency key for one recipient (Resend header / SMTP Message-ID seed). */
export function issueEmailKey(issueId: string, userId: string): string {
  return `journal-issue:${issueId}:${userId}`;
}

// ── l23: the automatic issue's preview e-mail to the super admins ───────────

export interface AutoPreviewEmailInput {
  title: string;
  periodMonth: string;
  /** How many news items the built issue carries. */
  entries: number;
  /** Absolute link to the issue page (the admin preview of the draft), or null. */
  previewHref: string | null;
  /** Absolute link to /dashboard/admin/journal (the veto button), or null. */
  adminHref: string | null;
  /** When the issue is approved and sent unless an admin stops it. */
  autoPublishAt: Date;
}

/**
 * The preview the super admins get when the build step built a month's issue
 * (owner 1-Dec §٢ ENH-17): the preview link, the number of items, and when it
 * is published and sent unless stopped — with the admin journal page, where
 * «إيقاف النشر التلقائي لهذا العدد» is. Same text for every recipient.
 */
export function autoPreviewEmail(input: AutoPreviewEmailInput): { subject: string; html: string; text: string } {
  const when = riyadhDateTimeAr(input.autoPublishAt);
  const template: EmailTemplateInput = {
    heading: `عدد ${periodLabelAr(input.periodMonth)} من المجلة التشريعية جاهز للمعاينة`,
    paragraphs: [
      `بُني عدد ${periodLabelAr(input.periodMonth)} من المجلة التشريعية تلقائياً من أخبار الشهر المعتمدة، وفيه ${itemsCountAr(input.entries)}.`,
      `سيُنشر العدد ويُرسل تلقائياً يوم ${when}، ما لم توقفه.`,
      "لإيقافه افتح صفحة المجلة في لوحة الإدارة واضغط «إيقاف النشر التلقائي لهذا العدد». ويمكنك إلغاء الإيقاف متى شئت، أو اعتماد العدد وإرساله بنفسك.",
    ],
    details: [
      ["العدد", input.title],
      ["عدد الأخبار", toArabicDigits(input.entries)],
      ["موعد النشر والإرسال", when],
    ],
    action: input.previewHref ? { label: "معاينة العدد", href: input.previewHref } : null,
    secondaryAction: input.adminHref ? { label: "صفحة المجلة — إيقاف النشر التلقائي لهذا العدد", href: input.adminHref } : null,
    footer: ["وصلتك هذه الرسالة لأنك مشرف رئيسي على منصة نظامي."],
  };
  const { html, text } = renderEmailAr(template);
  return { subject: `معاينة عدد ${periodLabelAr(input.periodMonth)} من المجلة التشريعية — يُنشر تلقائياً ما لم توقفه`, html, text };
}

/** The preview e-mail's idempotency key for one recipient. */
export function autoPreviewEmailKey(issueId: string, userId: string): string {
  return `journal-preview:${issueId}:${userId}`;
}

// ── the journal gate's alert (batch l26) ────────────────────────────────────

export interface GateAlertItem {
  title: string;
  /** Why it was held, in plain Arabic (gateReasonAr). */
  reasonAr: string;
}

/** At most this many items are named in the e-mail; the rest are counted. */
export const GATE_ALERT_LIST_MAX = 10;

/**
 * The sweep's one alert to the super admins when it held news items from the
 * owner's agent (owner 4-Dec: «يُحجز المشبوه أو الناقص للمراجعة مع تنبيه
 * الإدارة»): how many, why, and the journal page. Same text for everyone.
 */
export function gateAlertEmail(input: { held: readonly GateAlertItem[]; errored: number; adminHref: string | null }): { subject: string; html: string; text: string } {
  const n = input.held.length;
  const listed = input.held.slice(0, GATE_ALERT_LIST_MAX);
  const paragraphs = [
    `حُجز ${itemsCountAr(n)} من أخبار وكيل المجلة للمراجعة ولم يُنشر تلقائياً، لأنه لم يجتز فحوص الاعتماد الآلي.`,
    "يبقى كل خبر محجوز مسودة لا تظهر لأحد حتى تعتمده أو تعدّله أو تحذفه من صفحة المجلة، أو يرفعه الوكيل مصحّحاً فيُفحص من جديد.",
  ];
  if (input.errored > 0) {
    paragraphs.push(`منها ${itemsCountAr(input.errored)} حُجز لأن الفحص الآلي تعذّر هذه المرة، لا لعيب ظاهر في نصه.`);
  }
  if (n > listed.length) paragraphs.push(`وفي صفحة المجلة ${itemsCountAr(n - listed.length)} غير ما في القائمة.`);
  const template: EmailTemplateInput = {
    heading: "أخبار من وكيل المجلة محجوزة للمراجعة",
    paragraphs,
    details: listed.map((h) => [h.title, h.reasonAr] as const),
    action: input.adminHref ? { label: "صفحة المجلة", href: input.adminHref } : null,
    footer: ["وصلتك هذه الرسالة لأنك مشرف رئيسي على منصة نظامي."],
  };
  const { html, text } = renderEmailAr(template);
  return { subject: `المجلة التشريعية: ${itemsCountAr(n)} محجوز للمراجعة`, html, text };
}

/** The bell notice of the same alert. */
export function gateAlertBell(held: number): { title: string; body: string } {
  return {
    title: `المجلة التشريعية: ${itemsCountAr(held)} محجوز للمراجعة`,
    body: "لم يجتز فحوص الاعتماد الآلي فبقي مسودة. راجعه في صفحة المجلة.",
  };
}

/** The alert e-mail's idempotency key: one per admin per sweep. */
export function gateAlertEmailKey(sweepIso: string, userId: string): string {
  return `journal-gate:${sweepIso}:${userId}`;
}
