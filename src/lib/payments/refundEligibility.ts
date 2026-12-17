/**
 * refundEligibility.ts — the refund verdict for one platform order (batch l7,
 * decision 10; owner 18 Nov 2026, /founder-terms item ٧; 07 ب-4).
 *
 *   - founder membership (kind 'membership'): eligible only within
 *     WITHDRAWAL_DAYS (14) of paid_at AND with no AI use since paid_at — the
 *     drafter, the pro tools, the library assistant and points — AND no more
 *     than MAX_REFUND_FULL_TEXT_READS (5) library documents opened in full
 *     text since paid_at (batch l9, register 14 items 16 / 44, spec 17.19:
 *     counted in the server-only log public.full_text_reads, 20261129_40;
 *     a preview or a list never counts). ENFORCED: the refund route
 *     refuses an ineligible founder refund unless the admin types a reason
 *     (MIN_OVERRIDE_REASON_CHARS), and that override is audited before any
 *     money moves (refundCore.ts).
 *   - library (batch l8, owner ٦٤: «موحَّد مع المؤسس»): the same no-AI rule
 *     and (l9) the same 5-full-text rule, ENFORCED. The library subscription's AI feature is the library
 *     assistant: its runs since paid_at and the points spent from THIS
 *     order's own (library_agent) lot count; a drafter run paid by another
 *     plan does not. Bundles (not built yet) are plans and will follow.
 *   - top-up (٦٤: «5% للشحن فقط»; batch l12, owner item 69: «المشحونة غير
 *     المصروفة كلياً»): 14 days and NONE of the order's own lot used
 *     (WITHDRAWAL_MAX_POINTS_USED_PCT = 0) — ENFORCED since l8.
 *   - plan: the no-AI rule, shown and NOT enforced — ٦٤ names the library and
 *     the bundles only; whether every plan is enforced is an owner question.
 *     A plan whose tier includes the library (Pro and above) also shows the
 *     5-full-text line, advisory like the rest of its verdict.
 *   - an order the platform owes back (metadata.already_entitled: paid, nothing
 *     granted — a duplicate, a rejected founder licence) is never blocked: the
 *     verdict is shown and no reason is required.
 *
 * The window: eligible while now − paid_at ≤ 14 × 24 h (day 14 to the second
 * is still inside; one second later is not).
 *
 * Fail closed: when any evidence read failed (`evidence.readFailed`) the
 * verdict is «تعذّر التحقق», never «مؤهل»; an enforced order then needs the
 * override like an ineligible one.
 *
 * Pure: relative imports only, so `node --test` loads it.
 */
import { WITHDRAWAL_DAYS, WITHDRAWAL_MAX_POINTS_USED_PCT } from "./refundPolicy.ts";
import { countPhraseAr } from "../services/arabicCount.ts";
import { bookEntry } from "../pricing/priceBook.ts";

/**
 * Batch l9 (register 14 items 16 / 44, file 16 §9.10): at most this many
 * library documents opened in full text since payment, for an order whose
 * plan includes the library. The sixth refuses the refund (from this side).
 */
export const MAX_REFUND_FULL_TEXT_READS = 5;
/** The plan tiers that include the full library (owner ٢٠٥: Pro and above). */
const LIBRARY_PLAN_TIERS: readonly string[] = Object.freeze(["pro", "max", "corp", "enterprise"]);

/** «مضى على الدفع …» — the subject, nominative: يوم واحد / يومان / ٣ أيام / ١١ يوماً. */
const ELAPSED_DAYS = { zero: "أقل من يوم", one: "يوم واحد", two: "يومان", few: "أيام", many: "يوماً" };

const DAY_MS = 24 * 60 * 60 * 1000;
export const REFUND_WINDOW_MS = WITHDRAWAL_DAYS * DAY_MS;
export const MIN_OVERRIDE_REASON_CHARS = 10;
export const MAX_OVERRIDE_REASON_CHARS = 500;

export interface RefundEvidence {
  /** Founder credits of THIS order's seat spent and not restored (membership_credit_uses, restored_at null), by kind. */
  creditsUsed: Record<string, number>;
  /** The buyer's AI runs since paid_at that did not fail (succeeded / review / running). */
  aiRuns: Array<{ tool: string; created_at: string }>;
  /** Points debited since paid_at, net of the refunds of failed runs (points_ledger usage − usage_refund). */
  pointsDebited: number;
  /** Points of this order's own lot(s): credited, and spent. */
  orderLotTotal: number;
  orderLotUsed: number;
  /** A read errored: the verdict cannot be «مؤهل». */
  readFailed: boolean;
  /**
   * Batch l9: distinct library documents the buyer opened in full text since
   * paid_at (public.full_text_reads, server-only). null = the log is not
   * there (20261129_40 not run): the 5-file rule cannot be checked.
   */
  fullTextReads: number | null;
}

export const NO_EVIDENCE: RefundEvidence = Object.freeze({ creditsUsed: {}, aiRuns: [], pointsDebited: 0, orderLotTotal: 0, orderLotUsed: 0, readFailed: false, fullTextReads: 0 }) as RefundEvidence;

/**
 * True when the order's plan includes the library, so the 5-full-text rule
 * applies: the library pass, the founder membership (its lib-founder grant),
 * and a plan whose tier is Pro or above.
 */
export function orderIncludesLibrary(order: { kind: string; item_id?: string | null }): boolean {
  // release 30: named library seats open the library to their holders
  if (order.kind === "library" || order.kind === "membership" || order.kind === "seats") return true;
  if (order.kind !== "plan" || typeof order.item_id !== "string") return false;
  const tier = bookEntry(order.item_id)?.tier;
  return typeof tier === "string" && LIBRARY_PLAN_TIERS.includes(tier);
}

export type RefundRule = "no_ai_use" | "points_5pct";
export type RefundVerdictState = "eligible" | "ineligible" | "unverified";
export interface RefundVerdict {
  state: RefundVerdictState;
  /** True for a founder membership, a library pass and a top-up (l8): the route refuses an ineligible one without an admin reason. */
  enforced: boolean;
  rule: RefundRule;
  /** The rule's name for the admin (refundRuleLabelAr). */
  ruleLabel: string;
  /** «مؤهل للاسترداد» / «غير مؤهل للاسترداد» / «تعذّر التحقق من الأهلية». */
  label: string;
  /** Why it is not eligible (empty when eligible). */
  reasons: string[];
  /** The evidence lines the admin reads before the button. */
  lines: string[];
  daysSincePayment: number;
  windowEndsAt: string;
}

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const ar = (n: number | string) => String(n).replace(/\d/g, (d) => AR_DIGITS[Number(d)]);
const CREDIT_KIND_AR: Record<string, string> = {
  drafting_work: "أعمال الصائغ",
  independent_output: "مخرج أدوات المحترفين",
  library_question: "أسئلة مساعد المكتبة",
};

export function ruleFor(kind: string): RefundRule {
  return kind === "topup" ? "points_5pct" : "no_ai_use";
}

/** The kinds whose verdict the admin refund route enforces (l7: membership; l8, ٦٤: library and top-up). */
export const ENFORCED_REFUND_KINDS: readonly string[] = Object.freeze(["membership", "library", "topup"]);
/** The AI features that belong to a library subscription (its assistant). */
export const LIBRARY_AI_TOOLS: readonly string[] = Object.freeze(["library-assistant"]);

/** Paid and nothing granted: the platform owes the money back, so the rule never blocks it. */
export function platformOwesRefund(order: { metadata?: unknown }): boolean {
  const m = order.metadata;
  return typeof m === "object" && m !== null && (m as { already_entitled?: unknown }).already_entitled === true;
}

const dateAr = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isFinite(t)
    ? new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-arab", { dateStyle: "medium", timeZone: "Asia/Riyadh" }).format(new Date(t))
    : "—";
};

/** The verdict, or null when the order has no valid paid_at (the caller refuses it anyway). */
export function refundEligibility(order: { kind: string; paid_at: string | null; metadata?: unknown; item_id?: string | null }, now: Date, evidence: RefundEvidence): RefundVerdict | null {
  const paidAt = order.paid_at ? Date.parse(order.paid_at) : NaN;
  if (!Number.isFinite(paidAt)) return null;
  const elapsed = now.getTime() - paidAt;
  const inWindow = elapsed <= REFUND_WINDOW_MS;
  const daysSincePayment = Math.max(0, Math.floor(elapsed / DAY_MS));
  const windowEndsAt = new Date(paidAt + REFUND_WINDOW_MS).toISOString();
  const rule = ruleFor(order.kind);
  const owed = platformOwesRefund(order);
  const enforced = ENFORCED_REFUND_KINDS.includes(order.kind) && !owed;
  const reasons: string[] = [];
  const lines: string[] = [];

  lines.push(`مضى على الدفع ${countPhraseAr(daysSincePayment, ELAPSED_DAYS) ?? "—"}، ونافذة الاسترداد ${ar(WITHDRAWAL_DAYS)} يوماً تنتهي في ${dateAr(windowEndsAt)}.`);
  if (!inWindow) reasons.push(`انقضت نافذة الـ${ar(WITHDRAWAL_DAYS)} يوماً من تاريخ الدفع.`);

  if (rule === "no_ai_use" && order.kind === "library") {
    // l8 (٦٤): the library subscription's own AI feature — its assistant and this order's library points
    const runs = evidence.aiRuns.filter((r) => LIBRARY_AI_TOOLS.includes(r.tool));
    lines.push(runs.length
      ? `أسئلة مساعد المكتبة الذكي منذ الدفع: ${ar(runs.length)}، أولها في ${dateAr(runs.map((r) => r.created_at).sort()[0])}.`
      : "لا أسئلة لمساعد المكتبة الذكي منذ الدفع.");
    lines.push(evidence.orderLotUsed > 0
      ? `نقاط مساعد المكتبة المستخدمة من نقاط هذا الاشتراك: ${ar(evidence.orderLotUsed)} من ${ar(evidence.orderLotTotal)}.`
      : "لم تُستخدم نقاط هذا الاشتراك.");
    if (runs.length || evidence.orderLotUsed > 0) reasons.push("استُخدمت ميزة ذكاء اصطناعي في الاشتراك منذ الدفع.");
  } else if (rule === "no_ai_use") {
    const credits = Object.entries(evidence.creditsUsed).filter(([, n]) => n > 0);
    lines.push(credits.length
      ? `أرصدة المؤسس المستخدمة: ${credits.map(([k, n]) => `${CREDIT_KIND_AR[k] ?? k} ${ar(n)}`).join("، ")}.`
      : "لم يُستخدم شيء من أرصدة المؤسس لهذه العملية.");
    const byTool = new Map<string, number>();
    for (const r of evidence.aiRuns) byTool.set(r.tool, (byTool.get(r.tool) ?? 0) + 1);
    lines.push(evidence.aiRuns.length
      ? `تشغيلات الذكاء الاصطناعي منذ الدفع: ${ar(evidence.aiRuns.length)} (${[...byTool].map(([t, n]) => `${t} × ${ar(n)}`).join("، ")})، أولها في ${dateAr(evidence.aiRuns.map((r) => r.created_at).sort()[0])}.`
      : "لا تشغيلات للذكاء الاصطناعي منذ الدفع.");
    lines.push(evidence.pointsDebited > 0 ? `نقاط خُصمت منذ الدفع: ${ar(evidence.pointsDebited)}.` : "لم تُخصم نقاط منذ الدفع.");
    if (credits.length || evidence.aiRuns.length || evidence.pointsDebited > 0) reasons.push("استُخدمت ميزة ذكاء اصطناعي منذ الدفع.");
  } else {
    const pct = evidence.orderLotTotal ? (evidence.orderLotUsed * 100) / evidence.orderLotTotal : 0;
    lines.push(
      WITHDRAWAL_MAX_POINTS_USED_PCT === 0
        ? `نقاط هذه العملية: صُرف ${ar(evidence.orderLotUsed)} من ${ar(evidence.orderLotTotal)}، والشرط ألا يُصرف منها شيء.`
        : `نقاط هذه العملية: استُخدم ${ar(evidence.orderLotUsed)} من ${ar(evidence.orderLotTotal)} (${ar(Math.round(pct * 10) / 10)}٪)، والحد ${ar(WITHDRAWAL_MAX_POINTS_USED_PCT)}٪.`,
    );
    if (WITHDRAWAL_MAX_POINTS_USED_PCT === 0 ? evidence.orderLotUsed > 0 : pct > WITHDRAWAL_MAX_POINTS_USED_PCT) {
      reasons.push(
        WITHDRAWAL_MAX_POINTS_USED_PCT === 0
          ? "صُرف شيء من نقاط هذه الشحنة."
          : `استُخدم أكثر من ${ar(WITHDRAWAL_MAX_POINTS_USED_PCT)}٪ من نقاط العملية.`,
      );
    }
  }
  // Batch l9 (register 14 items 16 / 44): no more than 5 full texts read since
  // payment where the plan includes the library. A line for the admin only —
  // the count is never sent to the client.
  let unverified = evidence.readFailed;
  if (rule === "no_ai_use" && orderIncludesLibrary(order)) {
    if (evidence.fullTextReads === null) {
      lines.push(`سجل قراءة النصوص الكاملة غير متاح بعد؛ لا يمكن تأكيد شرط ألا تتجاوز القراءة ${ar(MAX_REFUND_FULL_TEXT_READS)} ملفات.`);
      unverified = true;
    } else {
      lines.push(`ملفات المكتبة المقروءة نصاً كاملاً منذ الدفع: ${ar(evidence.fullTextReads)}، والحد ${ar(MAX_REFUND_FULL_TEXT_READS)} (المعاينة والقوائم لا تُحتسب).`);
      if (evidence.fullTextReads > MAX_REFUND_FULL_TEXT_READS) {
        reasons.push(`قُرئ نصاً كاملاً أكثر من ${ar(MAX_REFUND_FULL_TEXT_READS)} ملفات من المكتبة منذ الدفع.`);
      }
    }
  }
  if (evidence.readFailed) {
    lines.push("تعذّرت قراءة بعض سجلات الاستخدام؛ لا يمكن تأكيد الأهلية.");
  }

  const state: RefundVerdictState = reasons.length ? "ineligible" : unverified ? "unverified" : "eligible";
  const label = state === "eligible" ? "مؤهل للاسترداد" : state === "ineligible" ? "غير مؤهل للاسترداد" : "تعذّر التحقق من الأهلية";
  if (owed) lines.push("لم تمنح هذه العملية شيئاً (مستحقة الاسترداد)، فلا يمنع الحكم استردادها ولا يلزم سبب استثناء.");
  else if (!enforced && state !== "eligible") lines.push("الحكم إرشادي لهذا النوع من العمليات ولا يمنع الاسترداد.");
  return { state, enforced, rule, ruleLabel: refundRuleLabelAr(order.kind), label, reasons, lines, daysSincePayment, windowEndsAt };
}

/** The override reason, trimmed and checked; null when it is too short or missing. */
export function cleanOverrideReason(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim().replace(/\s+/g, " ");
  if (text.length < MIN_OVERRIDE_REASON_CHARS) return null;
  return text.slice(0, MAX_OVERRIDE_REASON_CHARS);
}

/** True when the refund must not go ahead without an admin reason. */
export function needsOverride(verdict: RefundVerdict): boolean {
  return verdict.enforced && verdict.state !== "eligible";
}

export const OVERRIDE_REQUIRED_AR = `هذه العملية غير مؤهلة للاسترداد وفق سياسة الاسترداد (أو تعذّر التحقق من أهليتها). للمتابعة اكتب سبب الاستثناء (${ar(MIN_OVERRIDE_REASON_CHARS)} أحرف على الأقل)؛ يُسجَّل في سجل التدقيق.`;

/** The rule the admin's verdict box names, per kind (l8: not only the founder's). */
export function refundRuleLabelAr(kind: string): string {
  if (kind === "membership") return "شروط باقة المؤسس (البند ٧)";
  if (kind === "topup") return "سياسة الاسترداد: شحن النقاط (بلا صرف شيء من نقاط الشحنة)";
  return "سياسة الاسترداد: بلا استخدام ذكاء اصطناعي";
}
