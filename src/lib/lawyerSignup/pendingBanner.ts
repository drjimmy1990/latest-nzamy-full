/**
 * pendingBanner.ts — the strip at the top of /dashboard/lawyer while the
 * lawyer's licence is not verified (batch l24 «licence», owner item ١٣ §2).
 * Pure (relative imports only), so `node --test` loads it. The read is
 * GET /api/v1/lawyer/signup-verification/status (read-only; it never runs
 * the decision — that is the verify page's GET).
 *
 * The stage, from what is STORED (lawyer_profiles.verification_status, the
 * last recorded decision, whether a licence photo exists):
 *   verified            → nothing;
 *   profile unread      → «تعذّر التحقق من حالة التوثيق الآن» + «أعد المحاولة»
 *                         (B-08: a failed read is never «no photo»);
 *   rejected            → «لم يُعتمد توثيق ترخيصك» + contact (not the verify
 *                         page: it would show a held card, not a refusal);
 *   suspended           → «حسابك موقوف» + contact;
 *   decision unread     → «تعذّر التحقق …» (as the profile unread);
 *   decision «review»   → «قيد المراجعة» (the same title as the waiting card);
 *   no licence photo    → «بانتظار رفع صورة الترخيص»;
 *   otherwise           → «بقيت خطوة لإكمال التوثيق».
 *
 * The «until verified» sentence names ONLY what the code holds back, checked
 * l24 against the database functions:
 *   - LAWYER30 — redeem_verified_lawyer_trial_coupon (20261220_20) answers
 *     licence_not_verified; advocates only (Article 18), and named only while
 *     the campaign row says it is running (libraryTrialFromRow «live»);
 *   - the market — marketplace_request_accept (20261202_70) answers
 *     not_verified, marketplace_open_requests (20261208_90) lists nothing;
 *     no practice-kind rule, so a consultant is held back too;
 *   - the lawyers' directory — /api/v1/lawyers and /lawyers/[id] list a
 *     verified advocate only (a consultant is never listed, verified or not).
 */

import { LICENCE_STILL_NEEDED_AR, LICENCE_VERIFY_PATH, REVIEW_BODY_AR, REVIEW_BODY_UPLOADED_AR, REVIEW_TITLE_AR } from "./afterVerify.ts";

export type PendingStage = "upload" | "steps" | "review" | "rejected" | "suspended" | "unreadable" | "internal_team";

export interface PendingBannerInput {
  /** lawyer_profiles.verification_status; null when the row could not be read (→ «unreadable»). */
  verificationStatus: string | null;
  practiceKind: "advocate" | "consultant";
  /** lawyer_signup_verifications.decision (his last visit to the verify page); null without a row. */
  decision: string | null;
  /** B-08: the decision read FAILED — not «no row» (nothing recorded yet), which is decision: null. */
  decisionReadFailed: boolean;
  /** A licence photo on file; null when that read failed. */
  licenceUploaded: boolean | null;
  /** The LAWYER30 campaign is live now (false on a failed read). */
  lawyer30Open: boolean;
}

export interface PendingBanner {
  stage: PendingStage;
  title: string;
  body: string | null;
  /** «حتى يُعتمد التوثيق: …» — null when nothing applies. */
  heldBack: string | null;
  href: string;
  hrefLabel: string;
  tone: "amber" | "rose" | "emerald";
}

export const CONTACT_HREF = "/contact";

/** The AI tools, where the internal team's strip leads. */
export const AI_TOOLS_HREF = "/ai";

/**
 * Release 32 (owner v10, 19 Dec 2026): a lawyer of the platform's own team is not
 * asked for the steps of an outside account, so the strip names the account instead.
 * What stays closed without a licence (contracts, fee statements, invoices) is said.
 */
export function internalTeamBanner(): PendingBanner {
  return {
    stage: "internal_team",
    title: "حساب من فريق نظامي",
    body: "أدوات الذكاء القانوني متاحة لك بصفتك من فريق المنصة. العقود وبيانات الأتعاب والفواتير تبقى لمن اعتُمد ترخيصه.",
    heldBack: null,
    href: AI_TOOLS_HREF,
    hrefLabel: "أدوات الذكاء القانوني",
    tone: "emerald",
  };
}

/**
 * B-08 (owner package 12-11): the browser reads the strip again on focus /
 * visibility at most this often; a pathname change always reads again.
 */
export const BANNER_REFETCH_GAP_MS = 15_000;

export function bannerRefetchDue(lastAt: number | null, now: number, pathChanged = false): boolean {
  if (pathChanged || lastAt === null) return true;
  return now - lastAt >= BANNER_REFETCH_GAP_MS;
}

/**
 * B-08 (owner item 4: «فرّق بين عدم وجود مستند وبين فشل قراءته»): the profile
 * or the decision could not be read — say so, with a retry in place, rather
 * than guess «upload» / «steps». No «until verified» sentence: the practice
 * kind may be unknown.
 */
export function unreadableBanner(): PendingBanner {
  return {
    stage: "unreadable",
    title: "تعذّر التحقق من حالة التوثيق الآن",
    body: "لا يعني هذا أن صورة ترخيصك غير مرفوعة.",
    heldBack: null,
    href: LICENCE_VERIFY_PATH,
    hrefLabel: "أعد المحاولة",
    tone: "amber",
  };
}

export function pendingBannerStage(
  i: Pick<PendingBannerInput, "verificationStatus" | "decision" | "decisionReadFailed" | "licenceUploaded">,
): PendingStage | null {
  const status = i.verificationStatus;
  if (status === "verified") return null;
  if (status === null) return "unreadable";
  if (status === "rejected") return "rejected";
  if (status === "suspended") return "suspended";
  if (i.decisionReadFailed) return "unreadable";
  if (i.decision === "review" || i.decision === "approved") return "review";
  if (i.licenceUploaded === false) return "upload";
  return "steps";
}

/** The «until verified» sentence: only what the code holds back for this lawyer. */
export function heldBackSentence(practiceKind: "advocate" | "consultant", lawyer30Open: boolean): string {
  const parts: string[] = [];
  if (practiceKind === "advocate" && lawyer30Open) parts.push("لا يُفعَّل لك عرض الشهر المجاني للمكتبة (LAWYER30)");
  parts.push("لا يمكنك قبول طلبات العملاء في السوق");
  if (practiceKind === "advocate") parts.push("لا يظهر ملفك في دليل المحامين");
  return `حتى يُعتمد التوثيق: ${parts.map((p, n) => (n === 0 ? p : `و${p}`)).join("، ")}.`;
}

export function pendingBanner(i: PendingBannerInput): PendingBanner | null {
  const stage = pendingBannerStage(i);
  if (stage === null) return null;
  if (stage === "unreadable") return unreadableBanner();
  if (stage === "rejected" || stage === "suspended") {
    return {
      stage,
      title: stage === "rejected" ? "لم يُعتمد توثيق ترخيصك" : "حسابك موقوف",
      body: "للاستفسار تواصل معنا.",
      heldBack: null,
      href: CONTACT_HREF,
      hrefLabel: "تواصل معنا",
      tone: "rose",
    };
  }
  const heldBack = heldBackSentence(i.practiceKind, i.lawyer30Open);
  if (stage === "review") {
    // B-08 item 3: the verify page's words when the photo is on file
    const body = i.licenceUploaded === true ? REVIEW_BODY_UPLOADED_AR : REVIEW_BODY_AR;
    return { stage, title: REVIEW_TITLE_AR, body, heldBack, href: LICENCE_VERIFY_PATH, hrefLabel: "عرض حالة التوثيق", tone: "amber" };
  }
  if (stage === "upload") {
    return {
      stage,
      title: "حسابك غير موثّق بعد — بانتظار رفع صورة الترخيص",
      // L-36 (owner v3): the sign-up no longer asks it — say it is still needed.
      body: LICENCE_STILL_NEEDED_AR,
      heldBack,
      href: LICENCE_VERIFY_PATH,
      hrefLabel: "ارفع صورة الترخيص",
      tone: "amber",
    };
  }
  return {
    stage,
    title: "حسابك غير موثّق بعد — بقيت خطوة لإكمال التوثيق",
    body: null,
    heldBack,
    href: LICENCE_VERIFY_PATH,
    hrefLabel: "أكمل التوثيق",
    tone: "amber",
  };
}

const STAGES: ReadonlySet<string> = new Set(["upload", "steps", "review", "rejected", "suspended", "unreadable", "internal_team"]);
const HREFS: ReadonlySet<string> = new Set([LICENCE_VERIFY_PATH, CONTACT_HREF, AI_TOOLS_HREF]);

/** The status route's answer, read defensively in the browser: anything odd → nothing. */
export function pendingBannerFromReply(body: unknown): PendingBanner | null {
  if (typeof body !== "object" || body === null) return null;
  const b = (body as { banner?: unknown }).banner;
  if (typeof b !== "object" || b === null) return null;
  const r = b as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v : null);
  const title = str(r.title);
  const href = str(r.href);
  const hrefLabel = str(r.hrefLabel);
  if (typeof r.stage !== "string" || !STAGES.has(r.stage) || !title || !href || !HREFS.has(href) || !hrefLabel) return null;
  return {
    stage: r.stage as PendingStage,
    title,
    body: str(r.body),
    heldBack: str(r.heldBack),
    href,
    hrefLabel,
    tone: r.tone === "rose" || r.tone === "emerald" ? r.tone : "amber",
  };
}
