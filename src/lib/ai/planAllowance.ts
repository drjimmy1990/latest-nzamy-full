/**
 * planAllowance.ts — owner ق٢٦-٦ (package 26 Nov 2026, batch l19 «plans»):
 * the fair use of the individual's smart plan `ind-ai` (365 SAR a year).
 *
 * Every SUBSCRIPTION YEAR, with no carry-over, the plan includes (owner v9,
 * 16 Dec 2026, OWN16-09 — it was 5 questions + 2 contracts a calendar month):
 *   * 60 questions — «المجيب القانوني السريع» (registry tool quick-answer);
 *   * 5 works      — «صائغ العقود المبسّط» (simple-contract), the only AI
 *     drafting tool an individual has («صائغ الخطابات» builds letters from a
 *     template and calls no model, so it has nothing to count).
 * Inside the allowance the run starts at price 0; past it, the normal price
 * in points, and a subscriber without enough points is told to top up (the
 * 100 / 250 packs). The individual's 5 free questions of the floating window
 * («مساعد نظامي», owner Q181) are a separate, lifetime allowance — untouched.
 *
 * The year is the subscriber's own paid period (SQL 20270117_10,
 * public.ai_plan_allowance_window): a renewed period starts a fresh allowance on
 * its first day, an EARLY renewal does not refill the year still running, and a
 * longer period gives the allowance once per subscription year.
 *
 * The counter is the database's (SQL 20261209_70): public.ai_plan_allowance_status
 * reads it, public.ai_start_plan_allowance_run starts a run from it under
 * ai_start_run's lock (one use per run — the run id is the key — and a failed,
 * refunded run gives its use back). The limits are platform_settings
 * 'ind_ai_fair_use' (default 60 / 5 since SQL 20270117_10).
 *
 * Owner ٢٥١ (28 Nov 2026): the quick answer is open to EVERY individual for
 * points, not only to the subscriber (quickAnswerOpensFor below, used by the
 * run route's tier opener); a subscriber's 60 a year are spent first.
 *
 * FAIL CLOSED (owner v9, 16 Dec 2026, QA13-13 — it replaces the l19 rule that
 * started the run free and uncounted): when the counter cannot answer — the SQL
 * not run yet, a read error, the start function failing with anything but its
 * own refusals — the run is refused (503 plan_allowance_unavailable): nothing
 * is started, counted or charged, and the subscriber is asked to try again.
 * Never the points path either: he would pay for a question his plan includes.
 * Only an account the app reads DIRECTLY as holding no ind-ai row goes the
 * normal way (points), so a broken counter never stops a non-subscriber; if
 * even that read fails he may be a subscriber, and the run is refused too.
 *
 * Pure (type-only Supabase import), so `node --test` runs it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export const IND_AI_PLAN_ID = "ind-ai";
export const IND_AI_FAIR_USE_SETTING = "ind_ai_fair_use";
/** The owner's numbers (v9, 16 Dec 2026, OWN16-09): the SQL's defaults when the setting is missing or malformed. */
export const IND_AI_QUESTIONS_PER_YEAR = 60;
export const IND_AI_WORKS_PER_YEAR = 5;

export type PlanAllowanceKind = "question" | "work";

/** The same map as public.ai_plan_allowance_kind (20261209_70). */
export function planAllowanceKindFor(toolId: unknown): PlanAllowanceKind | null {
  if (toolId === "quick-answer") return "question";
  if (toolId === "simple-contract") return "work";
  return null;
}

/**
 * Owner ٢٥١ (28 Nov 2026): «يُفتح المجيب القانوني السريع بالنقاط لأي فرد».
 * True when the library AI's tier rule (Pro or higher) is lifted for this
 * run: an INDIVIDUAL on the quick answer, with or without the smart plan.
 * The run is still charged (the subscriber's allowance first, then points); a
 * balance that does not cover it gets the start's 402 and the top-up, never
 * the tier refusal. The library's closed switch and every other tool keep
 * their gate.
 */
export function quickAnswerOpensFor(userType: unknown, toolId: unknown): boolean {
  return userType === "individual" && planAllowanceKindFor(toolId) === "question";
}

export type PlanAllowanceState =
  /** not an active ind-ai subscriber: the normal path */
  | { state: "none" }
  /** uses left this subscription year */
  | { state: "left"; left: number; limit: number }
  /** this year's allowance is used: the normal price in points */
  | { state: "used"; limit: number }
  /** the counter could not answer and he is, or may be, an ind-ai subscriber: the run is refused (fail closed) */
  | { state: "unavailable" };

const isCount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;

/** One row of public.ai_plan_allowance_status → this kind's state; anything malformed → null. */
export function planAllowanceStateFrom(data: unknown, kind: PlanAllowanceKind): PlanAllowanceState | null {
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null | undefined;
  if (!row || typeof row !== "object") return null;
  if (row.plan_active !== true) return row.plan_active === false ? { state: "none" } : null;
  const limit = kind === "question" ? row.questions_limit : row.works_limit;
  const used = kind === "question" ? row.questions_used : row.works_used;
  if (!isCount(limit) || !isCount(used)) return null;
  return used < limit ? { state: "left", left: limit - used, limit } : { state: "used", limit };
}

/**
 * Is `userId` an active, unexpired ind-ai subscriber? Read straight from
 * subscriptions (the same rule as public.ind_ai_plan_active), for the moment
 * the counter cannot answer (since ٢٥١ the quick answer's tier opener needs no
 * plan: quickAnswerOpensFor). null = could not read.
 */
export async function indAiPlanActiveWith(admin: SupabaseClient, userId: string, now: Date = new Date()): Promise<boolean | null> {
  try {
    const { data, error } = await admin
      .from("subscriptions")
      .select("id, current_period_end")
      .eq("user_id", userId)
      .eq("status", "active")
      .eq("plan_id", IND_AI_PLAN_ID)
      .limit(5);
    if (error) {
      console.error("[ai] ind-ai subscription read failed:", error.code);
      return null;
    }
    const rows = (Array.isArray(data) ? data : []) as Array<{ current_period_end?: unknown }>;
    return rows.some((r) => {
      const end = r.current_period_end;
      if (end === null || end === undefined) return true;
      const t = typeof end === "string" ? Date.parse(end) : NaN;
      return Number.isFinite(t) && t > now.getTime();
    });
  } catch (err) {
    console.error("[ai] ind-ai subscription read threw:", (err as { name?: unknown } | null)?.name ?? "error");
    return null;
  }
}

/**
 * The allowance for one run of `kind`: the counter's answer, else (it could
 * not answer) `none` for an account read directly as no subscriber, else
 * `unavailable` (a subscriber, or nothing could be read).
 */
export async function planAllowanceStateWith(
  admin: SupabaseClient,
  userId: string,
  kind: PlanAllowanceKind,
  now: Date = new Date(),
): Promise<PlanAllowanceState> {
  try {
    const { data, error } = await admin.rpc("ai_plan_allowance_status", { p_user: userId });
    if (!error) {
      const state = planAllowanceStateFrom(data, kind);
      if (state) return state;
      console.error("[ai] ai_plan_allowance_status answered an unexpected shape");
    } else {
      console.error("[ai] ai_plan_allowance_status failed:", error.code);
    }
  } catch (err) {
    console.error("[ai] ai_plan_allowance_status threw:", (err as { name?: unknown } | null)?.name ?? "error");
  }
  return (await indAiPlanActiveWith(admin, userId, now)) === false ? { state: "none" } : { state: "unavailable" };
}

/** The start function's own refusals: the run goes the normal way (points). */
export function planAllowanceRefused(error: { message?: string } | null | undefined): "used" | "not_eligible" | null {
  if (error?.message === "plan_allowance_used") return "used";
  if (error?.message === "plan_allowance_not_eligible") return "not_eligible";
  return null;
}

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const ar = (n: number) => String(n).replace(/[0-9]/g, (d) => AR_DIGITS[Number(d)]);

/** Where a subscriber whose allowance is used tops up (the 100 / 250 packs). */
export const PLAN_ALLOWANCE_TOPUP_HREF = "/dashboard/client/wallet#topup";

export const PLAN_ALLOWANCE_COPY = {
  /**
   * Beside the price. A label:value form, so the count never heads an
   * agreeing noun phrase (١ / ٢ / ٣–١٠ / ١١+ take different Arabic forms).
   */
  left: (kind: PlanAllowanceKind, left: number, limit: number) =>
    kind === "question"
      ? `أسئلة باقتك الذكية المتبقية في سنة اشتراكك: ${ar(left)} من ${ar(limit)} — لا تُخصم نقاط`
      : `العقود المبسّطة المتبقية في باقتك الذكية في سنة اشتراكك: ${ar(left)} من ${ar(limit)} — لا تُخصم نقاط`,
  /**
   * The year's allowance is used: the run is charged points (the screen says so
   * before). It comes back on the next year's first day: an early renewal does
   * not refill the running year, so the line names that day, not the payment.
   */
  usedNote: (kind: PlanAllowanceKind) =>
    kind === "question"
      ? "استنفدت أسئلة باقتك الذكية في سنة اشتراكك؛ يُخصم سعر السؤال من نقاطك حتى يتجدد الرصيد مع بداية السنة التالية عند تجديد الاشتراك"
      : "استنفدت العقود المبسّطة في باقتك الذكية في سنة اشتراكك؛ يُخصم السعر من نقاطك حتى يتجدد الرصيد مع بداية السنة التالية عند تجديد الاشتراك",
  /** 402 plan_allowance_used: used, and not enough points either. */
  refused: (kind: PlanAllowanceKind, limit: number) =>
    kind === "question"
      ? `استنفدت أسئلة باقتك الذكية في سنة اشتراكك (الحد السنوي: ${ar(limit)}، ولا يُرحَّل)، ورصيد نقاطك لا يكفي لهذا السؤال. يتجدد الرصيد مع بداية السنة التالية عند تجديد الاشتراك، ويمكنك الآن شحن رصيدك بباقة ١٠٠ أو ٢٥٠ نقطة.`
      : `استنفدت العقود المبسّطة في باقتك الذكية في سنة اشتراكك (الحد السنوي: ${ar(limit)}، ولا يُرحَّل)، ورصيد نقاطك لا يكفي لهذه العملية. يتجدد الرصيد مع بداية السنة التالية عند تجديد الاشتراك، ويمكنك الآن شحن رصيدك بباقة ١٠٠ أو ٢٥٠ نقطة.`,
  /** 503 plan_allowance_unavailable: the counter could not answer (QA13-13). Nothing was started or charged. */
  unavailable: "تعذّر التحقق من رصيد باقتك الذكية الآن، ولم تُخصم أي نقاط. حاول مرة أخرى بعد قليل.",
  topupLink: "اشحن رصيدك",
} as const;
