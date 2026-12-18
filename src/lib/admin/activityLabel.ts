/**
 * activityLabel.ts — «طبيعي» / «مشبوه» (owner v9 OWN15-02, 16 Dec 2026): how an
 * account's recorded activity reads, on its admin page and in «نشاط المكتبة».
 *
 * THE RULE. «مشبوه» when at least one of these is true, each said as a reason:
 *   1. the library monitor has an open review on the account (its own rules:
 *      too many requests, searches or documents, an automatic pace, heavy
 *      night reading, documents opened one after another, many parallel
 *      sessions — REVIEW_RULE_AR; their limits are the monitor's settings);
 *   2. an automatic library lock in the last 7 days that no admin lifted;
 *   3. the automatic slow-down is running;
 *   4. sign-in was locked after repeated wrong passwords in the last 24 hours
 *      — said with «قد تكون من شخص آخر», since the owner may be the target;
 *   5. ≥ 3 new devices in 24 hours (an account holds one phone and one
 *      computer, so three in a day means it is moving between hands);
 *   6. the library read from ≥ 6 networks in 24 hours (home, work and mobile
 *      data make three or four);
 *   7. ≥ 3 device swaps in 30 days.
 * Otherwise «طبيعي» — or «لا توجد بيانات كافية» when nothing is recorded, and
 * «غير متاح الآن» when the records could not be read (never «طبيعي»).
 * What an admin settled (a cleared review, a lifted lock) no longer counts.
 *
 * Not used, because the platform does not record it: exports and downloads,
 * and the number of failed sign-ins (only the lock they lead to is kept).
 *
 * A label only: it blocks nobody, slows nobody and notifies nobody.
 *
 * SQL: account_activity_signals (20270119_31) counts; this file judges.
 * Pure: relative imports only, so `node --test` loads it (activityLabel.test.ts).
 */

import { REVIEW_RULE_AR } from "../library/monitorSettings.ts";
import { countPhraseAr, toArabicDigits } from "../services/arabicCount.ts";

export const ACTIVITY_THRESHOLDS = Object.freeze({
  loginLockHours: 24,
  newDevices24h: 3,
  addresses24h: 6,
  deviceSwaps30d: 3,
});

export interface ActivitySignals {
  flagReference: string | null;
  flagRules: string[];
  autoLocks7d: number;
  autoSlow: boolean;
  loginLockedAt: string | null;
  newDevices24h: number;
  deviceSwaps30d: number;
  sessions24h: number;
  addresses24h: number;
  requests24h: number;
  docs24h: number;
  searches24h: number;
  lastActivityAt: string | null;
  hasRecords: boolean;
}

export type ActivityLevel = "normal" | "suspicious" | "insufficient" | "unavailable";

export interface ActivityLabel {
  level: ActivityLevel;
  labelAr: string;
  /** Why it is «مشبوه»; empty otherwise. */
  reasons: string[];
  /** The figures of the last 24 hours, whatever the label. */
  facts: string[];
  lastActivityAt: string | null;
}

export const ACTIVITY_LEVEL_AR: Readonly<Record<ActivityLevel, string>> = Object.freeze({
  normal: "طبيعي",
  suspicious: "مشبوه",
  insufficient: "لا توجد بيانات كافية",
  unavailable: "غير متاح الآن",
});

const TIMES = { zero: null, one: "مرة واحدة", two: "مرتين", few: "مرات", many: "مرة" };
const DEVICES = { zero: null, one: "جهاز جديد", two: "جهازان جديدان", few: "أجهزة جديدة", many: "جهازًا جديدًا" };
const NETWORKS = { zero: null, one: "شبكة واحدة", two: "شبكتين", few: "شبكات", many: "شبكة" };
const DOCS = { zero: "لا وثائق", one: "وثيقة واحدة", two: "وثيقتان", few: "وثائق", many: "وثيقة" };

export function judgeActivity(s: ActivitySignals | null, nowMs: number): ActivityLabel {
  if (!s) return { level: "unavailable", labelAr: ACTIVITY_LEVEL_AR.unavailable, reasons: [], facts: [], lastActivityAt: null };
  const T = ACTIVITY_THRESHOLDS;
  const reasons: string[] = [];

  if (s.flagReference) {
    const rules = s.flagRules.flatMap((r) => (Object.hasOwn(REVIEW_RULE_AR, r) ? [REVIEW_RULE_AR[r]] : []));
    reasons.push(`مراجعة مفتوحة في مراقب المكتبة (${s.flagReference})${rules.length ? `: ${rules.join("، ")}` : ""}`);
  }
  if (s.autoLocks7d > 0) reasons.push(`قفل آلي للمكتبة خلال آخر ٧ أيام (${countPhraseAr(s.autoLocks7d, TIMES)})`);
  if (s.autoSlow) reasons.push("إبطاء آلي للقراءة سارٍ الآن");
  const lockedAt = s.loginLockedAt ? Date.parse(s.loginLockedAt) : Number.NaN;
  if (Number.isFinite(lockedAt) && nowMs - lockedAt < T.loginLockHours * 3_600_000) {
    reasons.push("قُفل الدخول مؤقتًا بعد تكرار كلمة مرور خاطئة خلال آخر ٢٤ ساعة — قد تكون من شخص آخر");
  }
  if (s.newDevices24h >= T.newDevices24h) reasons.push(`${countPhraseAr(s.newDevices24h, DEVICES)} خلال ٢٤ ساعة`);
  if (s.addresses24h >= T.addresses24h) reasons.push(`قراءة المكتبة من ${countPhraseAr(s.addresses24h, NETWORKS)} خلال ٢٤ ساعة`);
  if (s.deviceSwaps30d >= T.deviceSwaps30d) reasons.push(`تبديل الجهاز المعتمد ${countPhraseAr(s.deviceSwaps30d, TIMES)} خلال ٣٠ يومًا`);

  const level: ActivityLevel = reasons.length ? "suspicious" : s.hasRecords ? "normal" : "insufficient";
  const facts = s.hasRecords
    ? [
        `المكتبة في آخر ٢٤ ساعة: ${countPhraseAr(s.docs24h, DOCS)}، ${toArabicDigits(s.requests24h)} طلب، ${toArabicDigits(s.searches24h)} بحث`,
        `جلسات القراءة: ${toArabicDigits(s.sessions24h)} · الشبكات: ${toArabicDigits(s.addresses24h)} · أجهزة جديدة: ${toArabicDigits(s.newDevices24h)}`,
      ]
    : [];
  return { level, labelAr: ACTIVITY_LEVEL_AR[level], reasons, facts, lastActivityAt: s.lastActivityAt };
}

// ── the row ─────────────────────────────────────────────────────────────────

const count = (v: unknown): number | null => {
  const n = typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v;
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : null;
};
const text = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** One row of account_activity_signals; null when it is not one (the label is then «غير متاح الآن»). */
export function activitySignalsFromRow(row: unknown): ActivitySignals | null {
  if (typeof row !== "object" || row === null) return null;
  const r = row as Record<string, unknown>;
  const numbers = [r.auto_locks_7d, r.new_devices_24h, r.device_swaps_30d, r.sessions_24h, r.addresses_24h, r.requests_24h, r.docs_24h, r.searches_24h].map(count);
  if (numbers.some((n) => n === null) || typeof r.has_records !== "boolean" || typeof r.auto_slow !== "boolean") return null;
  const [autoLocks7d, newDevices24h, deviceSwaps30d, sessions24h, addresses24h, requests24h, docs24h, searches24h] = numbers as number[];
  return {
    flagReference: text(r.flag_reference),
    flagRules: Array.isArray(r.flag_rules) ? r.flag_rules.filter((x): x is string => typeof x === "string") : [],
    autoLocks7d,
    autoSlow: r.auto_slow,
    loginLockedAt: text(r.login_locked_at),
    newDevices24h,
    deviceSwaps30d,
    sessions24h,
    addresses24h,
    requests24h,
    docs24h,
    searches24h,
    lastActivityAt: text(r.last_activity_at),
    hasRecords: r.has_records,
  };
}
