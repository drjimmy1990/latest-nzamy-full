/**
 * founderPlanReminders.ts — release 30 track A (owner v9, 16 Dec 2026, file 10
 * §2 and §5 acceptance 6): «30 و7 ويوم واحد» before a client / company founder
 * year ends, and one notice when the status ended.
 *
 * Runs inside the existing daily notices job (POST
 * /api/v1/cron/founder-renewal-notice). First the status is brought up to date
 * (founder_sync_continuity: a renewed year moves its end, an ended grace closes
 * the status), so nobody is told a date he already renewed past; then each due
 * seat gets the nearest step that is due — in-app and by e-mail — once per seat,
 * year end and step (founder_plan_reminders, 20270119_10: the marker is written
 * first, and only the run that created it sends).
 *
 * Relative imports only: `node --test` loads it; the route passes the senders.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { billingDateAr } from "../payments/billingView.ts";
import { founderDiscountBps } from "../payments/founderDiscount.ts";
import { FOUNDER_PLAN_CAMPAIGNS, FOUNDER_PLAN_CAMPAIGN_IDS, FOUNDER_PLAN_GRACE_DAYS, isFounderPlanCampaignId, type FounderPlanCampaignId } from "./founderCampaigns.ts";
import { syncFounderContinuity } from "./founderPlanContinuity.ts";

const DAY_MS = 86_400_000;
/** 30 / 7 / 1 days before the end; 0 = the status ended. */
export type FounderPlanReminderStep = 30 | 7 | 1 | 0;
/** How long after the status ended the «it ended» notice is still worth sending (a job that did not run). */
const ENDED_NOTICE_DAYS = 14;
/** 496 + 9 seats, and room. */
const SEAT_LIMIT = 1000;
const MISSING_TABLE = new Set(["42P01", "PGRST205"]);

/** The nearest step due at `now` for a year ending at `endsAt`; null outside the last 30 days. */
export function founderPlanReminderStep(endsAt: string | null | undefined, now: Date): 30 | 7 | 1 | null {
  const left = (typeof endsAt === "string" ? Date.parse(endsAt) : Number.NaN) - now.getTime();
  if (!(left > 0) || left > 30 * DAY_MS) return null;
  return left <= DAY_MS ? 1 : left <= 7 * DAY_MS ? 7 : 30;
}

const ar = (v: number) => v.toLocaleString("ar-SA-u-nu-arab", { maximumFractionDigits: 2 });
const LEFT_AR: Readonly<Record<30 | 7 | 1, string>> = { 30: "خلال ٣٠ يوماً", 7: "خلال ٧ أيام", 1: "خلال يوم واحد" };

/** What each campaign's yearly plan is called when it is renewed, and where. The company plan is renewed through sales. */
const RENEW: Readonly<Record<FounderPlanCampaignId, { plan: string; how: string; href: string; files: string }>> = {
  "client-founder-2026": {
    plan: "الباقة الذكية السنوية",
    how: "جدّد الباقة الذكية السنوية من صفحة الدفع",
    href: "/checkout?item=ind-ai&billing=yearly",
    files: "وتبقى ملفاتك وسجلك محفوظة",
  },
  "business-founder-2026": {
    plan: "الباقة الاحترافية السنوية",
    how: "تواصل معنا لتجديد الباقة الاحترافية السنوية",
    href: "/contact",
    files: "وتبقى ملفات الشركة وسجلها محفوظة",
  },
};

export function founderPlanNoticeAr(input: {
  campaignId: FounderPlanCampaignId;
  step: FounderPlanReminderStep;
  endsAt: string;
  /** The founder discount rate in force; 0 → it is not mentioned. */
  bps: number;
}): { title: string; body: string; href: string } {
  const status = `«${FOUNDER_PLAN_CAMPAIGNS[input.campaignId].statusAr}»`;
  const r = RENEW[input.campaignId];
  const discount = input.bps > 0 ? ` وخصم ${ar(input.bps / 100)}٪` : "";
  if (input.step === 0) {
    return {
      title: `انتهت صفة ${status}`,
      body: `لم تُجدَّد ${r.plan} خلال مهلة التجديد، فانتهت صفة ${status}${discount}، ولا تعود الصفة تلقائياً بشراء لاحق. عاد حسابك إلى الوضع العادي ${r.files}.`,
      href: "/dashboard/billing",
    };
  }
  return {
    title: `تنتهي باقتك السنوية ${LEFT_AR[input.step]}`,
    body: `تنتهي سنة باقتك المؤسسة في ${billingDateAr(input.endsAt)}. ${r.how} قبل انتهاء مهلة التجديد، وهي ${ar(FOUNDER_PLAN_GRACE_DAYS)} أيام بعد هذا التاريخ، لتستمر صفة ${status}${discount}. وإن لم تُجدَّد انتهت الصفة${discount ? " والخصم" : ""} ${r.files}.`,
    href: r.href,
  };
}

interface SeatRow { id: string; user_id: string; campaign_id: string; ends_at: string | null }
export interface FounderPlanReminderDeps {
  /** The service client. */
  admin: SupabaseClient;
  /** recordNotification (src/lib/notify.ts). */
  notify: (n: { userId: string; title: string; body: string; href: string }) => Promise<void>;
  /** The same notice by e-mail: the route's sender, which skips an account without a real address. */
  mail: (n: { userId: string; title: string; body: string; href: string; key: string }) => Promise<void>;
}
export type FounderPlanReminderReport =
  | { ok: true; moved: number; lapsed: number; due: number; sent: number; already: number; errors: number }
  | { ok: true; skipped: "schema_missing" }
  | { ok: false; error: string };

export async function runFounderPlanReminders(deps: FounderPlanReminderDeps, now: Date): Promise<FounderPlanReminderReport> {
  const { admin } = deps;
  const fail = (error: string, code?: string): FounderPlanReminderReport => {
    console.error("[founder-plans] reminders:", error, code ?? "");
    return { ok: false, error };
  };
  try {
    const sync = await syncFounderContinuity(admin, null);
    if (!sync.ok) return sync.missing ? { ok: true, skipped: "schema_missing" } : fail("sync_failed");

    const columns = "id, user_id, campaign_id, ends_at";
    const campaigns = [...FOUNDER_PLAN_CAMPAIGN_IDS];
    const running = await admin.from("founder_seats").select(columns).in("campaign_id", campaigns).eq("status", "active")
      .gte("ends_at", now.toISOString()).lte("ends_at", new Date(now.getTime() + 30 * DAY_MS).toISOString()).limit(SEAT_LIMIT);
    const ended = await admin.from("founder_seats").select(columns).in("campaign_id", campaigns).eq("status", "lapsed")
      .gte("lapsed_at", new Date(now.getTime() - ENDED_NOTICE_DAYS * DAY_MS).toISOString()).limit(SEAT_LIMIT);
    if (running.error || ended.error) return fail("seats_failed", (running.error ?? ended.error)?.code);

    const due: Array<{ seat: SeatRow; campaignId: FounderPlanCampaignId; step: FounderPlanReminderStep; endsAt: string }> = [];
    const add = (seat: SeatRow, step: FounderPlanReminderStep | null) => {
      if (step !== null && seat.ends_at && isFounderPlanCampaignId(seat.campaign_id)) due.push({ seat, campaignId: seat.campaign_id, step, endsAt: seat.ends_at });
    };
    for (const s of (running.data ?? []) as SeatRow[]) add(s, founderPlanReminderStep(s.ends_at, now));
    for (const s of (ended.data ?? []) as SeatRow[]) add(s, 0);

    // a suspended account gets its days back when the suspension is lifted: its date is not final
    const frozen = new Set<string>();
    if (due.length > 0) {
      const f = await admin.from("account_suspension_freezes").select("user_id").is("lifted_at", null).in("user_id", due.map((d) => d.seat.user_id));
      if (f.error && !MISSING_TABLE.has(f.error.code ?? "")) return fail("freezes_failed", f.error.code);
      for (const r of (f.data ?? []) as Array<{ user_id: string }>) frozen.add(r.user_id);
    }
    const open = due.filter((d) => !frozen.has(d.seat.user_id));
    const report = { ok: true as const, moved: sync.moved, lapsed: sync.lapsed, due: open.length, sent: 0, already: 0, errors: 0 };
    if (open.length === 0) return report;

    const bps = await founderDiscountBps(admin);
    for (const { seat, campaignId, step, endsAt } of open) {
      const cycleEnd = new Date(Date.parse(endsAt)).toISOString().slice(0, 10);
      const mark = await admin.from("founder_plan_reminders")
        .upsert({ seat_id: seat.id, cycle_end: cycleEnd, days_before: step, user_id: seat.user_id }, { onConflict: "seat_id,cycle_end,days_before", ignoreDuplicates: true })
        .select("seat_id");
      if (mark.error) {
        report.errors += 1;
        console.error("[founder-plans] reminder marker:", mark.error.code);
        continue;
      }
      if (!mark.data || mark.data.length === 0) {
        report.already += 1;
        continue;
      }
      const notice = founderPlanNoticeAr({ campaignId, step, endsAt, bps });
      await deps.notify({ userId: seat.user_id, ...notice });
      report.sent += 1;
      try {
        await deps.mail({ userId: seat.user_id, ...notice, key: `founder-plan-${seat.id}-${cycleEnd}-${step}` });
      } catch (err) {
        console.error("[founder-plans] reminder e-mail threw:", err instanceof Error ? err.name : "error");
      }
    }
    return report;
  } catch (err) {
    return fail("threw", err instanceof Error ? err.message : undefined);
  }
}
