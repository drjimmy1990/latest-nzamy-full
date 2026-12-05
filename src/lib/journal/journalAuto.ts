/**
 * journalAuto.ts — «المجلة التشريعية» published with no monthly manual step
 * (batch l23, owner 1-Dec-2026 §٢ ENH-17: «بناء العدد يوم ٢٨ وإرسال معاينة
 * وإشعار فيتو 48h للمالك ← اعتماد ونشر وإرسال PDF تلقائياً يوم ١ ما لم
 * يوقفه المالك»).
 *
 * Pure and CLIENT-SAFE (relative import of ./journal.ts only): the schedule,
 * the decisions of the two steps, and the admin page's wording. The database
 * side is journalAutoServer.ts; the draft-approval plan journalAutoApprove.ts.
 *
 *   BUILD    on the build day of a month at AUTO_HOUR_RIYADH (the 28th; the
 *            27th in a 28-day February, so the 48 hours still end on the 1st):
 *            the month's clean drafts are approved by the system, the issue
 *            of that month is built as a DRAFT, and the super admins get a
 *            preview e-mail. The 48-hour clock starts only when at least one
 *            of those e-mails was accepted (preview_sent_at).
 *   PUBLISH  at auto_publish_at = the later of the 1st of the next month at
 *            AUTO_HOUR_RIYADH and preview_sent_at + 48 h: the draft issue is
 *            approved by the system and sent by the existing send path —
 *            unless an admin pressed «إيقاف النشر التلقائي لهذا العدد»
 *            (vetoed_at). The database refuses a system approval that is
 *            early, vetoed or never previewed (20261223_20 trigger).
 *   CATCH-UP A missed build day is built on the next run of the same month,
 *            or of the following month (the previous month's issue while the
 *            new build day has not come). Every step decides by the Riyadh
 *            clock, so calling it hourly or daily is the same.
 *   NOVEMBER AUTO_FIRST_PERIOD: the automation never touches an issue before
 *            December 2026 — November 2026 is published by hand now (owner
 *            1-Dec «شغّلها»).
 */
import { toArabicDigits } from "../services/hijri.ts";
import {
  dateAr,
  monthStart,
  periodLabelAr,
  riyadhToday,
  shiftMonthStart,
  toArabicCount,
  type JournalIssueStatus,
} from "./journal.ts";

/** The feature flag (src/lib/featureFlags/featureFlags.ts), default ON. */
export const JOURNAL_AUTO_FLAG = "journal_auto_publish" as const;

/** The first month the automation handles (November 2026 is published by hand). */
export const AUTO_FIRST_PERIOD = "2026-12-01";

/** The Riyadh hour of the build/preview step and of the publication. */
export const AUTO_HOUR_RIYADH = 9;

/** The build day, unless the month is too short to keep 48 hours before the 1st. */
export const AUTO_BUILD_DAY = 28;

/** The owner's veto window: at least 48 hours between the preview and the publication. */
export const VETO_WINDOW_MS = 48 * 60 * 60 * 1000;

/**
 * A preview claim (preview_sent_at set) that no accepted e-mail confirmed
 * (auto_publish_at still null) — the run died between the claim and the
 * e-mails — is claimed again after this long. Until auto_publish_at is set
 * nothing can be published (the database refuses it too).
 */
export const PREVIEW_CLAIM_STALE_MS = 30 * 60 * 1000;

/** How long after the build moment a missing preview is still "the next run", before the admin page warns. */
export const PREVIEW_LATE_MS = 2 * 60 * 60 * 1000;

/** The automation columns of journal_issues (20261223_20) — read apart from ISSUE_COLUMNS. */
export const AUTO_COLUMNS = "id, period_month, status, approved_by, preview_sent_at, auto_publish_at, vetoed_at, vetoed_by";

export interface AutoIssueRow {
  id: string;
  period_month: string;
  status: JournalIssueStatus;
  approved_by?: string | null;
  preview_sent_at: string | null;
  auto_publish_at: string | null;
  vetoed_at: string | null;
  vetoed_by?: string | null;
}

// ── the schedule ────────────────────────────────────────────────────────────

const pad2 = (n: number) => String(n).padStart(2, "0");

/** The number of days of the month whose 1st is `period` (YYYY-MM-01). */
export function daysInMonth(period: string): number {
  const y = Number(period.slice(0, 4));
  const m = Number(period.slice(5, 7));
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** The build day of the month: the 28th, or the day before the last (27 Feb in a common year). */
export function buildDayOf(period: string): number {
  return Math.min(AUTO_BUILD_DAY, daysInMonth(period) - 1);
}

/** `isoDay` (YYYY-MM-DD) at `hour`:00 in Riyadh (UTC+3, no daylight saving). */
export function riyadhInstant(isoDay: string, hour: number = AUTO_HOUR_RIYADH): Date {
  return new Date(`${isoDay}T${pad2(hour)}:00:00+03:00`);
}

/** When the issue of `period` is built and previewed. */
export function buildMomentFor(period: string): Date {
  return riyadhInstant(`${period.slice(0, 7)}-${pad2(buildDayOf(period))}`);
}

/** The 1st of the following month at AUTO_HOUR_RIYADH — the owner's «يوم ١». */
export function publishMomentFor(period: string): Date {
  return riyadhInstant(shiftMonthStart(period, 1));
}

/**
 * The month the build step works on now: this month once its build moment
 * has come, else the previous month (catch-up of a missed build day).
 */
export function autoTargetPeriod(now: Date = new Date()): string {
  const current = monthStart(riyadhToday(now));
  return now.getTime() >= buildMomentFor(current).getTime() ? current : shiftMonthStart(current, -1);
}

/** auto_publish_at: the 1st at AUTO_HOUR_RIYADH, never less than 48 h after the preview. */
export function autoPublishAtFor(period: string, previewSentAt: Date): Date {
  const earliest = previewSentAt.getTime() + VETO_WINDOW_MS;
  return new Date(Math.max(publishMomentFor(period).getTime(), earliest));
}

/**
 * The months whose drafts the build step of `period` approves: the month
 * itself and the month before (its late news, uploaded after that month's
 * build — the issue of `period` carries them, entriesForIssue), never a month
 * before AUTO_FIRST_PERIOD (November's drafts stay the operator's).
 */
export function autoApproveMonths(period: string): string[] {
  return [shiftMonthStart(period, -1), period].filter((m) => m >= AUTO_FIRST_PERIOD);
}

// ── the two steps' decisions ────────────────────────────────────────────────

export type BuildDecision =
  | { act: true; staleClaim: string | null }
  | { act: false; reason: "before_automation" | "not_draft" | "vetoed" | "preview_sent" | "preview_in_progress" };

/**
 * Whether the build step builds and previews the issue of `period` (issue:
 * its row, or null when none). A claim no e-mail confirmed (preview_sent_at
 * without auto_publish_at) is taken again once it is PREVIEW_CLAIM_STALE_MS
 * old (staleClaim: the value to compare-and-swap).
 */
export function planAutoBuild(period: string, issue: AutoIssueRow | null, now: Date = new Date()): BuildDecision {
  if (period < AUTO_FIRST_PERIOD) return { act: false, reason: "before_automation" };
  if (!issue) return { act: true, staleClaim: null };
  if (issue.status !== "draft") return { act: false, reason: "not_draft" };
  if (issue.vetoed_at) return { act: false, reason: "vetoed" };
  if (issue.preview_sent_at) {
    if (issue.auto_publish_at) return { act: false, reason: "preview_sent" };
    const at = Date.parse(issue.preview_sent_at);
    if (Number.isFinite(at) && now.getTime() - at < PREVIEW_CLAIM_STALE_MS) return { act: false, reason: "preview_in_progress" };
    return { act: true, staleClaim: issue.preview_sent_at };
  }
  return { act: true, staleClaim: null };
}

export type PublishDecision =
  | { due: true }
  | { due: false; reason: "before_automation" | "not_draft" | "vetoed" | "no_preview" | "not_yet" };

/**
 * Whether the publish step approves `issue` now: a draft of an automated
 * month, previewed, not vetoed, its auto_publish_at reached AND 48 hours
 * since the preview (both checked: a hand-edited auto_publish_at cannot
 * shorten the owner's window).
 */
export function planAutoPublish(issue: AutoIssueRow, now: Date = new Date()): PublishDecision {
  if (issue.period_month < AUTO_FIRST_PERIOD) return { due: false, reason: "before_automation" };
  if (issue.status !== "draft") return { due: false, reason: "not_draft" };
  if (issue.vetoed_at) return { due: false, reason: "vetoed" };
  const preview = issue.preview_sent_at ? Date.parse(issue.preview_sent_at) : NaN;
  const at = issue.auto_publish_at ? Date.parse(issue.auto_publish_at) : NaN;
  if (!Number.isFinite(preview) || !Number.isFinite(at)) return { due: false, reason: "no_preview" };
  const t = now.getTime();
  if (t < at || t < preview + VETO_WINDOW_MS) return { due: false, reason: "not_yet" };
  return { due: true };
}

// ── wording (e-mail and admin page) ─────────────────────────────────────────

/** «٩:٠٠ صباحاً» / «٣:٣٠ مساءً» — the Riyadh clock time of `d`. */
export function riyadhClockAr(d: Date): string {
  const r = new Date(d.getTime() + 3 * 60 * 60 * 1000);
  const h = r.getUTCHours();
  const m = r.getUTCMinutes();
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${toArabicDigits(h12)}:${toArabicDigits(pad2(m))} ${h < 12 ? "صباحاً" : "مساءً"}`;
}

/** «الجمعة ١ يناير ٢٠٢٧ م · … هـ، الساعة ٩:٠٠ صباحاً بتوقيت الرياض», or "" for a bad value. */
export function riyadhDateTimeAr(iso: string | Date | null | undefined): string {
  if (!iso) return "";
  const d = iso instanceof Date ? iso : new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  return `${dateAr(riyadhToday(d))}، الساعة ${riyadhClockAr(d)} بتوقيت الرياض`;
}

export type AutoTone = "ok" | "warn" | "muted";

/**
 * The automation line under an issue on /dashboard/admin/journal, or null
 * when the automation has nothing to do with it (November, or an issue an
 * admin approved by hand).
 */
export function autoStateAr(
  issue: AutoIssueRow,
  opts: { enabled: boolean; now?: Date },
): { tone: AutoTone; text: string } | null {
  if (issue.period_month < AUTO_FIRST_PERIOD) return null;
  const now = opts.now ?? new Date();
  if (issue.status !== "draft") {
    if (!issue.approved_by && issue.preview_sent_at) {
      return { tone: "ok", text: `اعتُمد العدد ونُشر تلقائياً بعد المعاينة (أُرسلت المعاينة ${riyadhDateTimeAr(issue.preview_sent_at)}).` };
    }
    return null;
  }
  if (issue.vetoed_at) {
    return {
      tone: "warn",
      text: `النشر التلقائي موقوف لهذا العدد منذ ${riyadhDateTimeAr(issue.vetoed_at)}. تستطيع اعتماده وإرساله بنفسك من هنا، أو إلغاء الإيقاف ليعود إلى موعده.`,
    };
  }
  if (!opts.enabled) {
    return { tone: "muted", text: "النشر التلقائي متوقف من «مفاتيح الميزات»، فتعتمد هذا العدد وترسله بنفسك." };
  }
  if (issue.preview_sent_at && issue.auto_publish_at) {
    const at = Date.parse(issue.auto_publish_at);
    if (Number.isFinite(at) && now.getTime() < at) {
      return {
        tone: "ok",
        text: `أُرسلت المعاينة ${riyadhDateTimeAr(issue.preview_sent_at)}. سيُنشر العدد ويُرسل تلقائياً ${riyadhDateTimeAr(issue.auto_publish_at)} ما لم توقفه.`,
      };
    }
    return { tone: "ok", text: `حلّ موعد النشر التلقائي (${riyadhDateTimeAr(issue.auto_publish_at)})، فيُنشر العدد ويُرسل في التشغيل التالي.` };
  }
  if (issue.preview_sent_at) {
    return { tone: "muted", text: "تُرسل معاينة العدد الآن، ويُحدَّد موعد نشره بعد وصولها إلى بريد مشرف رئيسي واحد على الأقل." };
  }
  const build = buildMomentFor(issue.period_month);
  if (now.getTime() < build.getTime()) {
    return {
      tone: "muted",
      text: `يُبنى العدد وتُرسل معاينته للمشرفين الرئيسيين تلقائياً ${riyadhDateTimeAr(build)} من أخبار الشهر: ما اجتاز الفحص الآلي أو اعتمده مشرف ولم يُعِده مشرف إلى مسودة، ثم يُنشر بعد ٤٨ ساعة على الأقل ما لم توقفه. أما المسودات المكتوبة هنا والموقوفة والمُعادة إلى مسودة فتنتظر اعتماد مشرف قبل ذلك، وإلا لم تدخل العدد.`,
    };
  }
  if (now.getTime() < build.getTime() + PREVIEW_LATE_MS) {
    return {
      tone: "muted",
      text: "يُبنى العدد وتُرسل معاينته في التشغيل التالي من أخبار الشهر: ما اجتاز الفحص الآلي أو اعتمده مشرف ولم يُعِده مشرف إلى مسودة، ثم يُنشر بعد ٤٨ ساعة على الأقل ما لم توقفه. أما المسودات المكتوبة هنا والموقوفة والمُعادة إلى مسودة فتنتظر اعتماد مشرف قبل ذلك، وإلا لم تدخل العدد.",
    };
  }
  return {
    tone: "warn",
    text: "حلّ موعد بناء العدد ولم تصل معاينته بعد، فلن يُنشر تلقائياً حتى تصل. يُعاد المحاولة كل ساعة. تأكّد أن البريد مُعدّ على الخادم، وأن لمشرف رئيسي بريداً مسجّلاً، وأن في الشهر أخباراً يُبنى منها العدد: ما اجتاز الفحص الآلي أو اعتمده مشرف ولم يُعِده مشرف إلى مسودة. أما المسودات المكتوبة هنا والموقوفة والمُعادة إلى مسودة فتنتظر اعتماد مشرف.",
  };
}

/** The month whose build moment comes next (never before AUTO_FIRST_PERIOD). */
export function nextBuildPeriod(now: Date = new Date()): string {
  const current = monthStart(riyadhToday(now));
  const p = now.getTime() >= buildMomentFor(current).getTime() ? shiftMonthStart(current, 1) : current;
  return p < AUTO_FIRST_PERIOD ? AUTO_FIRST_PERIOD : p;
}

/** The status card's line: what the automation does next (switch on). */
export function autoScheduleAr(now: Date = new Date()): string {
  const p = nextBuildPeriod(now);
  return `النشر التلقائي مفعّل: يُبنى عدد ${periodLabelAr(p)} وتُرسل معاينته للمشرفين الرئيسيين ${riyadhDateTimeAr(buildMomentFor(p))}، ثم يُنشر ويُرسل ${riyadhDateTimeAr(publishMomentFor(p))} ما لم توقفه.`;
}

/** «خبر واحد» / «خبران» / «٥ أخبار» / «١٢ خبراً» */
export function itemsCountAr(n: number): string {
  if (n === 1) return "خبر واحد";
  if (n === 2) return "خبران";
  return `${toArabicCount(n)} ${n >= 3 && n <= 10 ? "أخبار" : "خبراً"}`;
}
