/**
 * accountFacts.ts — LIVE-29-01 part 2 + LIVE-29-02 (owner live test of 29 Nov
 * 2026, batch l20): what the admin screens /dashboard/admin/entitlements and
 * /dashboard/admin/users say about one account, in ONE place.
 *
 * The facts come from public.admin_account_facts (20261215_71, service role
 * only; read in ./accountFactsServer.ts): created / last sign-in, whether the
 * mobile is confirmed, how many other accounts hold the same number, the
 * current library grant, and the balance the library gate counts.
 *
 * ONE balance formula (LIVE-29-02): the wallet (points_lots not expired) +
 * the founder's library-question credits × 5 = the total the library gate
 * counts (the same sum library_grant_points_topup and pointsGateServer.ts
 * use). The card shows all three, so «النقاط: 0» never sits beside a banner
 * that says the minimum was reached.
 *
 * l20 fixer (review F7): the gate's minimum shown is the one the server
 * APPLIES (pointsGate.effectiveLibraryMinPoints — fixed at 0 since L20-02),
 * never the stored setting the RPC still returns: a value saved through the
 * generic settings route cannot make the card claim a gate that is not there.
 *
 * Pure: relative imports only, so `node --test` loads it.
 */
import { effectiveLibraryMinPoints } from "../library/pointsGate.ts";

/** Each founder library-question credit counts this many points at the gate (pointsGate.ts LIBRARY_CREDIT_POINTS). */
export const LIBRARY_CREDIT_POINTS_AT_GATE = 5;

export interface AccountFacts {
  createdAt: string | null;
  lastSignInAt: string | null;
  phoneVerifiedAt: string | null;
  /** Other accounts holding the same (folded) number. */
  phoneSharedWith: number;
  /** …of which have confirmed it. */
  phoneSharedConfirmed: number;
  libraryPlanRef: string | null;
  /** The grant above is running now (else it is the next one, waiting). */
  libraryActive: boolean;
  /** The end of the stacked chain of grants. */
  libraryEndsAt: string | null;
  walletPoints: number;
  libraryCredits: number;
  /** The minimum the gate applies (effectiveLibraryMinPoints, 0 since L20-02); 0 = the gate is off. */
  libraryMinPoints: number;
}

const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
const nat = (v: unknown): number => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : 0;
};

/** The RPC's rows → facts by user id; anything that is not a row with a user_id is skipped. */
export function parseAccountFactsRows(data: unknown): Map<string, AccountFacts> {
  const out = new Map<string, AccountFacts>();
  if (!Array.isArray(data)) return out;
  for (const raw of data) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const id = str(r.user_id);
    if (!id) continue;
    out.set(id, {
      createdAt: str(r.created_at),
      lastSignInAt: str(r.last_sign_in_at),
      phoneVerifiedAt: str(r.phone_verified_at),
      phoneSharedWith: nat(r.phone_shared_with),
      phoneSharedConfirmed: nat(r.phone_shared_confirmed),
      libraryPlanRef: str(r.library_plan_ref),
      libraryActive: r.library_active === true,
      libraryEndsAt: str(r.library_ends_at),
      walletPoints: nat(r.wallet_points),
      libraryCredits: nat(r.library_credits),
      // the applied gate, not r.library_min_points (the stored setting) — review F7
      libraryMinPoints: effectiveLibraryMinPoints(),
    });
  }
  return out;
}

/** PGRST202 / 42883: 20261215_71 has not run yet (the screens show «—»). */
export function accountFactsMissing(code: string | null | undefined): boolean {
  return code === "PGRST202" || code === "42883";
}

/* ── words ───────────────────────────────────────────────────────────────── */

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
export const arNum = (n: number): string => String(n).replace(/\d/g, (d) => AR_DIGITS[Number(d)]);

/** «٥ نقاط» / «نقطة واحدة» / «٢٥ نقطة» — the plain count with the right word. */
export function pointsAr(n: number): string {
  if (n === 1) return "نقطة واحدة";
  if (n === 2) return "نقطتان";
  if (n >= 3 && n <= 10) return `${arNum(n)} نقاط`;
  return `${arNum(n)} نقطة`;
}

/** The phone badge (owner: «✅ جوال مؤكّد» / «⏳ جوال غير مؤكّد»); null with no number. */
export function phoneBadgeAr(phone: string | null | undefined, facts: AccountFacts | null | undefined): { label: string; confirmed: boolean } | null {
  if (!phone || !String(phone).trim()) return null;
  if (!facts) return null;
  return facts.phoneVerifiedAt ? { label: "✅ جوال مؤكّد", confirmed: true } : { label: "⏳ جوال غير مؤكّد", confirmed: false };
}

/** The warning when the number is held by other accounts; null when it is not. */
export function phoneSharedWarningAr(facts: AccountFacts | null | undefined): string | null {
  if (!facts || facts.phoneSharedWith <= 0) return null;
  const n = facts.phoneSharedWith;
  const others = n === 1 ? "حساب آخر" : n === 2 ? "حسابين آخرين" : `${arNum(n)} حسابات أخرى`;
  const confirmed = facts.phoneSharedConfirmed > 0 ? `، ${facts.phoneSharedConfirmed === n ? (n === 1 ? "وهو مؤكَّد" : "كلها مؤكَّدة") : `منها ${arNum(facts.phoneSharedConfirmed)} مؤكَّد`}` : "";
  return `⚠️ هذا الجوال مسجَّل أيضاً في ${others}${confirmed} — تأكّد من الحساب الصحيح قبل المنح.`;
}

/** «١٢ نوفمبر ٢٠٢٦» in Riyadh time; «—» for nothing. */
export function adminDateAr(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("ar-SA", { calendar: "gregory", timeZone: "Asia/Riyadh", day: "numeric", month: "long", year: "numeric" });
}

/** The current library subscription in one line. */
export function libraryLineAr(facts: AccountFacts | null | undefined, planLabel: (ref: string) => string = (r) => r): string {
  if (!facts) return "—";
  if (!facts.libraryPlanRef || !facts.libraryEndsAt) return "لا اشتراك مكتبة ساري";
  const label = planLabel(facts.libraryPlanRef);
  return facts.libraryActive
    ? `${label} — ساري حتى ${adminDateAr(facts.libraryEndsAt)}`
    : `${label} — يبدأ لاحقاً، وينتهي ${adminDateAr(facts.libraryEndsAt)}`;
}

export interface BalanceBreakdown {
  wallet: number;
  credits: number;
  creditPoints: number;
  /** wallet + credits × 5 — what the library gate counts. */
  gateTotal: number;
  minPoints: number;
  gateOff: boolean;
}

/** LIVE-29-02: the one formula. */
export function balanceBreakdown(facts: AccountFacts): BalanceBreakdown {
  const creditPoints = facts.libraryCredits * LIBRARY_CREDIT_POINTS_AT_GATE;
  return {
    wallet: facts.walletPoints,
    credits: facts.libraryCredits,
    creditPoints,
    gateTotal: facts.walletPoints + creditPoints,
    minPoints: facts.libraryMinPoints,
    gateOff: facts.libraryMinPoints <= 0,
  };
}

/** The gate's line under the balance: off, reached, or short by how much. */
export function gateLineAr(b: BalanceBreakdown): string {
  if (b.gateOff) return "بوابة نقاط المكتبة مطفأة: قراءة المكتبة لا تحتاج نقاطاً، والنقاط لمساعد المكتبة الذكي.";
  return b.gateTotal >= b.minPoints
    ? `المحتسب لبوابة المكتبة ${pointsAr(b.gateTotal)} — بلغ الحد الأدنى (${pointsAr(b.minPoints)}).`
    : `المحتسب لبوابة المكتبة ${pointsAr(b.gateTotal)} — دون الحد الأدنى (${pointsAr(b.minPoints)}).`;
}

/**
 * The admin's banner after «منح المكتبة»: the grant, then what happened to
 * the points with the REAL reason (LIVE-29-02). `raw` is the grant route's
 * `pointsTopup` (library_grant_points_topup's answer, or absent when the
 * route no longer tops up — L20-02); `minPoints` is the gate's minimum read
 * with the refreshed facts (null when unknown).
 */
export function libraryGrantPointsLineAr(raw: unknown, minPoints: number | null): string | null {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  const status = r ? r.status : undefined;
  const points = r ? nat(r.points) : 0;
  const before = r ? nat(r.balance_before) : 0;
  const min = r && nat(r.min_points) > 0 ? nat(r.min_points) : minPoints;
  switch (status) {
    case "credited":
      return points > 0 ? `وأُضيفت إلى رصيد محفظته ${pointsAr(points)} لمساعد المكتبة` : null;
    case "not_needed":
      return min && min > 0
        ? `ولم تُضف نقاط: رصيده المحتسب لبوابة المكتبة (نقاط المحفظة + أسئلة المكتبة × ٥) ${pointsAr(before)}، وهو يبلغ الحد الأدنى ${pointsAr(min)}`
        : "ولم تُضف نقاط: رصيده المحتسب لبوابة المكتبة (نقاط المحفظة + أسئلة المكتبة × ٥) يبلغ الحد الأدنى";
    case "gate_off":
      return "ولم تُضف نقاط: بوابة نقاط المكتبة مطفأة، فقراءة المكتبة لا تحتاج نقاطاً";
    case "not_installed":
      return "ولم تُضف نقاط: ملف قاعدة البيانات 20261209_50 لم يُشغَّل بعد";
    case "failed":
      return "وتعذّرت إضافة النقاط إلى رصيده، فبقي رصيده كما كان";
    default:
      // No top-up asked (the route stopped topping up, L20-02): say why only when it is known.
      return minPoints === 0 ? "ولم تُضف نقاط: قراءة المكتبة لا تحتاج نقاطاً، والنقاط لمساعد المكتبة الذكي فقط" : null;
  }
}
