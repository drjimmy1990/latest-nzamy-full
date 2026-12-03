/**
 * libraryTrialOffer.ts — the visitor side of the LAWYER30 «شهر مجاناً» library
 * campaign (owner package of 28 Nov 2026: spec v3.4 §2 items ٣ / ٤ / ٦, the
 * conflict map §3, and «03_نص_صفحة_الهبوط…» §1–§2). Batch l20, builder
 * «campaignui».
 *
 *   - The campaign row (dates, coupon) is the campaign builder's table
 *     public.verified_library_trial_campaign (20261215_10, slug
 *     library_30d_launch_v3): GET /api/v1/campaigns/library-trial reads it and
 *     answers it through `libraryTrialFromRow` with the server's clock.
 *   - The countdown counts to `endsAt` on the SERVER's clock (the offset
 *     between the route's `serverNow` and the device's clock), so a device
 *     clock set forward or back does not move it (T-LIB30-06).
 *   - The guest popup: only on `/` and `/laws` (exactly), after 5 seconds or
 *     40 % of the page scrolled, once per browser session (T-LIB30-09 / -10).
 *   - /laws-offer's states (spec §3 row «/laws-offer»): guest, waiting for the
 *     licence, a verified advocate who may activate, a lawyer whose library
 *     is already open, an account the offer is not for (Article 18), and the
 *     campaign closed / not running.
 *
 * Nothing here activates anything: the activation is the campaign builder's
 * checkout path (`lib-m1` + LAWYER30 through freeActivation and
 * redeem_verified_lawyer_trial_coupon); this module only builds the link.
 *
 * Pure: relative imports only, so `node --test` loads it.
 */
import { quote, PAYABLE_ITEMS, type PayableItem } from "../payments/catalog.ts";
import { amountAr } from "../founder/landingCopy.ts";
import { DEFAULT_FREE_QUESTIONS } from "../points/pointsSettings.ts";
import { FOUNDER_LIBRARY_POINTS_PER_QUESTION } from "../membership/founderPlan.ts";
import { toArabicDigits } from "../services/arabicCount.ts";
import { FREE_MAIN_AR, FREE_SUB_AR, INSTEAD_OF_AR } from "./lawsOfferV4.ts";

// ── fixed names (spec §4) ──────────────────────────────────────────────────

export const LIBRARY_TRIAL_CAMPAIGN_SLUG = "library_30d_launch_v3";
export const LIBRARY_TRIAL_COUPON = "LAWYER30";
/** The monthly library plan the coupon takes to 0.00 (the campaign builder adds it to the book). */
export const LIBRARY_TRIAL_PLAN = "lib-m1";
export const LAWS_OFFER_PATH = "/laws-offer";
export const LIBRARY_TRIAL_ENDPOINT = "/api/v1/campaigns/library-trial";

/** The one-click activation: the monthly plan, once, with the coupon (checkout path of the campaign builder). */
export const LIBRARY_TRIAL_ACTIVATE_HREF = `/checkout?item=${LIBRARY_TRIAL_PLAN}&billing=once&coupon=${LIBRARY_TRIAL_COUPON}`;
/**
 * A guest registers as a lawyer first (the provider signup, lawyer card
 * preselected); once his licence is verified the sign-up brings him back to
 * the offer (l24, owner ١٣: `next`, read by src/lib/lawyerSignup/afterVerify.ts).
 */
export const LIBRARY_TRIAL_REGISTER_HREF = `/register/provider?type=lawyer&next=${LAWS_OFFER_PATH}`;
/** A lawyer whose licence is not verified yet finishes it here, and comes back to the offer once verified (l24, owner ١٣: `next`). */
export const LICENCE_VERIFY_HREF = `/register/provider/verify?next=${encodeURIComponent(LAWS_OFFER_PATH)}`;

/** The welcome questions a new lawyer already has (free_questions_by_account_type, kept at 10 — spec v3.4). */
export const WELCOME_QUESTIONS = DEFAULT_FREE_QUESTIONS.lawyer ?? 10;
/** …and what they are worth in points (5 points a library-assistant question). */
export const WELCOME_QUESTIONS_POINTS = WELCOME_QUESTIONS * FOUNDER_LIBRARY_POINTS_PER_QUESTION;

/** The owner's refusal (03 §1, state ٥), word for word. */
export const ARTICLE_18_REFUSAL_AR =
  "نعتذر منك — عرض الشهر المجاني (LAWYER30) وباقة المحامي المؤسس مخصّصان حصراً للمحامين المرخّصين الممارسين التزاماً بالمادة ١٨ من نظام المحاماة السعودي. لا تشمل هذه الحملة حسابات المستشارين أو الأفراد أو المنشآت غير المرخّصة محاماة.";

/**
 * The guest popup's words (03 §2). The days come from the campaign row, the
 * value from the books, never typed.
 *
 * l24 (owner replies of 1–2 Dec 2026, item ١١ place ١ — the live popup still
 * said «وفّر ١٬١٩٩ ر.س», the old lib-m1-only figure): the FIRST and biggest
 * line is «مجاناً بالكامل — ٠ ر.س» (badge) with «بلا بطاقة بنكية ولا تجديد
 * تلقائي» under it; the title names the month AND the free memo at ٠ ر.س; the
 * value, when the book sells lib-m1, is the whole offer's
 * (lawsOfferSaving().totalAr: lib-m1 + the dearest memo kind) as «بدلاً من حتى
 * …» — never lib-m1 alone. The popup is for signed-OUT visitors only, so no
 * founder-seat holder is promised the memo here.
 */
export function guestPopupCopy(saving: { totalAr: string } | null, trialDays: number) {
  const days = toArabicDigits(trialDays);
  return {
    badge: FREE_MAIN_AR,
    badgeSub: FREE_SUB_AR,
    title: "⚖️ هدية المحامي المرخّص — شهر مكتبة + مذكرة مجانية (٠ ر.س)",
    /** «بدلاً من حتى» + the struck value; null without a sold lib-m1 (no amount named). */
    insteadOf: saving ? { lead: INSTEAD_OF_AR, amount: `${saving.totalAr} ر.س` } : null,
    body: `جرّب المكتبة القانونية السعودية المنقّحة + الإحالات الحيّة + صياغة مذكرة قانونية مجانية لأي نوع + ${toArabicDigits(WELCOME_QUESTIONS)} أسئلة ترحيبية للباحث الذكي، مجاناً لمدة ${days} يوماً بكوبون ${LIBRARY_TRIAL_COUPON} — بدون بطاقة بنكية ولا تجديد تلقائي.`,
    cta: "فعّل الشهر والمذكرة مجاناً (٠ ر.س) ←",
    later: "لاحقاً",
  };
}

export const CAMPAIGN_ENDED_AR = "انتهت موجة الشهر المجاني";

// ── the campaign row → what a visitor may see ──────────────────────────────

export type LibraryTrialState = "pre" | "live" | "ended";

export interface LibraryTrialCampaign {
  slug: string;
  couponCode: string;
  startsAt: string;
  endsAt: string;
  trialDays: number;
  state: LibraryTrialState;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function instant(v: unknown): number | null {
  if (typeof v !== "string" || v.length === 0) return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * The spec's row (slug, coupon_code, trial_days, starts_at, ends_at,
 * is_active) → the campaign as the server's clock sees it, or null for no
 * usable row. A row the admin switched off (is_active false) reads as ended,
 * like the redeem function, which refuses it.
 */
export function libraryTrialFromRow(row: unknown, nowMs: number): LibraryTrialCampaign | null {
  if (!isObject(row)) return null;
  const startsMs = instant(row.starts_at);
  const endsMs = instant(row.ends_at);
  if (startsMs === null || endsMs === null || endsMs <= startsMs || !Number.isFinite(nowMs)) return null;
  const coupon = typeof row.coupon_code === "string" ? row.coupon_code.trim() : "";
  const slug = typeof row.slug === "string" ? row.slug : "";
  const days = row.trial_days;
  if (!coupon || !slug || typeof days !== "number" || !Number.isInteger(days) || days <= 0) return null;
  const state: LibraryTrialState =
    row.is_active !== true || nowMs > endsMs ? "ended" : nowMs < startsMs ? "pre" : "live";
  return {
    slug,
    couponCode: coupon,
    startsAt: new Date(startsMs).toISOString(),
    endsAt: new Date(endsMs).toISOString(),
    trialDays: days,
    state,
  };
}

/** GET /api/v1/campaigns/library-trial's answer, read defensively in the browser. */
export interface LibraryTrialReply {
  campaign: LibraryTrialCampaign | null;
  /** The server's clock when it answered (ISO). */
  serverNow: string | null;
}

export function libraryTrialFromApi(body: unknown): LibraryTrialReply {
  if (!isObject(body)) return { campaign: null, serverNow: null };
  const serverNow = instant(body.serverNow) === null ? null : (body.serverNow as string);
  const c = body.campaign;
  if (!isObject(c)) return { campaign: null, serverNow };
  const state = c.state;
  if (state !== "pre" && state !== "live" && state !== "ended") return { campaign: null, serverNow };
  if (instant(c.endsAt) === null || instant(c.startsAt) === null) return { campaign: null, serverNow };
  if (typeof c.couponCode !== "string" || typeof c.slug !== "string" || typeof c.trialDays !== "number") {
    return { campaign: null, serverNow };
  }
  return {
    campaign: {
      slug: c.slug,
      couponCode: c.couponCode,
      startsAt: c.startsAt as string,
      endsAt: c.endsAt as string,
      trialDays: c.trialDays,
      state,
    },
    serverNow,
  };
}

// ── the countdown (T-LIB30-06) ─────────────────────────────────────────────

/**
 * serverNow − device clock at the moment the answer arrived (0 when the server
 * sent no clock). `ageSeconds` is the response's `Age` header: the route's
 * answer may come from a cache up to 10 s old, so its serverNow is that much
 * behind.
 */
export function clockOffsetMs(serverNow: string | null, receivedAtMs: number, ageSeconds: unknown = 0): number {
  const s = instant(serverNow);
  if (s === null || !Number.isFinite(receivedAtMs)) return 0;
  const age = typeof ageSeconds === "string" ? Number(ageSeconds) : ageSeconds;
  const ageMs = typeof age === "number" && Number.isFinite(age) && age > 0 && age < 3600 ? age * 1000 : 0;
  return s + ageMs - receivedAtMs;
}

export interface CountdownParts {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  /** The end has passed: the activation is closed. */
  done: boolean;
}

/** What is left until `endsAt`, on the server's clock (`deviceNowMs + offsetMs`). */
export function countdownParts(endsAt: string, deviceNowMs: number, offsetMs = 0): CountdownParts {
  const end = instant(endsAt);
  const left = end === null ? 0 : Math.max(0, Math.floor((end - (deviceNowMs + offsetMs)) / 1000));
  return {
    days: Math.floor(left / 86_400),
    hours: Math.floor((left % 86_400) / 3_600),
    minutes: Math.floor((left % 3_600) / 60),
    seconds: left % 60,
    done: left === 0,
  };
}

/** «٠٩» — two Arabic-Indic digits (days may be more). */
export function twoDigitsAr(n: number): string {
  return toArabicDigits(String(Math.max(0, Math.floor(n))).padStart(2, "0"));
}

// ── the guest popup (T-LIB30-09 / -10) ─────────────────────────────────────

/** The only pages the guest popup may open on (spec §2 item ٣): exactly these. */
export const GUEST_POPUP_PATHS: readonly string[] = Object.freeze(["/", "/laws"]);

export function guestPopupAllowedOnPath(pathname: string | null | undefined): boolean {
  if (typeof pathname !== "string" || pathname.length === 0) return false;
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return GUEST_POPUP_PATHS.includes(p);
}

export const GUEST_POPUP_DELAY_MS = 5_000;
export const GUEST_POPUP_SCROLL_RATIO = 0.4;
/** sessionStorage key — once per browser session (per campaign). */
export const GUEST_POPUP_SESSION_PREFIX = "nzamy_guest_offer_";

/** 5 seconds on the page, or 40 % of it scrolled — whichever comes first. */
export function guestPopupDue(elapsedMs: number, scrollRatio: number): boolean {
  return elapsedMs >= GUEST_POPUP_DELAY_MS || scrollRatio >= GUEST_POPUP_SCROLL_RATIO;
}

/** How far down the page is scrolled, 0…1 (a page shorter than the window counts as 0). */
export function scrollRatioOf(scrollY: number, viewportHeight: number, documentHeight: number): number {
  const room = documentHeight - viewportHeight;
  if (!(room > 0)) return 0;
  return Math.min(1, Math.max(0, scrollY / room));
}

// ── /laws-offer's state (spec §3) ──────────────────────────────────────────

export type LawsOfferAudience =
  | "loading"
  /** not signed in */
  | "guest"
  /** signed in, but the offer is not for this account (Article 18) */
  | "ineligible"
  /** an advocate lawyer whose licence is not verified yet */
  | "pending"
  /** a verified advocate lawyer */
  | "verified"
  /** the account state could not be read */
  | "unknown";

export function lawsOfferAudience(input: {
  userLoading: boolean;
  isLoggedIn: boolean;
  userType: string | null | undefined;
  practiceKind: string | null | undefined;
  verification: "verified" | "pending" | "unverified" | "unknown" | "loading";
}): LawsOfferAudience {
  if (input.userLoading) return "loading";
  if (!input.isLoggedIn) return "guest";
  if (input.userType !== "lawyer" || input.practiceKind === "consultant") return "ineligible";
  if (input.verification === "loading") return "loading";
  if (input.verification === "verified") return "verified";
  if (input.verification === "pending" || input.verification === "unverified") return "pending";
  return "unknown";
}

export type LawsOfferView =
  | "loading"
  | "guest"
  | "ineligible"
  | "pending"
  | "eligible"
  /** his library is already open (the trial, a plan or the founder membership) */
  | "active"
  | "closed"
  | "not_running"
  | "unknown"
  /** l20 fixer (review F6): he took this campaign's free month before (it ended) */
  | "redeemed";

/**
 * The page's state. The Article 18 refusal and an open library show whatever
 * the campaign; the rest needs the campaign live (a pre-start or missing
 * campaign is «not running», a past one «closed»).
 */
export function lawsOfferView(input: {
  audience: LawsOfferAudience;
  /** "loading" until the route answers; null = no campaign row. */
  campaign: LibraryTrialState | null | "loading";
  /** the verified lawyer's library access: null while it is read */
  libraryOpen: boolean | null;
}): LawsOfferView {
  const { audience, campaign } = input;
  if (audience === "loading") return "loading";
  if (audience === "ineligible") return "ineligible";
  if (audience === "unknown") return "unknown";
  if (audience === "verified") {
    if (input.libraryOpen === null) return "loading";
    if (input.libraryOpen) return "active";
  }
  if (campaign === "loading") return "loading";
  if (campaign === "ended") return "closed";
  if (campaign !== "live") return "not_running";
  if (audience === "guest") return "guest";
  if (audience === "pending") return "pending";
  return "eligible";
}

// ── l20 fixer (review F6): the signed-in viewer, as GET /api/v1/library/trial answers ──

/** The campaign builder's per-viewer state (libraryTrialCore.libraryTrialState). */
export const LIBRARY_TRIAL_VIEWER_ENDPOINT = "/api/v1/library/trial";

export type LibraryTrialViewerState =
  | "closed"
  | "guest"
  | "ineligible"
  | "verify"
  | "eligible"
  | "trial_active"
  | "redeemed"
  | "library_active";

const VIEWER_STATES: ReadonlySet<string> = new Set(["closed", "guest", "ineligible", "verify", "eligible", "trial_active", "redeemed", "library_active"]);

/**
 * The same words as the campaign's refusal at checkout
 * (libraryTrialCore.LIBRARY_TRIAL_ALREADY_AR; literal here, this module is
 * loaded by the browser — l20Campaign / l20-fixer tests pin them equal).
 */
export const LIBRARY_TRIAL_REDEEMED_AR = "سبق أن فعّلت الشهر المجاني للمكتبة على حسابك؛ العرض مرة واحدة لكل محامٍ.";

/**
 * l21 fixer (review L5 of correctness): the viewer holds a founder seat
 * (reserved / pending verification / active). Such a lawyer gets no LAWYER30
 * free memo credit (20261220_20: his seat brings six works), so /laws-offer
 * must not promise it to him. Anything but an explicit true → false.
 */
export function libraryTrialViewerFounderSeat(ok: boolean, body: unknown): boolean {
  return ok && isObject(body) && body.founderSeat === true;
}

/**
 * l24 (owner item ١١ place ٥): the seat as READ — true / false only when the
 * route answered and said so (it sends false after a read that found no
 * seat), null for a failed request, an unreadable body, an unknown state or a
 * missing field (the route's failed seat read). The /laws link names the free
 * memo only on false.
 */
export function libraryTrialViewerFounderSeatRead(ok: boolean, body: unknown): boolean | null {
  if (parseLibraryTrialViewer(ok, body) === "unknown" || !isObject(body)) return null;
  return typeof body.founderSeat === "boolean" ? body.founderSeat : null;
}

/** The founder-seat holder's line on /laws-offer instead of the free memo credit. */
export const LAWS_OFFER_FOUNDER_MEMO_AR =
  "ولأن لك مقعداً في باقة المحامي المؤسس، فمذكراتك القانونية ضمن أعمال باقتك الستة، ولا يُضاف معها رصيد المذكرة المجانية.";

/** The route's answer → its state, or "unknown" (a failed read, an unexpected body — never a guess). */
export function parseLibraryTrialViewer(ok: boolean, body: unknown): LibraryTrialViewerState | "unknown" {
  if (!ok || !isObject(body)) return "unknown";
  const s = body.state;
  return typeof s === "string" && VIEWER_STATES.has(s) ? (s as LibraryTrialViewerState) : "unknown";
}

/**
 * /laws-offer's state for a SIGNED-IN viewer, from the server's own answer:
 * an open library (his free month running, or any pass) and a used free month
 * show whatever the campaign; Article 18 likewise; the rest needs the
 * campaign live, as lawsOfferView.
 */
export function lawsOfferViewForViewer(
  viewer: LibraryTrialViewerState | "loading" | "unknown",
  campaign: LibraryTrialState | null | "loading",
): LawsOfferView {
  if (viewer === "loading") return "loading";
  if (viewer === "unknown") return "unknown";
  if (viewer === "trial_active" || viewer === "library_active") return "active";
  if (viewer === "redeemed") return "redeemed";
  if (viewer === "ineligible") return "ineligible";
  if (campaign === "loading") return "loading";
  if (campaign === "ended") return "closed";
  if (campaign !== "live" || viewer === "closed") return "not_running";
  if (viewer === "guest") return "guest";
  if (viewer === "verify") return "pending";
  return "eligible";
}

// ── l24: /laws-offer never hangs on «جارٍ التحقق من حالة العرض…» ───────────

/**
 * l24 (owner replies of 1–2 Dec 2026, item ١١ place ٦: the activation card
 * was seen stuck on «جارٍ التحقق من حالة العرض…»). Each of the card's two
 * reads (the campaign route, the viewer route) is aborted after
 * LAWS_OFFER_READ_TIMEOUT_MS; the card itself gives up waiting after
 * LAWS_OFFER_STATUS_TIMEOUT_MS (it also covers a sign-in state that never
 * settles) and shows LAWS_OFFER_RETRY_AR with a retry button instead.
 */
export const LAWS_OFFER_READ_TIMEOUT_MS = 8_000;
export const LAWS_OFFER_STATUS_TIMEOUT_MS = 10_000;
export const LAWS_OFFER_LOADING_AR = "جارٍ التحقق من حالة العرض…";
export const LAWS_OFFER_RETRY_AR = "تعذّر التحقق من حالة العرض الآن. أعد المحاولة بعد لحظات.";
export const LAWS_OFFER_RETRY_BUTTON_AR = "أعد المحاولة";

export type LawsOfferShown = LawsOfferView | "retry";

/**
 * What the activation card shows (l24). «retry» — the reason text and a retry
 * button, no activation button and no memo promise (the viewer's founder seat
 * is not known then) — when:
 *   - it is still loading after LAWS_OFFER_STATUS_TIMEOUT_MS (`timedOut`);
 *   - the viewer's state could not be read ("unknown");
 *   - the campaign route failed (`campaignFailed`): /laws-offer renders this
 *     card only after the SERVER read the campaign as live, so «غير متاح
 *     الآن» (not_running) would be a guess from a failed read.
 * Every other state is the view itself.
 */
export function lawsOfferShownView(view: LawsOfferView, opts: { timedOut: boolean; campaignFailed: boolean }): LawsOfferShown {
  if (view === "loading") return opts.timedOut ? "retry" : "loading";
  if (view === "unknown") return "retry";
  if (view === "not_running" && opts.campaignFailed) return "retry";
  return view;
}

// ── prices (spec §1, 03 §1) — from the book only ───────────────────────────

export interface LibraryPlanPrice {
  id: string;
  /** «شهري (٣٠ يوماً)» */
  label: string;
  /** «١٬١٩٩» */
  net: string;
  /** «١٬٣٧٨٫٨٥» */
  total: string;
}

const PLANS: ReadonlyArray<[string, string]> = [
  [LIBRARY_TRIAL_PLAN, "شهري (٣٠ يوماً)"],
  ["lib-q1", "ربع سنوي (٣ أشهر)"],
  ["lib-q2", "نصف سنوي (٦ أشهر)"],
  ["lib-annual", "سنوي (١٢ شهراً)"],
];

/** The library plans the book sells today, net and with VAT, in the owner's order. */
export function libraryPlanPrices(catalog: Readonly<Record<string, PayableItem>> = PAYABLE_ITEMS): LibraryPlanPrice[] {
  const out: LibraryPlanPrice[] = [];
  for (const [id, label] of PLANS) {
    const q = quote(id, "once", catalog);
    if (q.ok) out.push({ id, label, net: amountAr(q.netHalalas), total: amountAr(q.totalHalalas) });
  }
  return out;
}

/** The monthly plan the coupon frees, or null while the book does not sell it (the page then names no amount). */
export function trialPlanPrice(catalog: Readonly<Record<string, PayableItem>> = PAYABLE_ITEMS): LibraryPlanPrice | null {
  return libraryPlanPrices(catalog).find((p) => p.id === LIBRARY_TRIAL_PLAN) ?? null;
}
