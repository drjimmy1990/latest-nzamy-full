/**
 * libraryCounter.ts — the public counter of /laws-offer, /laws and /founder
 * (owner package v4.5, 1 Dec 2026, file 04 §1 and file 00 §4; batch l21).
 *
 * The number itself is the server's: GET /api/v1/public/library-counter →
 * `{ library: { count }, founder: { count, cap } }`, computed in SQL by
 * public.library_counter_public() (20261220_40). This module only reads that
 * answer defensively and writes the sentence; a missing or malformed number
 * hides the band — it is never replaced by a number typed here.
 *
 * The admin settings (super admin only, settings.write) are validated here
 * too: libraryCounterSettingsIssue().
 *
 * Pure: relative imports only, so `node --test` loads it.
 */

import { countPhraseAr, toArabicDigits } from "../services/arabicCount.ts";
import { staffCan, type StaffWho } from "../auth/staffRoles.ts";

export const LIBRARY_COUNTER_ENDPOINT = "/api/v1/public/library-counter";

export interface LibraryCounterReply {
  library: { count: number } | null;
  founder: { count: number; cap: number } | null;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function wholeCount(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 10_000_000 ? v : null;
}

/** The route's body (or the SQL's jsonb) read defensively: anything off → null for that counter. */
export function parseLibraryCounter(body: unknown): LibraryCounterReply {
  if (!isRecord(body)) return { library: null, founder: null };
  const lib = isRecord(body.library) ? wholeCount(body.library.count) : null;
  let founder: LibraryCounterReply["founder"] = null;
  if (isRecord(body.founder)) {
    const count = wholeCount(body.founder.count);
    const cap = wholeCount(body.founder.cap);
    if (count !== null && cap !== null && count <= cap) founder = { count, cap };
  }
  return { library: lib === null ? null : { count: lib }, founder };
}

/**
 * l26 (review): how long one answer of library_counter_public() is kept —
 * the owner's 60–120 s (the route's `max-age=60`).
 */
export const LIBRARY_COUNTER_MEMO_MS = 60_000;

export interface LibraryCounterReaderDeps {
  /** One call of public.library_counter_public() (the SQL is volatile: it ticks both counters). */
  call: () => PromiseLike<{ data: unknown; error: unknown }>;
  /** The clock (tests inject one). */
  now?: () => number;
  /** An error or a throw; an empty or malformed answer is not reported. */
  onFailure?: (reason: unknown) => void;
}

/**
 * l26 (review): the one cached reader of the counter. A good answer is kept
 * for LIBRARY_COUNTER_MEMO_MS; reads while a call is running share it; a
 * failure or an answer with no counter is null and never kept, so the next
 * read calls again. The SQL never answers lower, so a newer copy never shows
 * a smaller number. libraryCounterServer.ts holds the process's one instance
 * (the public route, the offers and «مساعد نظامي» all read it).
 */
export function createLibraryCounterReader(deps: LibraryCounterReaderDeps): () => Promise<LibraryCounterReply | null> {
  const now = deps.now ?? Date.now;
  let memo: { at: number; body: LibraryCounterReply } | null = null;
  let inFlight: Promise<LibraryCounterReply | null> | null = null;

  async function callOnce(): Promise<LibraryCounterReply | null> {
    const startedAt = now();
    try {
      const { data, error } = await deps.call();
      if (error) {
        deps.onFailure?.(error);
        return null;
      }
      const body = parseLibraryCounter(data);
      if (body.library === null && body.founder === null) return null;
      memo = { at: startedAt, body };
      return body;
    } catch (err) {
      deps.onFailure?.(err);
      return null;
    }
  }

  return () => {
    if (memo && now() - memo.at < LIBRARY_COUNTER_MEMO_MS) return Promise.resolve(memo.body);
    if (!inFlight) {
      inFlight = callOnce().finally(() => {
        inFlight = null;
      });
    }
    return inFlight;
  };
}

/** ١٢٣٤ → ١٬٢٣٤ (the Arabic thousands separator), digits already Arabic-Indic. */
function groupArabic(s: string): string {
  return s.replace(/[٠-٩]{4,}/g, (run) => run.replace(/\B(?=([٠-٩]{3})+(?![٠-٩]))/g, "٬"));
}

/** The number written for a heading: Arabic-Indic, grouped. */
export function counterNumberAr(n: number): string {
  return groupArabic(toArabicDigits(Math.max(0, Math.floor(n))));
}

/**
 * «انضم إلى {N} محامٍ ومكتبٍ في مكتبة نظامي القانونية» — the owner's sentence
 * (file 04 §1 ج1), with the counted noun in the form Arabic needs for N
 * (٧٦ محامياً ومكتباً, ١٠٠ محامٍ ومكتبٍ, ١٠٥ محامين ومكاتب). null below 1.
 */
export function libraryCounterSentenceAr(count: number): string | null {
  if (!Number.isFinite(count) || count < 1) return null;
  const phrase = countPhraseAr(count, {
    zero: null,
    one: "محامٍ واحد",
    two: "محاميَين",
    few: "محامين ومكاتب",
    many: "محامياً ومكتباً",
    hundreds: "محامٍ ومكتبٍ",
  });
  if (!phrase) return null;
  return `انضم إلى ${groupArabic(phrase)} في مكتبة نظامي القانونية`;
}

/**
 * /founder (file 04 §1 ب4 / ج3): the founder count. The joined count ONLY —
 * never «من أصل ١٬٠٩٦» (l21 fixer, review M2): the seats left and the cap
 * stay the hero meter's (the real founder_seat_summary), and this band is
 * mounted away from it, so the page never shows a second, competing fraction
 * next to the real remaining seats. `cap` still bounds a valid count.
 */
export function founderCounterSentenceAr(count: number, cap: number): string | null {
  if (!Number.isFinite(count) || !Number.isFinite(cap) || count < 1 || cap < 1 || count > cap) return null;
  return `عدد المحامين المؤسسين المنضمين حتى الآن: ${counterNumberAr(count)}`;
}

/** What /founder shows in its hero meter (l23): one founder number, two readings. */
export interface FounderSeatsShown {
  /** «المنضمون» — the founder counter's number; null when only the sold-out state is known. */
  joined: number | null;
  /** «المقاعد المتبقية». */
  left: number;
  /** The seat capacity («من ١٬٠٩٦»). */
  total: number;
}

/**
 * l23 (owner replies of 1 Dec 2026, س٢٥ + س٢٦): /founder shows «المنضمون» AND
 * «المقاعد المتبقية = السقف − العدد» from the SAME founder counter
 * (library_counter_public(): base_offset 38 + the stored 1–5 steps + the real
 * paid seats while those stay under crossover_threshold 150; the real count
 * after it; never down; frozen while the sale is closed) — so the page never
 * shows «١٬٠٩٦ من ١٬٠٩٦» beside «٣٨ منضماً». Display only: the seat
 * reservation (founder_reserve_seat) and the sold-out state are the server's
 * REAL seats (`real` = GET /api/v1/campaigns/active → founder_seat_summary),
 * never this number.
 *
 *   - the real seats are gone (real.seatsLeft === 0) → left 0, whatever the
 *     counter says;
 *   - no counter number → null: the meter hides the seat line rather than
 *     fall back to the real «١٬٠٩٦ من ١٬٠٩٦» (owner س٢٥);
 *   - otherwise left = cap − count, and never more than the real seats left
 *     (a live reservation holds a seat the counter does not count).
 * The counter is ≥ 1 (parseLibraryCounter) and the SQL keeps it ≤ cap − 1
 * while a seat is free, so «left = total» never happens.
 */
export function founderSeatsShown(
  counter: { count: number; cap: number } | null,
  real: { seatsLeft: number | null; seatsTotal: number | null },
): FounderSeatsShown | null {
  const realTotal = real.seatsTotal !== null && Number.isInteger(real.seatsTotal) && real.seatsTotal > 0 ? real.seatsTotal : null;
  const valid =
    counter !== null &&
    Number.isInteger(counter.count) &&
    Number.isInteger(counter.cap) &&
    counter.cap >= 1 &&
    counter.count >= 1 &&
    counter.count <= counter.cap;
  if (real.seatsLeft === 0) {
    const total = realTotal ?? (valid ? counter!.cap : null);
    return total === null ? null : { joined: valid ? Math.min(counter!.count, total) : null, left: 0, total };
  }
  if (!valid) return null;
  const total = counter!.cap;
  const joined = counter!.count;
  let left = total - joined;
  if (real.seatsLeft !== null && Number.isInteger(real.seatsLeft) && real.seatsLeft >= 0) left = Math.min(left, real.seatsLeft);
  return { joined, left: Math.max(0, left), total };
}

/**
 * l23 (owner س٢٦: «يثبت عند آخر رقم دون نزول»): the next founder reply on an
 * open /founder page — never below the one already shown (a stale cached
 * copy), and a failed read (null) keeps the last good one.
 */
export function founderCounterNeverDown(
  prev: LibraryCounterReply["founder"],
  next: LibraryCounterReply["founder"],
): LibraryCounterReply["founder"] {
  if (next === null) return prev;
  if (prev !== null && prev.cap === next.cap && next.count < prev.count) return prev;
  return next;
}

/**
 * /laws (file 04 §1 ج2): the call to act under the sentence — the LAWYER30
 * month only while it is live, and only to a visitor or a lawyer (the coupon
 * is the licensed lawyer's, Art. 18; l21 fixer, review L9). Any other
 * account type, or a viewer not known yet, gets the plans link.
 *
 * l24 (owner replies of 1–2 Dec 2026, item ١١ place ٥): the link names the
 * month AND the free memo at ٠ ر.س — but the memo only to whom it is really
 * given: a visitor (signed out), or a signed-in lawyer whose founder seat was
 * read and is absent (`founderSeat === false`). A founder-seat holder
 * (20261220_20 gives him no memo credit), or a lawyer whose seat is not
 * known yet, gets the month alone.
 */
export const LAWS_CTA_PLANS = { text: "اطّلع على باقات المكتبة", href: "/laws/subscribe" } as const;

export function lawsCounterCta(
  lawyer30Live: boolean,
  couponCode: string | null,
  viewer: { signedIn: boolean; userType: string | null; founderSeat?: boolean | null } | null = null,
): { text: string; href: string } {
  const lawyerAudience = viewer !== null && (!viewer.signedIn || viewer.userType === "lawyer");
  if (lawyer30Live && couponCode && lawyerAudience) {
    const memo = !viewer.signedIn || viewer.founderSeat === false;
    return {
      text: memo ? `فعّل شهرك ومذكرتك المجانية (٠ ر.س) بكوبون ${couponCode}` : `فعّل شهرك المجاني (٠ ر.س) بكوبون ${couponCode}`,
      href: "/laws-offer",
    };
  }
  return { ...LAWS_CTA_PLANS };
}

// ── the super admin's settings (platform_settings library_counter / founder_counter) ──

export const LIBRARY_COUNTER_SETTING_KEYS = { library: "library_counter", founder: "founder_counter" } as const;

/**
 * l21 fixer (correctness L4; owner file 04 §1 ب: «حكرٌ على super_admin فقط،
 * ممنوع على partner_ops»): the counter's settings rows leave
 * GET /api/v1/admin/settings only for who may edit them. By role that is the super
 * admin alone; since owner v9 (OWN16-02, 16 Dec 2026) he may give «الإعدادات» to a
 * member by name, and the rule is the one of /api/v1/admin/library-counter:
 * settings.write, in the library area.
 */
export function adminSettingVisible(key: string, who: StaffWho): boolean {
  if (key === LIBRARY_COUNTER_SETTING_KEYS.library || key === LIBRARY_COUNTER_SETTING_KEYS.founder) {
    return staffCan(who, "settings.write") && staffCan(who, "library.admin");
  }
  return true;
}
export type LibraryCounterName = keyof typeof LIBRARY_COUNTER_SETTING_KEYS;

export interface LibraryCounterSettings {
  base_offset: number;
  step_days: number;
  step_min: number;
  step_max: number;
  crossover_threshold: number;
  launch_at: string;
}

const INT_FIELDS: ReadonlyArray<[keyof LibraryCounterSettings, number, number, string]> = [
  ["base_offset", 0, 999_999, "رقم البداية"],
  ["step_days", 1, 365, "طول الدورة بالأيام"],
  ["step_min", 0, 100, "أقل زيادة"],
  ["step_max", 0, 100, "أعلى زيادة"],
  ["crossover_threshold", 0, 9_999_999, "عتبة الانتقال إلى العدد الحقيقي"],
];

/**
 * null when `value` is a complete, valid settings object; else the Arabic
 * reason. Every field is required (the card always sends all six), integers
 * only, step_min <= step_max, launch_at an ISO instant with its offset.
 */
export function libraryCounterSettingsIssue(value: unknown): string | null {
  if (!isRecord(value)) return "الإعدادات غير صالحة.";
  const allowed = new Set<string>([...INT_FIELDS.map(([k]) => k), "launch_at"]);
  for (const k of Object.keys(value)) if (!allowed.has(k)) return `حقل غير معروف: ${k}`;
  for (const [key, min, max, label] of INT_FIELDS) {
    const v = value[key];
    if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
      return `${label} يجب أن يكون عدداً صحيحاً بين ${min} و ${max}.`;
    }
  }
  if ((value.step_min as number) > (value.step_max as number)) return "أقل زيادة يجب ألا تتجاوز أعلى زيادة.";
  const launch = value.launch_at;
  if (
    typeof launch !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(launch) ||
    !Number.isFinite(Date.parse(launch))
  ) {
    return "تاريخ البداية يجب أن يكون وقتاً كاملاً بمنطقته الزمنية (مثل 2026-12-01T00:00:00+03:00).";
  }
  return null;
}
