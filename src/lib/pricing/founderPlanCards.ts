/**
 * founderPlanCards.ts — release 30 track A, item 7 (owner v9, 16 Dec 2026,
 * file 10 §0–4): everything a screen needs to show the CLIENT and the COMPANY
 * founder plans — the landing pages /founder/client and /founder/business
 * today, the /pricing cards later (the lawyer's card is founderCard.ts).
 *
 *   FOUNDER_PLAN_CARDS[id]    the words and the prices (quote(), never typed);
 *   GET /api/v1/campaigns/founder-plans → founderPlanOffersFromApi: the sale
 *                             state and the seats left, per plan;
 *   founderPlanCta(id, s)     what the button does for this viewer;
 *   founderPlanCheckoutPath   /checkout with the campaign and the way back.
 * The button itself is src/components/pricing/FounderPlanButton.tsx.
 *
 * Arabic RTL comparison: the founder card stands on the RIGHT, the ordinary
 * plan on the left (file 10 §0).
 *
 * The copy says only what is sold today: the simplified contract drafter is
 * «قيد التفعيل» as on /pricing, and nothing is promised of «ربعي». The company
 * plan says apart what works today, what the workshop delivers and what is
 * coming (scopeAr; owner v10, 19 Dec 2026, A 2.4): a «works today» line is a
 * section of the company dashboard that is open now — move a line there only
 * when its section opens (founderPlanCards.test.ts checks the sidebar).
 *
 * Pure: relative imports only, so `node --test` loads it.
 */
import { signInHrefForNext, signupHrefForNext } from "../auth/signupNext.ts";
import { amountAr } from "../founder/landingCopy.ts";
import { FOUNDER_NOTES_LINE_AR } from "../membership/founderNotes.ts";
import { FOUNDER_PLAN_CAMPAIGNS, FOUNDER_PLAN_CAMPAIGN_IDS, FOUNDER_PLAN_GRACE_DAYS, isFounderPlanCampaignId, type FounderPlanCampaignId, type FounderPlanSeats, type FounderPlanState } from "../membership/founderCampaigns.ts";
import { annualTopupPct, decideTopupTerms } from "../payments/annualTopupDiscount.ts";
import { quote } from "../payments/catalog.ts";
import { checkoutHref, FOUNDER_BUSINESS_DISCOUNT_LINE_AR, FOUNDER_PLAN_DISCOUNT_LINE_AR, FOUNDER_PLAN_FIRST_YEAR_LINE_AR, gatewayAllowsCheckout, SALE_PAUSED_LINE_AR, saleGatewayPaused } from "../payments/checkoutView.ts";
import { FOUNDER_DISCOUNT_PCT, founderDiscountHalalas } from "../payments/founderDiscount.ts";
import { bonusPctFor, DEFAULT_FOUNDER_BONUS_MODE } from "../payments/topupBonus.ts";
import { offerLabelAr, type TopupOffers } from "../payments/topupOffers.ts";
import { toArabicDigits } from "../services/arabicCount.ts";
import { isCalendarDay } from "./campaigns.ts";
import { founderEndsLine, founderSeatsLine } from "./founderCard.ts";

// ── the card ────────────────────────────────────────────────────────────────

/** One part of what the plan's year holds: a line on the price card, the details on the landing page. */
export interface FounderPlanScope {
  readonly titleAr: string;
  readonly shortAr: string;
  readonly linesAr: readonly string[];
}
export interface FounderPlanCard {
  /** The price-book item, and the campaign. */
  readonly id: FounderPlanCampaignId;
  /** The /pricing tab it belongs to. */
  readonly audience: "individuals" | "companies";
  readonly titleAr: string;
  /** The status while the yearly plan continues. */
  readonly badgeAr: string;
  readonly leadAr: string;
  /** Amounts without the currency, before VAT unless the name says otherwise. */
  readonly priceAr: string;
  readonly vatAr: string;
  readonly totalAr: string;
  /** The ordinary yearly price of the same plan. */
  readonly referenceAr: string;
  readonly referenceTotalAr: string;
  readonly referenceNameAr: string;
  readonly termAr: string;
  readonly benefitsAr: readonly string[];
  /** What works today, what the workshop delivers, what is coming; empty for a plan without them. */
  readonly scopeAr: readonly FounderPlanScope[];
  readonly continuityAr: string;
  /** Who it is sold to, and what another account reads instead of a button. */
  readonly buyerAr: string;
  /** Its landing page. */
  readonly href: string;
}

const net = (item: string): { net: string; vat: string; total: string } => {
  const q = quote(item, "yearly");
  if (!q.ok) throw new Error(`founderPlanCards: ${item} is not on sale yearly`);
  return { net: amountAr(q.netHalalas), vat: amountAr(q.vatHalalas), total: amountAr(q.totalHalalas) };
};
/** The public yearly price of the professional company plan, before VAT (pricing.companies.ts, biz-sm-pro): not sold online. */
const COMPANY_REFERENCE_HALALAS = 2_498_800;
const GRACE = toArabicDigits(FOUNDER_PLAN_GRACE_DAYS);
const continuity = (id: FounderPlanCampaignId, files: string) =>
  `تستمر صفة «${FOUNDER_PLAN_CAMPAIGNS[id].statusAr}» وخصمها ما دمت تجدّد الباقة السنوية، ولك بعد انتهاء السنة مهلة تجديد ${GRACE} أيام. نذكّرك قبل الموعد بـ٣٠ يوماً و٧ أيام ويوم واحد. وبعد المهلة يعود الحساب عادياً وتبقى ${files} محفوظة، ولا تعود الصفة تلقائياً، ولا يكفي رصيد النقاط وحده لاستمرارها.`;

function card(
  id: FounderPlanCampaignId,
  c: Pick<FounderPlanCard, "audience" | "titleAr" | "leadAr" | "referenceAr" | "referenceTotalAr" | "referenceNameAr" | "buyerAr"> & { benefitsAr: readonly string[]; scopeAr?: readonly FounderPlanScope[]; discountAr: string; files: string },
): FounderPlanCard {
  const p = net(id);
  const { files, benefitsAr, scopeAr = [], discountAr, ...rest } = c;
  return Object.freeze({
    ...rest,
    id,
    badgeAr: FOUNDER_PLAN_CAMPAIGNS[id].statusAr,
    priceAr: p.net,
    vatAr: p.vat,
    totalAr: p.total,
    termAr: FOUNDER_PLAN_FIRST_YEAR_LINE_AR,
    benefitsAr: Object.freeze([...benefitsAr, discountAr]),
    scopeAr: Object.freeze([...scopeAr]),
    continuityAr: continuity(id, files),
    href: FOUNDER_PLAN_CAMPAIGNS[id].path,
  });
}

const smart = net("ind-ai");

export const FOUNDER_PLAN_CARDS: Readonly<Record<FounderPlanCampaignId, FounderPlanCard>> = Object.freeze({
  "client-founder-2026": card("client-founder-2026", {
    audience: "individuals",
    titleAr: "باقة العميل المؤسس — نظامي",
    leadAr: "الباقة الذكية لسنة كاملة بسعر التأسيس، لحسابات الأفراد.",
    referenceAr: smart.net,
    referenceTotalAr: smart.total,
    referenceNameAr: "الباقة الذكية السنوية",
    buyerAr: "هذه الباقة لحسابات الأفراد",
    files: "ملفاتك وسجلك",
    discountAr: FOUNDER_PLAN_DISCOUNT_LINE_AR,
    benefitsAr: [
      "٦٠ سؤالاً قانونياً للمساعد الذكي في سنة الاشتراك",
      "٥ عقود مبسّطة في سنة الاشتراك بصائغ العقود المبسّط (قيد التفعيل)",
      "إجابة عملية واضحة دون نصوص المواد، مع إحالتك إلى محامٍ مرخّص عبر نظامي عند الحاجة",
      "شارة «عميل مؤسس» في حسابك ما دام اشتراكك السنوي مستمراً",
      "أولوية تجربة المزايا الجديدة عند إطلاقها",
      FOUNDER_NOTES_LINE_AR,
    ],
  }),
  "business-founder-2026": card("business-founder-2026", {
    audience: "companies",
    titleAr: "باقة الشركة المؤسسة — نظامي",
    leadAr: "الباقة الاحترافية السنوية للشركات بسعر التأسيس، لحسابات الشركات.",
    referenceAr: amountAr(COMPANY_REFERENCE_HALALAS),
    referenceTotalAr: amountAr(Math.round(COMPANY_REFERENCE_HALALAS * 1.15)),
    referenceNameAr: "الباقة الاحترافية السنوية للشركات",
    buyerAr: "هذه الباقة لحسابات الشركات",
    files: "ملفات الشركة وسجلها",
    discountAr: FOUNDER_BUSINESS_DISCOUNT_LINE_AR,
    scopeAr: [
      {
        titleAr: "يعمل اليوم",
        shortAr: "وثائق الشركة، والقضايا والطلبات، والمواعيد، والعقود المرتبطة بحسابك، وإدارة الفريق، والتفويض",
        linesAr: [
          "خزنة وثائق الشركة: ارفع وثائق شركتك مرة واحدة وأرفقها بطلباتك",
          "القضايا والطلبات: قدّم طلب خدمة قانونية وتابع حالته، ويرى أعضاء فريقك طلبات الشركة",
          "المواعيد: جلسات قضايا شركتك التي سجّلها المحامي، واستشاراتك المحجوزة",
          "العقود: العقود التي ربطها محاميك بحسابك",
          "إدارة الفريق: ادعُ من لديه حساب في نظامي وحدّد دوره في الشركة",
          "التفويض: سجل بمن يحق له تعديل بيانات الشركة",
          "مقاعد المكتبة القانونية بالاسم، لمحامٍ أو مستشار قانوني من أعضاء الشركة أو موظف في إدارتها القانونية بعد التحقق منها، بسعر مستقل عن الباقة",
        ],
      },
      {
        titleAr: "في ورشة التهيئة",
        shortAr: "نُعدّ حساب شركتك مع فريقك على الأقسام العاملة اليوم، في موعد يحدده فريق نظامي معك بعد التفعيل",
        linesAr: [
          "إدخال بيانات الشركة ورفع أول وثائقها",
          "إضافة أعضاء الفريق وأدوارهم وتسجيل المفوّضين",
          "تدريب الفريق على تقديم الطلبات ومتابعة القضايا والمواعيد",
          "تسجيل ملاحظات الفريق واحتياج الشركة",
          "يحدد فريق نظامي موعد الورشة معك بعد التفعيل",
        ],
      },
      {
        titleAr: "قريباً",
        shortAr: "مزايا الباقة التي تحمل علامة «قريباً» في صفحة الأسعار، تُفتح لشركتك عند إطلاقها ما دام اشتراكها سارياً",
        linesAr: [
          "أدوات الذكاء الاصطناعي",
          "استشارات محامٍ متخصص ومراجعة محامٍ للعقود",
          "ترافع ضمن الباقة وخصم على الترافع الإضافي",
          "لوحة المهام (Kanban) وسوق المهنيين وعقود الموظفين",
          "تُفتح لشركتك عند إطلاقها ما دام اشتراكها سارياً، دون موعد محدد",
        ],
      },
    ],
    benefitsAr: [
      "الباقة الاحترافية السنوية للشركات لخمسة مستخدمين",
      "شارة «شركة مؤسسة» في حسابك، وأولوية تجربة المزايا الجديدة عند إطلاقها",
      FOUNDER_NOTES_LINE_AR,
      "شركة بلا إدارة قانونية: مخرجات الأدوات توجيهية وتنظيمية عامة، مع الوصول إلى محامين مرخّصين عبر نظامي",
      "شركة تحقّق فريق نظامي من إدارتها القانونية أو مستشارها المرخّص: إجابات الأدوات المتاحة لحسابها كاملة بنصوصها ومراجعها",
    ],
  }),
});

/**
 * Review L5: the price card's rows from the server's VAT answer (useVatRegistered,
 * the same setting checkout reads). Before the VAT number is saved no VAT is
 * added; while unknown the 15 % rows stay — never a total below what is charged.
 */
export function founderPlanPriceRows(id: FounderPlanCampaignId, vatRegistered: boolean | null): Array<[string, string]> {
  const c = FOUNDER_PLAN_CARDS[id];
  const term: [string, string] = ["المدة", "سنة من تاريخ التفعيل"];
  if (vatRegistered === false) return [["ضريبة القيمة المضافة", "لا تُضاف قبل إدخال الرقم الضريبي"], ["الإجمالي", `${c.priceAr} ر.س`], term];
  return [["ضريبة القيمة المضافة ١٥٪", `${c.vatAr} ر.س`], ["الإجمالي شاملاً الضريبة", `${c.totalAr} ر.س`], term];
}

/**
 * «شحن ٢٥٠ — ٣٠٠ نقطة (منها ٥٠ نقطة مكافأة)، بخصم ١٥٪ قبل الضريبة» for the two
 * individual packs, from the LIVE settings (useTopupOffers) and checkout's own
 * rule (decideTopupTerms): what a client founder pays and gets. None before the
 * settings answer. Owner v11, Q4: the yearly plan's 5 % on the 100 pack stood
 * here beside «خصم ١٥٪», though his founder discount always beats it.
 */
export function founderClientTopupLines(offers: TopupOffers | null): string[] {
  if (!offers) return [];
  return ["topup-100", "topup-250"].flatMap((pack) => {
    const q = quote(pack, "once");
    if (!q.ok) return [];
    const netHalalas = q.netHalalas;
    const annualPct = annualTopupPct(offers.annual, "ind-ai", pack);
    const terms = decideTopupTerms({
      netHalalas,
      points: q.item.points ?? 0,
      bonusPct: bonusPctFor(offers.bonus, pack),
      founderHalalas: founderDiscountHalalas(netHalalas),
      founderMode: DEFAULT_FOUNDER_BONUS_MODE,
      annual: annualPct > 0 ? { planId: "ind-ai", pct: annualPct } : null,
    });
    const pct = terms.founderHalalas > 0 ? FOUNDER_DISCOUNT_PCT : terms.annual?.pct ?? 0;
    const label = offerLabelAr(pack, terms.grant.bonus_points > 0 ? offers : null);
    return [pct > 0 ? `${label}، بخصم ${toArabicDigits(pct)}٪ قبل الضريبة` : label];
  });
}

// ── the sale, from the server ───────────────────────────────────────────────

/** GET /api/v1/campaigns/founder-plans: one plan. `unavailable`: the seats could not be read (never «ended»). */
export interface FounderPlanOffer {
  readonly state: FounderPlanState | "unavailable";
  readonly seatsLeft: number;
  readonly capacity: number;
  /** The last day of the sale, included (Riyadh). */
  readonly endsOn: string | null;
}
export type FounderPlanOffers = Readonly<Record<FounderPlanCampaignId, FounderPlanOffer>>;

const UNAVAILABLE: FounderPlanOffer = Object.freeze({ state: "unavailable", seatsLeft: 0, capacity: 0, endsOn: null });
const STATES: ReadonlySet<unknown> = new Set(["closed", "pre", "open", "paused", "full", "ended"]);
const whole = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : 0);
const each = <T,>(of: (id: FounderPlanCampaignId) => T) => Object.fromEntries(FOUNDER_PLAN_CAMPAIGN_IDS.map((id) => [id, of(id)])) as Record<FounderPlanCampaignId, T>;

/** The route's public body: the state, the seats and the last day — no internal count. */
export function founderPlanOffersToApi(seats: Record<FounderPlanCampaignId, FounderPlanSeats> | null): { plans: FounderPlanOffers | null } {
  return { plans: seats ? each((id) => ({ state: seats[id].state, seatsLeft: seats[id].seatsLeft, capacity: seats[id].capacity, endsOn: seats[id].endsOn })) : null };
}

/** The same body as a screen reads it; anything unexpected is `unavailable`, never a sale. */
export function founderPlanOffersFromApi(body: unknown): FounderPlanOffers {
  const plans = (body as { plans?: unknown } | null)?.plans;
  return each((id) => {
    const p = plans && typeof plans === "object" ? (plans as Record<string, unknown>)[id] : null;
    if (!p || typeof p !== "object") return UNAVAILABLE;
    const { state, seatsLeft, capacity, endsOn } = p as Record<string, unknown>;
    if (!STATES.has(state) || (state === "open" && (whole(seatsLeft) < 1 || whole(capacity) < 1))) return UNAVAILABLE;
    return { state: state as FounderPlanState, seatsLeft: whole(seatsLeft), capacity: whole(capacity), endsOn: isCalendarDay(endsOn) ? endsOn : null };
  });
}

/** «المقاعد المتبقية: ٩ من ٩» — the real seats; only while the sale is open. */
export function founderPlanSeatsLine(offer: FounderPlanOffer | null): string | null {
  return offer?.state === "open" ? founderSeatsLine(offer.seatsLeft, offer.capacity) : null;
}
/** «آخر يوم في الحملة: …» — while the sale is open, and while it is paused (owner v10, 19 Dec 2026, A 6.4); nothing when no day is set. */
export function founderPlanEndsLine(offer: FounderPlanOffer | null): string | null {
  return offer?.state === "open" || offer?.state === "paused" ? founderEndsLine(offer.endsOn) : null;
}

// ── the button ──────────────────────────────────────────────────────────────

/** /checkout for the plan, with its campaign and the page to come back to (checkoutCarry reads both). */
export function founderPlanCheckoutPath(id: FounderPlanCampaignId, returnTo: string = FOUNDER_PLAN_CAMPAIGNS[id].path): string {
  return `/checkout?item=${id}&billing=yearly&campaign=${id}&returnTo=${encodeURIComponent(returnTo)}`;
}

/** The founder plan a kept `next` opens, or null. */
export function founderPlanFromNext(next: string | null | undefined): FounderPlanCampaignId | null {
  if (!next || !/^\/checkout\?/.test(next)) return null;
  const item = new URLSearchParams(next.slice(next.indexOf("?") + 1)).get("item");
  return isFounderPlanCampaignId(item) ? item : null;
}

const CLOSED_AR: Readonly<Record<Exclude<FounderPlanOffer["state"], "open">, string>> = {
  full: "اكتملت المقاعد",
  ended: "انتهى العرض",
  pre: "لم يبدأ البيع بعد",
  // review M2: the company sale starts paused until the owner opens it — true before the first opening and after a pause
  paused: "البيع غير مفتوح حالياً",
  closed: "هذه الباقة غير متاحة للشراء حالياً",
  unavailable: "تعذّر التحقق من حالة العرض الآن. أعد تحميل الصفحة بعد قليل",
};

export interface FounderPlanCtaState {
  /** This plan's offer; null while it loads. */
  offer: FounderPlanOffer | null;
  /** useUser() still resolving. */
  sessionLoading: boolean;
  signedIn: boolean;
  userType: string | null;
  /** useFounderPlanStatus(): has he this status now? */
  member: boolean | "loading";
  /** usePaymentsStatus(). */
  gateway: { disabled: boolean; provider: string | null; loading?: boolean };
  /** Where checkout's «العودة» goes; the landing page when left out. */
  returnTo?: string;
}
export type FounderPlanCta =
  | { kind: "loading"; labelAr: string }
  | { kind: "member"; labelAr: string }
  /** No purchase here, and why. */
  | { kind: "closed"; labelAr: string }
  | { kind: "guest"; labelAr: string; href: string; registerLabelAr: string; registerHref: string }
  | { kind: "checkout"; labelAr: string; href: string };

/**
 * In this order: the session; a founder sees his status whatever the sale does;
 * the sale (only `open` sells); the gateway; a guest signs in or opens the one
 * account type the plan is sold to; another account type is told so; the buyer
 * goes to checkout. Checkout decides all of it again on the server.
 */
export function founderPlanCta(id: FounderPlanCampaignId, s: FounderPlanCtaState): FounderPlanCta {
  const loading: FounderPlanCta = { kind: "loading", labelAr: "جارٍ التحميل…" };
  if (s.sessionLoading) return loading;
  if (s.signedIn && s.member === "loading") return loading;
  if (s.signedIn && s.member === true) return { kind: "member", labelAr: `حسابك يحمل صفة «${FOUNDER_PLAN_CAMPAIGNS[id].statusAr}»` };
  if (!s.offer) return loading;
  if (s.offer.state !== "open") return { kind: "closed", labelAr: CLOSED_AR[s.offer.state] };
  if (s.gateway.loading === true) return loading;
  if (saleGatewayPaused(s.gateway)) return { kind: "closed", labelAr: SALE_PAUSED_LINE_AR };
  const path = founderPlanCheckoutPath(id, s.returnTo);
  if (!s.signedIn) {
    return { kind: "guest", labelAr: "سجّل الدخول للاشتراك", href: signInHrefForNext(path), registerLabelAr: "أنشئ حساباً جديداً", registerHref: signupHrefForNext(path) };
  }
  if (s.userType !== FOUNDER_PLAN_CAMPAIGNS[id].buyer) return { kind: "closed", labelAr: FOUNDER_PLAN_CARDS[id].buyerAr };
  if (!checkoutHref(id, "yearly", gatewayAllowsCheckout(s.gateway), true)) return { kind: "closed", labelAr: SALE_PAUSED_LINE_AR };
  return { kind: "checkout", labelAr: "اشترك الآن", href: path };
}
