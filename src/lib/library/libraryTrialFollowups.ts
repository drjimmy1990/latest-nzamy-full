/**
 * libraryTrialFollowups.ts — the LAWYER30 follow-up schedule (spec v3.4 §5,
 * T-LIB30-16), the pure half. The cron (POST /api/v1/cron/library-trial-
 * followups) reads the running free months and sends at most ONE in-app
 * notice per redemption per run, once per step (public.library_trial_followups,
 * 20261215_10):
 *
 *   day0   on the day it was redeemed — the welcome;
 *   day8   from day 8 — the founder bridge, only while the founder sale runs
 *          (founder_campaign_active) and he is not a founder member yet; the
 *          spec's «PQL >= 40 or days_elapsed >= 8» — the PQL weights are not
 *          set, so the day rule alone;
 *   day23  7 days left — transparency: nothing is charged, no card;
 *   day28  the last 48 hours — his «مكتبتي» folders and notes are kept.
 *
 * Only the most advanced step that is due is considered: a run that missed
 * day 23 and runs on day 28 sends day 28 only (never a stale reminder). A
 * redemption whose follow-ups were stopped («إيقاف العروض»:
 * followups_stopped_at), whose month has ended, or (day 8 / 23 / 28) whose
 * lawyer became a founder member, gets nothing.
 *
 * NOT here, on purpose: day 5 «PQL < 25» (the score's weights are not
 * defined — «قيد التفعيل»), e-mail and WhatsApp (the Zernio templates are
 * operator steps; no send from this batch).
 *
 * Pure: no imports, so `node --test` loads it.
 */

export type TrialFollowupStep = "day0" | "day8" | "day23" | "day28";

export interface TrialFollowupRow {
  id: string;
  user_id: string;
  granted_starts_at: string;
  granted_ends_at: string;
  followups_stopped_at: string | null;
}

export interface TrialFollowupNotice {
  redemptionId: string;
  userId: string;
  step: TrialFollowupStep;
  title: string;
  body: string;
  href: string;
}

const DAY_MS = 86_400_000;

/**
 * l24 (owner replies of 1–2 Dec 2026, item ١١ place ٤): day 0 opens with
 * «مجاناً بالكامل — ٠ ر.س»; this copy names the month only (a founder-seat
 * holder, or anyone whose free-memo credit is not known to exist), and
 * TRIAL_FOLLOWUP_DAY0_MEMO adds the free memo for a lawyer who really holds
 * the LAWYER30 credit (planTrialFollowups' `freeMemo`).
 */
export const TRIAL_FOLLOWUP_COPY: Readonly<Record<TrialFollowupStep, { title: string; body: string; href: string }>> = Object.freeze({
  day0: {
    title: "مجاناً بالكامل — ٠ ر.س: تم تفعيل شهرك في المكتبة القانونية",
    body: "فُتحت لك المكتبة القانونية كاملة ٣٠ يوماً دون بطاقة ودون أي تجديد تلقائي. جرّب الإحالات الحيّة بجانب مواد الأنظمة.",
    href: "/laws",
  },
  day8: {
    title: "باقة المحامي المؤسس بعد شهرك المجاني",
    body: "إن رقّيت إلى باقة المحامي المؤسس الآن تبدأ سنة المكتبة فيها بعد نهاية شهرك المجاني، فلا يضيع منه يوم.",
    href: "/founder",
  },
  day23: {
    title: "بقيت ٧ أيام على نهاية شهرك المجاني",
    body: "لن يُخصم أي مبلغ تلقائياً، فلا بطاقة محفوظة ولا تجديد. للاستمرار بعد الشهر اختر باقة المكتبة المناسبة لك أو باقة المحامي المؤسس.",
    href: "/laws/subscribe",
  },
  day28: {
    title: "آخر يومين من شهرك المجاني",
    body: "ينتهي شهرك المجاني خلال يومين. تبقى مجلدات «مكتبتي» وملاحظاتك محفوظة، وتعود المكتبة إلى المعاينة العامة حتى تشترك.",
    href: "/laws/subscribe",
  },
});

/** l24 (owner item ١١ place ٤): day 0 for a lawyer whose LAWYER30 free-memo credit exists (never a founder-seat holder). */
export const TRIAL_FOLLOWUP_DAY0_MEMO: Readonly<{ title: string; body: string; href: string }> = Object.freeze({
  title: "مجاناً بالكامل — ٠ ر.س: تم تفعيل شهرك ومذكرتك المجانية",
  body: "فُتحت لك المكتبة القانونية كاملة ٣٠ يوماً دون بطاقة ودون أي تجديد تلقائي، ومعها مذكرة قانونية مجانية لأي نوع من «الصائغ القانوني» خلال ٣٠ يوماً. جرّب الإحالات الحيّة بجانب مواد الأنظمة.",
  href: "/laws",
});

/** The step due at `now` for a running month (the most advanced one), or null. */
export function dueTrialStep(row: Pick<TrialFollowupRow, "granted_starts_at" | "granted_ends_at">, now: Date): TrialFollowupStep | null {
  const start = Date.parse(row.granted_starts_at);
  const end = Date.parse(row.granted_ends_at);
  const t = now.getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || t < start || t >= end) return null;
  const elapsedDays = Math.floor((t - start) / DAY_MS);
  if (end - t <= 2 * DAY_MS || elapsedDays >= 28) return "day28";
  if (elapsedDays >= 23) return "day23";
  if (elapsedDays >= 8) return "day8";
  return "day0";
}

export interface TrialFollowupContext {
  now: Date;
  /** `${redemptionId}:${step}` already sent. */
  sent: ReadonlySet<string>;
  /** Users who are founder members (active or waiting for the licence check). */
  founders: ReadonlySet<string>;
  /** founder_campaign_active(): the founder sale runs (false when it could not be read). */
  founderSaleOpen: boolean;
  /**
   * l24: users who hold a LAWYER30 free-memo credit (membership_credits
   * source 'lawyer30_offer_v4' — 20261220_20 never writes one for a founder
   * seat). Absent (a failed read) → no day-0 notice names the memo.
   */
  freeMemo?: ReadonlySet<string>;
}

/** l24: the memo is named only for a user whose credit was read AND who is not a founder member. */
export function day0NamesFreeMemo(userId: string, ctx: Pick<TrialFollowupContext, "founders" | "freeMemo">): boolean {
  return ctx.freeMemo?.has(userId) === true && !ctx.founders.has(userId);
}

/** The notices this run sends: at most one per redemption, never twice, never after a stop. */
export function planTrialFollowups(rows: readonly TrialFollowupRow[], ctx: TrialFollowupContext): TrialFollowupNotice[] {
  const out: TrialFollowupNotice[] = [];
  for (const row of rows) {
    if (row.followups_stopped_at) continue;
    const step = dueTrialStep(row, ctx.now);
    if (!step) continue;
    if (ctx.sent.has(`${row.id}:${step}`)) continue;
    if (step !== "day0" && ctx.founders.has(row.user_id)) continue;
    if (step === "day8" && !ctx.founderSaleOpen) continue;
    const copy = step === "day0" && day0NamesFreeMemo(row.user_id, ctx) ? TRIAL_FOLLOWUP_DAY0_MEMO : TRIAL_FOLLOWUP_COPY[step];
    out.push({ redemptionId: row.id, userId: row.user_id, step, title: copy.title, body: copy.body, href: copy.href });
  }
  return out;
}
