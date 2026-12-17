/**
 * plansStep.ts — the plans step of a sign-up, two levels, per account type
 * (L-31 / L-33 / L-35, owner package 12-11; plan reports/l31-plans-screen-PLAN.md).
 * Phase 1: a lawyer (advocate) and a law firm, on step 4 of /register/provider.
 *
 *   - Level 1 is three or four cards (the library, office management, the
 *     bundle, AI points); level 2 is the picked card's durations, team sizes
 *     or point packs. Nothing paid is chosen by default.
 *   - No price lives here. Every option is a price-book id and billing; the
 *     price is read from the book (offeredSar) and a launch price only from
 *     the server's map (cardLaunch). An option the book stops selling drops
 *     out by itself. A product the owner has not priced (MISSING_PRICES, class
 *     C) is not a card: the firm's bundle stays hidden until it has a price.
 *   - The hand-off (nextForChoice): the option's checkout — checkoutHref,
 *     called as is — plus `&coupon=` where a code can apply (codeBoxFor: the
 *     L-35 categories and couponFieldShown; never a top-up or the founder
 *     membership). LAWYER30 rides only with the lawyer's library month, which
 *     makes the link LIBRARY_TRIAL_ACTIVATE_HREF exactly.
 *   - The entry (choiceFromEntry): a sign-up link that already names a choice
 *     — `next=/checkout?…`, `/laws-offer`, `/laws/subscribe?plan=…`, or
 *     /pricing's `?plan=` (top-ups and library passes included, which the old
 *     step 4 lost) — preselects it. Its `next` passes on UNCHANGED until the
 *     visitor changes the choice (effectiveNext), so the /laws-offer stages
 *     and the kept choice (KC-1) work exactly as before.
 *   - A guest's code (ruling 1, 11 Dec): recorded and carried to checkout,
 *     which checks it once the account exists. LAWYER30 is explained on the
 *     screen (guestCodeNote), with a go-to to the library month in place. No
 *     new public "describe a code" API.
 *   - Owner update (11 Dec, overrides the plan's §4.3 / §7 Q1 where they
 *     differ): the code box stands alone at the bottom, and the step finishes
 *     three ways — (a) a plan, (b) a plan + a code, (c) a code with no plan
 *     (isCodeOnly). (c) hands on LAWYER30's activation for the lawyer, else
 *     REDEEM_PATH?code=, the signed-in page that resolves the code once the
 *     account exists (src/app/redeem/page.tsx). Nothing is spent on the way.
 *
 *   - Phase 2, the individual (owner v3, 11 Dec: 08 line 16, 09 items 4–5):
 *     on the client form, between «بياناتك» and «كلمة المرور». Main choices
 *     «ابدأ مجاناً» (freeCard), «الباقة الذكية» and «ربعي» — shown «قريباً»
 *     (soon), never picked: no price or benefits yet (08, MISSING_PRICES C-5).
 *     The point packs are an add-on (addon), not a main choice; one paid
 *     service is a choice with no product (href: the services list once the
 *     account exists). The protection membership is not on the screen.
 *
 * Pure: relative imports only, so `node --test` loads it (plansStep.test.ts,
 * plansStep.individual.test.ts).
 */
import { checkoutHref, couponFieldShown } from "../payments/checkoutView.ts";
import { buyerAllowed, sellableItem } from "../payments/catalog.ts";
import { normalizeCouponCode } from "../payments/couponRules.ts";
import {
  CYCLE_MONTHS,
  PRICE_BOOK,
  PROFESSIONAL_CYCLES,
  bookEntry,
  formatSarAmount,
  isBilling,
  isOnSale,
  offeredBillings,
  offeredSar,
  type Billing,
  type Cycle,
} from "./priceBook.ts";
import { offerPointsText, type TopupOffers } from "../payments/topupOffers.ts";
import { cardLaunch, type LaunchPriceMap } from "./cardPrice.ts";
import { FOUNDER_PLAN_ID } from "../membership/founderPlan.ts";
import { FIRM_PLAN_SEATS } from "./firmSeats.ts";
import { FIRM_BUNDLE_IDS, namedSeatsAr } from "./librarySeats.ts";
import {
  LAWS_OFFER_PATH,
  LIBRARY_TRIAL_COUPON,
  LIBRARY_TRIAL_PLAN,
  type LibraryTrialCampaign,
} from "../campaigns/libraryTrialOffer.ts";
import { toArabicDigits } from "../services/arabicCount.ts";

// ── types ───────────────────────────────────────────────────────────────────

/** The account types with a plans step so far (phase 1: lawyer, firm; phase 2: individual). */
export type PlansCategory = "lawyer" | "firm" | "individual" | "consultant" | "provider" | "government" | "ngo";

export type PlansCardKey = "library" | "office" | "bundle" | "points" | "smart" | "group" | "service" | "founder" | "provider-pro" | "provider-elite" | "independent" | "ngo-impact" | "ngo-institutional" | "gov-department" | "gov-enterprise";

/** One level-2 choice: a price-book id and the billing it is bought in. */
export interface PlansOption {
  readonly itemId: string;
  readonly billing: Billing;
}

export interface PlansCard {
  readonly key: PlansCardKey;
  readonly titleAr: string;
  readonly titleEn: string;
  readonly descAr: string;
  readonly descEn: string;
  /** Level 2's heading. */
  readonly level2Ar: string;
  readonly level2En: string;
  /** The firm's office management: level 2 picks the team size first (the plan ids, in order). */
  readonly teamSizes?: readonly string[];
  readonly options: readonly PlansOption[];
  /** A line that links to sales instead of quoting a price (the catalog's own link). */
  readonly salesLine?: { readonly ar: string; readonly en: string; readonly href: string };
  /** Shown «قريباً» and never picked: no option, no price (owner v3, 08: ربعي is not for sale yet). */
  readonly soon?: true;
  /** Under the main choices, not a main choice (owner v3, 09 item 5: the point packs); picking it replaces the plan. */
  readonly addon?: true;
  /** A choice with no product: once the account exists, the sign-up goes on to this page. */
  readonly href?: string;
}

/** «ابدأ مجاناً» as a main card (the individual: owner v3, 08 / 09); the other categories keep the link under the cards. */
export interface PlansFreeCard {
  readonly titleAr: string;
  readonly titleEn: string;
  readonly descAr: string;
  readonly descEn: string;
}

export interface PlansCategoryConfig {
  /** profiles.user_type of the account this form creates. */
  readonly buyer: string;
  readonly cards: readonly PlansCard[];
  readonly freeCard?: PlansFreeCard;
}

/** What the step holds: a card (null = free), its option (null = not picked yet) and an applied code. */
export interface PlansChoice {
  readonly card: PlansCardKey | null;
  readonly option: PlansOption | null;
  readonly coupon: string | null;
  /** The entry was the lawyers' offer page: its summary names the offer, never a price. */
  readonly via?: "laws-offer";
}

export const NO_PLANS_CHOICE: PlansChoice = Object.freeze({ card: null, option: null, coupon: null });

/** The sign-up link's own words about the choice. */
export interface PlansEntry {
  readonly next: string | null;
  readonly plan: string | null;
  readonly billing: string | null;
}

// ── the config ──────────────────────────────────────────────────────────────

function soldTo(buyer: string) {
  return (o: PlansOption): boolean => {
    const entry = bookEntry(o.itemId);
    return !!entry && isOnSale(entry) && offeredBillings(entry).includes(o.billing) && buyerAllowed(entry, buyer);
  };
}

function cyclesOf(...ids: string[]): PlansOption[] {
  return ids.flatMap((itemId) => PROFESSIONAL_CYCLES.map((billing) => ({ itemId, billing })));
}

function onceOf(...ids: string[]): PlansOption[] {
  return ids.map((itemId) => ({ itemId, billing: "once" as const }));
}

/** The point packs the book sells this buyer, smallest first (no id typed here). */
function pointPacks(buyer: string): PlansOption[] {
  return Object.values(PRICE_BOOK)
    .filter((e) => e.kind === "topup")
    .map((e) => ({ itemId: e.id, billing: "once" as const }))
    .filter(soldTo(buyer))
    .sort((a, b) => offeredSar(bookEntry(a.itemId)!, "once")! - offeredSar(bookEntry(b.itemId)!, "once")!);
}

function card(buyer: string, c: Omit<PlansCard, "options"> & { options: PlansOption[] }): PlansCard {
  return Object.freeze({ ...c, options: Object.freeze(c.options.filter(soldTo(buyer)).map((o) => Object.freeze(o))) });
}

const DURATION_AR = "المدة";
const DURATION_EN = "Duration";

function libraryCard(buyer: string, passes: string[], extra: Partial<Omit<PlansCard, "options">> = {}): PlansCard {
  return card(buyer, {
    key: "library",
    titleAr: "المكتبة القانونية",
    titleEn: "Legal library",
    descAr: buyer === "firm" ? "لحساب المكتب" : "الأنظمة واللوائح والمبادئ القضائية",
    descEn: buyer === "firm" ? "For the office account" : "Laws, regulations and judicial principles",
    level2Ar: DURATION_AR,
    level2En: DURATION_EN,
    options: onceOf(...passes),
    ...extra,
  });
}

function pointsCard(buyer: string, extra: Partial<Omit<PlansCard, "options">> = {}): PlansCard {
  return card(buyer, {
    key: "points",
    titleAr: "نقاط الذكاء الاصطناعي",
    titleEn: "AI points",
    descAr: "شحن بلا اشتراك",
    descEn: "A top-up, no subscription",
    level2Ar: "الكمية",
    level2En: "Amount",
    options: pointPacks(buyer),
    ...extra,
  });
}

/** The page one paid service is requested from (the /pricing «الدفع بالعمل» card's own link), once the account exists. */
export const SERVICE_REQUEST_PATH = "/dashboard/client/services";

/** Every cycle of a plan id; the book keeps only the ones it still sells (soldTo). */
function anyCycleOf(itemId: string): PlansOption[] {
  return (Object.keys(CYCLE_MONTHS) as Cycle[]).map((billing) => ({ itemId, billing }));
}

const FIRM_TEAM_SIZES = Object.keys(FIRM_PLAN_SEATS) as (keyof typeof FIRM_PLAN_SEATS)[];

/**
 * The /pricing anchor of the named library-seat card (owner v9, 16 Dec 2026,
 * OWN16-28: a team reaches the library through seats held by name, never an
 * open team library). The firm's library card links there.
 */
export const LIBRARY_SEATS_ANCHOR = "library-seats";

export const PLANS_CONFIG: Readonly<Record<PlansCategory, PlansCategoryConfig>> = Object.freeze({
  consultant: Object.freeze({
    buyer: "lawyer",
    cards: Object.freeze([
      // Owner v9 (16 Dec 2026, OWN16-26): the lawyer's library at the lawyer's
      // prices — the month too, as /pricing's library section shows it.
      libraryCard("lawyer", ["lib-m1", "lib-q1", "lib-q2", "lib-annual"]),
      card("lawyer", {
        key: "independent", titleAr: "المستشار المستقل", titleEn: "Independent consultant",
        descAr: "اشتراك سنوي", descEn: "Annual subscription",
        level2Ar: DURATION_AR, level2En: DURATION_EN, options: cyclesOf("consultant-independent"),
      }),
      pointsCard("lawyer"),
    ]),
  }),
  ngo: {
    buyer: "ngo",
    freeCard: { titleAr: "جمعية ناشئة", titleEn: "Emerging NGO", descAr: "مجاني", descEn: "Free" },
    cards: [
      { key: "ngo-impact", titleAr: "الأثر المستدام", titleEn: "Sustainable Impact",
        descAr: "اطلب عرض سعر", descEn: "Request a quote", level2Ar: "", level2En: "", options: [],
        href: "/contact?type=ngo&plan=impact" },
      { key: "ngo-institutional", titleAr: "التميز المؤسسي", titleEn: "Institutional Excellence",
        descAr: "اطلب عرض سعر", descEn: "Request a quote", level2Ar: "", level2En: "", options: [],
        href: "/contact?type=ngo&plan=institutional" },
    ],
  } as const,
  government: {
    buyer: "government",
    freeCard: { titleAr: "تقييم حكومي", titleEn: "Government Evaluation", descAr: "مجاني", descEn: "Free" },
    cards: [
      { key: "gov-department", titleAr: "الإدارة القانونية", titleEn: "Legal Department",
        descAr: "اطلب عرض سعر", descEn: "Request a quote", level2Ar: "", level2En: "", options: [],
        href: "/contact?type=government&plan=department" },
      { key: "gov-enterprise", titleAr: "الترخيص المؤسسي", titleEn: "Enterprise License",
        descAr: "اطلب عرض سعر", descEn: "Request a quote", level2Ar: "", level2En: "", options: [],
        href: "/contact?type=government&plan=enterprise" },
    ],
  } as const,
  provider: Object.freeze({
    buyer: "provider",
    cards: Object.freeze((["provider-pro", "provider-elite"] as const).map(key => Object.freeze({
      key, titleAr: key === "provider-pro" ? "احترافي" : "نخبة",
      titleEn: key === "provider-pro" ? "Professional" : "Elite",
      descAr: "طلب اشتراك سنوي", descEn: "Annual plan request",
      level2Ar: "", level2En: "", options: Object.freeze([]), href: "/plans?plan=" + key,
    }))),
  }),
  lawyer: Object.freeze({
    buyer: "lawyer",
    cards: Object.freeze([
      // Ruling 3: the month is the paid lib-m1 at its book price; «مجاناً بالكود» only while LAWYER30 is live.
      libraryCard("lawyer", ["lib-m1", "lib-q1", "lib-q2", "lib-annual"]),
      card("lawyer", {
        key: "office",
        titleAr: "إدارة المكتب",
        titleEn: "Office management",
        descAr: "القضايا والجلسات والموكّلون",
        descEn: "Cases, hearings and clients",
        level2Ar: DURATION_AR,
        level2En: DURATION_EN,
        options: cyclesOf("lawyer-pro"),
      }),
      card("lawyer", {
        key: "bundle",
        titleAr: "المكتبة + إدارة المكتب",
        titleEn: "Library + office management",
        descAr: "الاثنان معاً في اشتراك واحد",
        descEn: "Both in one subscription",
        level2Ar: DURATION_AR,
        level2En: DURATION_EN,
        options: cyclesOf("lawyer-bundle"),
      }),
      pointsCard("lawyer"),
    ]),
  }),
  firm: Object.freeze({
    buyer: "firm",
    cards: Object.freeze([
      // Ruling 2: the book's 3 / 6 / 12-month passes for the office account.
      // Owner v9 (16 Dec 2026, OWN16-28): the team reaches the library through
      // NAMED seats (/pricing's seat card), no longer a whole-team library through sales.
      libraryCard("firm", ["lib-q1", "lib-q2", "lib-annual"], {
        salesLine: { ar: "لأعضاء الفريق: مقاعد مكتبة بالاسم", en: "For team members: named library seats", href: `/pricing?audience=firms#${LIBRARY_SEATS_ANCHOR}` },
      }),
      card("firm", {
        key: "office",
        titleAr: "إدارة المكتب",
        titleEn: "Office management",
        descAr: "مقاعد مشمولة حسب حجم الفريق",
        descEn: "Seats included by team size",
        level2Ar: DURATION_AR,
        level2En: DURATION_EN,
        teamSizes: FIRM_TEAM_SIZES,
        options: cyclesOf(...FIRM_TEAM_SIZES),
        salesLine: { ar: "مقاعد إضافية: تواصل مع المبيعات", en: "Extra seats: contact sales", href: "/contact?type=firm-seats" },
      }),
      // Owner v9 (16 Dec 2026, decision 3 / OWN16-28): «المكتبة + إدارة المكتب»
      // for a firm — the team size first (five or fifteen users), then the
      // duration; each brings its NAMED library seats (firmTeamLabel says how many).
      card("firm", {
        key: "bundle",
        titleAr: "المكتبة + إدارة المكتب",
        titleEn: "Library + office management",
        descAr: "إدارة المكتب مع مقاعد مكتبة بالاسم",
        descEn: "Office management with named library seats",
        level2Ar: DURATION_AR,
        level2En: DURATION_EN,
        teamSizes: FIRM_BUNDLE_IDS,
        options: cyclesOf(...FIRM_BUNDLE_IDS),
      }),
      pointsCard("firm"),
    ]),
  }),
  // Phase 2 (owner v3, 11 Dec — 08 line 16, 09 items 4–5; these supersede the
  // 10-Dec preview): free · the smart plan · ربعي, then the point packs as an
  // add-on and one service as a link. No protection card (09 item 5).
  individual: Object.freeze({
    buyer: "individual",
    freeCard: Object.freeze({
      titleAr: "ابدأ مجاناً",
      titleEn: "Start free",
      descAr: "حساب مجاني، وتشترك متى شئت",
      descEn: "A free account; subscribe whenever you like",
    }),
    cards: Object.freeze([
      // The book sells ind-ai yearly only (its other cycles are retired); the price is the book's (owner decision on 365 pending).
      card("individual", {
        key: "smart",
        titleAr: "الباقة الذكية",
        titleEn: "Smart plan",
        descAr: "الذكاء الذاتي: إجابات عملية وأدوات ذكية",
        descEn: "AI self-service: practical answers and smart tools",
        level2Ar: "الاشتراك",
        level2En: "Subscription",
        options: anyCycleOf("ind-ai"),
      }),
      // 08: ربعي stays a main choice, not for sale before its price, benefits and delivery (MISSING_PRICES C-5).
      Object.freeze({
        key: "group" as const,
        titleAr: "ربعي",
        titleEn: "Rubʿi",
        descAr: "اشتراك جماعي للأفراد",
        descEn: "A group subscription for individuals",
        level2Ar: "",
        level2En: "",
        soon: true as const,
        options: Object.freeze([]),
      }),
      pointsCard("individual", { titleAr: "شحن نقاط", titleEn: "Top up points", descAr: "بلا اشتراك", descEn: "No subscription", addon: true }),
      Object.freeze({
        key: "service" as const,
        titleAr: "طلب خدمة واحدة",
        titleEn: "One service",
        descAr: "بالدفع، ليست اشتراكاً",
        descEn: "Paid per service, not a subscription",
        level2Ar: "",
        level2En: "",
        href: SERVICE_REQUEST_PATH,
        options: Object.freeze([]),
      }),
    ]),
  }),
});

/**
 * Products the owner's spec names with no price anywhere (class C). Listed
 * for the record and rendered nowhere: a card appears only once the book
 * sells the product.
 */
// Owner v9 (16 Dec 2026) priced C-1 (the firm bundles firm-bundle-5 / -15,
// decision 3), C-2 and C-3 (the client and company founder plans, file 10):
// they are sold now and left this list.
export const MISSING_PRICES: readonly { readonly id: string; readonly nameAr: string; readonly why: string }[] = Object.freeze([
  { id: "C-4", nameAr: "عرض الجمعية المؤسسة", why: "a proposal (مقترح), not for sale" },
  { id: "C-5", nameAr: "ربعي", why: "owner v3 (08): a main choice for individuals, not for sale before its price, benefits and delivery; shown «قريباً»" },
]);

/** The provider form's card → its plans category, or null (the other roles keep the old step 4 until phase 4). */
export function plansCategoryFor(providerType: unknown): PlansCategory | null {
  if (providerType === "notary" || providerType === "tracker" || providerType === "arbitrator") return "provider";
  return providerType === "lawyer" || providerType === "firm" || providerType === "consultant" ? providerType : null;
}

/** The client form's card → its plans category, or null (company and small business are deferred). */
export function clientPlansCategoryFor(clientType: unknown): PlansCategory | null {
  return clientType === "individual" || clientType === "ngo" || clientType === "government" ? clientType : null;
}

/**
 * L-31 («بعد الدخول لمن لم يشترك»), the Google path: a Google sign-up skips
 * the form's plans step and finishes on onboarding's last step, so that step
 * offers plans to an individual or a newly confirmed provider — unless a choice already waits there (a
 * kept choice → «أكمل اختيارك»; a requested plan → its request card).
 */
export function onboardingPlansCategory(
  userType: unknown,
  hasKeptChoice: boolean,
  hasRequestedPlan: boolean,
  confirmedProvider?: "advocate" | "firm" | "consultant" | "provider" | null,
): PlansCategory | null {
  if (hasKeptChoice || hasRequestedPlan) return null;
  if (userType === "provider" && confirmedProvider === "provider") return "provider";
  if (userType === "lawyer" && confirmedProvider === "consultant") return "consultant";
  if (userType === "lawyer" && confirmedProvider === "advocate") return "lawyer";
  if (userType === "firm" && confirmedProvider === "firm") return "firm";
  return clientPlansCategoryFor(userType);
}

export function plansCard(category: PlansCategory, key: PlansCardKey | null): PlansCard | null {
  return PLANS_CONFIG[category].cards.find((c) => c.key === key) ?? null;
}

// ── labels and prices (all from the book) ───────────────────────────────────

function monthsLabel(n: number, lang: "ar" | "en"): string {
  if (lang === "en") return n === 1 ? "1 month" : `${n} months`;
  if (n === 1) return "شهر";
  if (n === 2) return "شهران";
  return n <= 10 ? `${toArabicDigits(n)} أشهر` : `${toArabicDigits(n)} شهراً`;
}

/** The option's length in months: the cycle, or the library pass's days. */
function optionMonths(option: PlansOption): number | null {
  if (option.billing !== "once") return CYCLE_MONTHS[option.billing];
  const entry = bookEntry(option.itemId);
  return entry?.kind === "library" && entry.libraryDays ? Math.round(entry.libraryDays / 30) : null;
}

/**
 * «٣ أشهر» / «١٢ شهراً» for a duration; «٥٠٠ نقطة · صالحة ٣ أشهر» for a point
 * pack — with its live bonus once `offers` answered (owner v9, topupOffers).
 */
export function optionLabel(option: PlansOption, lang: "ar" | "en", offers: TopupOffers | null = null): string {
  const entry = bookEntry(option.itemId);
  if (entry?.kind === "topup") {
    const validity = entry.pointsValidityMonths ? ` · ${lang === "ar" ? "صالحة" : "valid"} ${monthsLabel(entry.pointsValidityMonths, lang)}` : "";
    return `${offerPointsText(entry.id, offers, lang)}${validity}`;
  }
  const months = optionMonths(option);
  return months === null ? option.itemId : monthsLabel(months, lang);
}

const FIRM_TEAM_EN: Readonly<Record<string, string>> = Object.freeze({ "firm-basic": "Law office", "firm-enterprise": "Law firm" });

/**
 * «مكتب المحاماة — ٥ مقاعد»: the plan's book name and its seats (FIRM_PLAN_SEATS).
 * A firm bundle (owner v9): the office plan it activates, its users and its
 * named library seats — «مكتب المحاماة — ٥ مستخدمين، مقعد مكتبة واحد بالاسم».
 */
export function firmTeamLabel(planId: string, lang: "ar" | "en"): string {
  const bundle = bookEntry(planId);
  if (bundle?.grantsPlan && bundle.namedLibrarySeats && Object.hasOwn(FIRM_PLAN_SEATS, bundle.grantsPlan)) {
    const users = FIRM_PLAN_SEATS[bundle.grantsPlan as keyof typeof FIRM_PLAN_SEATS];
    const named = bundle.namedLibrarySeats;
    if (lang === "en") return `${FIRM_TEAM_EN[bundle.grantsPlan]} — ${users} users, ${named} named library seat${named === 1 ? "" : "s"}`;
    const name = bookEntry(bundle.grantsPlan)?.labelAr ?? bundle.grantsPlan;
    return `${name} — ${toArabicDigits(users)} ${users <= 10 ? "مستخدمين" : "مستخدماً"}، ${namedSeatsAr(named)}`;
  }
  const seats = Object.hasOwn(FIRM_PLAN_SEATS, planId) ? FIRM_PLAN_SEATS[planId as keyof typeof FIRM_PLAN_SEATS] : null;
  const name = lang === "ar" ? (bookEntry(planId)?.labelAr ?? planId) : (FIRM_TEAM_EN[planId] ?? planId);
  if (seats === null) return name;
  if (lang === "en") return `${name} — ${seats} seats`;
  return `${name} — ${toArabicDigits(seats)} ${seats <= 10 ? "مقاعد" : "مقعداً"}`;
}

/** «إدارة المكتب · ٣ أشهر» (or «الكود ABC1» for a code with no plan) — the choice as the summary and step 5 name it; null for free. */
export function choiceName(category: PlansCategory, choice: PlansChoice, lang: "ar" | "en"): string | null {
  if (choice.card === "founder" && category === "lawyer") return lang === "ar" ? "باقة المحامي المؤسس" : "Founding lawyer membership";
  if (isCodeOnly(choice)) return `${lang === "ar" ? "الكود" : "Code"} ${normalizeCouponCode(choice.coupon)}`;
  const c = plansCard(category, choice.card);
  if (!c) return null;
  const title = lang === "ar" ? c.titleAr : c.titleEn;
  if (!choice.option) return title;
  const team = c.teamSizes ? ` · ${firmTeamLabel(choice.option.itemId, lang)}` : "";
  return `${title}${team} · ${optionLabel(choice.option, lang)}`;
}

/** The cycle cardPrice.ts reads an option in (a one-payment item shows in any cycle). */
export function optionCycle(option: PlansOption): Cycle {
  return option.billing === "once" ? "yearly" : option.billing;
}

/** The option's price (the server's launch price, the listed one struck through), or null when not sold. */
export function optionPrice(
  option: PlansOption,
  launch: LaunchPriceMap | null,
  lang: "ar" | "en",
): { price: string; original: string | null } | null {
  const entry = bookEntry(option.itemId);
  const sar = entry ? offeredSar(entry, option.billing) : null;
  if (sar === null) return null;
  const lv = cardLaunch({ id: option.itemId }, optionCycle(option), launch, lang);
  return { price: lv?.price ?? formatSarAmount(sar, lang), original: lv?.original ?? null };
}

/** A level-1 card's lowest listed price («من …»), or null. */
export function cardFromPrice(c: PlansCard, lang: "ar" | "en"): string | null {
  const prices = c.options.map((o) => offeredSar(bookEntry(o.itemId)!, o.billing)).filter((s): s is number => s !== null);
  return prices.length > 0 ? formatSarAmount(Math.min(...prices), lang) : null;
}

// ── the code box (L-35) ─────────────────────────────────────────────────────

const CODE_BOX_CATEGORIES: ReadonlySet<PlansCategory> = new Set(["lawyer", "firm", "individual", "consultant"]);

/** Whether the code box shows for this item: the L-35 categories, and checkout's own rule (couponFieldShown). */
export function codeBoxFor(category: PlansCategory, itemId: string): boolean {
  const item = sellableItem(itemId);
  return CODE_BOX_CATEGORIES.has(category) && !!item && couponFieldShown(item, true);
}

export function cardCodeBox(category: PlansCategory, c: PlansCard): boolean {
  return c.options.some((o) => codeBoxFor(category, o.itemId));
}

/** The code the hand-off carries: well-formed, where a code can apply; LAWYER30 with the lawyer's library month only. */
function carriedCoupon(category: PlansCategory, choice: PlansChoice): string | null {
  if (!choice.option || !codeBoxFor(category, choice.option.itemId)) return null;
  const code = normalizeCouponCode(choice.coupon);
  if (code === LIBRARY_TRIAL_COUPON && !(category === "lawyer" && choice.option.itemId === LIBRARY_TRIAL_PLAN)) return null;
  return code;
}

/** The campaign as useLibraryTrial reads it → what the step may say about LAWYER30. */
export type Lawyer30State = "live" | "ended" | "unknown";

export function lawyer30State(campaign: LibraryTrialCampaign | null | "loading"): Lawyer30State {
  if (campaign === "loading" || campaign === null) return "unknown";
  return campaign.state === "live" ? "live" : campaign.state === "ended" ? "ended" : "unknown";
}

export type GuestCodeNote =
  | "none"
  | "lawyer30-applies"
  | "lawyer30-goto"
  | "lawyer30-ended"
  | "lawyer30-lawyers-only"
  | "lawyer30-individual"
  | "code-not-for-option"
  | "code-not-for-service"
  | "checked-later";

/**
 * What the code box says to a guest (no account yet, so no server check).
 * Owner update (11 Dec): the box stands alone at the bottom — a code with no
 * plan, before a duration, or with a plan. LAWYER30 locally: its conditional
 * effect (the library month after the licence is approved) with no plan,
 * before a duration or on the month itself; a go-to from any other lawyer
 * option; the lawyers-only line on a firm. A plan whose checkout takes no
 * code (the point packs): said, and «تابع بالكود وحده» offered. Any other
 * code: checked as soon as the account exists.
 */
export function guestCodeNote(category: PlansCategory, choice: PlansChoice, campaign: Lawyer30State): GuestCodeNote {
  const code = normalizeCouponCode(choice.coupon);
  if (!code) return "none";
  if (code === LIBRARY_TRIAL_COUPON) {
    if (category === "individual") return "lawyer30-individual";
    if (category !== "lawyer") return "lawyer30-lawyers-only";
    if (campaign === "ended") return "lawyer30-ended";
    if (campaign !== "live") return "checked-later";
    return !choice.option || choice.option.itemId === LIBRARY_TRIAL_PLAN ? "lawyer30-applies" : "lawyer30-goto";
  }
  if (plansCard(category, choice.card)?.href) return "code-not-for-service";
  if (choice.option && !codeBoxFor(category, choice.option.itemId)) return "code-not-for-option";
  return "checked-later";
}

export const PLANS_CODE_NOTE_AR: Readonly<Record<Exclude<GuestCodeNote, "none">, string>> = Object.freeze({
  "lawyer30-applies": "المكتبة شهراً مجاناً بعد اعتماد رخصتك — مرة واحدة لكل محامٍ، ما دامت مقاعد العرض متاحة.",
  "lawyer30-goto": "كود LAWYER30 لشهر المكتبة المجاني، ولا ينطبق على هذا الاختيار.",
  "lawyer30-ended": "انتهت موجة الشهر المجاني لكود LAWYER30.",
  "lawyer30-lawyers-only": "كود LAWYER30 مخصّص للمحامين المرخّصين الممارسين، ولا ينطبق على هذا الحساب.",
  "lawyer30-individual": "كود LAWYER30 مخصّص للمحامين المرخّصين الممارسين، ولا ينطبق على حساب الفرد.",
  "code-not-for-option": "لا تُستخدم الأكواد مع شحن النقاط. تابع بالكود وحده، أو اشحن النقاط دون كود.",
  "code-not-for-service": "لا يُستخدم الكود مع طلب خدمة واحدة. تابع بالكود وحده، أو اطلب الخدمة دون كود.",
  "checked-later": "سيُتحقق من الكود بعد إنشاء حسابك مباشرة.",
});

export const PLANS_CODE_NOTE_EN: Readonly<Record<Exclude<GuestCodeNote, "none">, string>> = Object.freeze({
  "lawyer30-applies": "The library free for a month once your licence is approved — once per lawyer, while the offer's seats last.",
  "lawyer30-goto": "LAWYER30 is for the free library month; it does not apply to this choice.",
  "lawyer30-ended": "The LAWYER30 free-month wave has ended.",
  "lawyer30-lawyers-only": "LAWYER30 is for licensed practising lawyers only; it does not apply to this account.",
  "lawyer30-individual": "LAWYER30 is for licensed practising lawyers only; it does not apply to an individual account.",
  "code-not-for-option": "Codes do not apply to point top-ups. Continue with the code alone, or top up without a code.",
  "code-not-for-service": "A code does not apply to a single service request. Continue with the code alone, or request the service without a code.",
  "checked-later": "The code is checked as soon as your account exists.",
});

/** «checked-later» once the account exists (onboarding's last step): the checkout or the code's page checks it. */
export const PLANS_CODE_CHECKED_NEXT_AR = "يُتحقق من الكود في الخطوة التالية، قبل أي دفع.";
export const PLANS_CODE_CHECKED_NEXT_EN = "The code is checked on the next step, before any payment.";

/**
 * Owner package v6 (13 Dec 2026, file 12): the code box SAVES a code; it never
 * applies or validates it. Shown before a code is saved: a guest's code is
 * checked once the account exists; on onboarding's last step (signed in) the
 * checkout or the code's page checks it.
 */
export const PLANS_CODE_SAVE_NOTE_AR = "يُحفظ الكود مع اختيارك، ويجري التحقق من صلاحيته وأهليتك بعد إنشاء الحساب؛ لا يُفعّل هنا ولا يُستهلك.";
export const PLANS_CODE_SAVE_NOTE_EN = "Your code is saved with your choice and checked for validity and eligibility after your account is created; it is not activated or consumed here.";
export const PLANS_CODE_SAVE_NOTE_SIGNED_IN_AR = "يُحفظ الكود مع اختيارك، ويجري التحقق من صلاحيته وأهليتك في الخطوة التالية قبل أي دفع؛ لا يُفعّل هنا ولا يُستهلك.";
export const PLANS_CODE_SAVE_NOTE_SIGNED_IN_EN = "Your code is saved with your choice and checked for validity and eligibility on the next step, before any payment; it is not activated or consumed here.";
/** Owner v6: once a code is saved next to a priced option, the shown price is before the check. */
export const PLANS_CODE_PRICE_BEFORE_AR = "السعر المعروض قبل التحقق من الكود؛ تظهر نتيجة تطبيقه والسعر النهائي قبل التفعيل أو الدفع.";
export const PLANS_CODE_PRICE_BEFORE_EN = "The displayed price is before code verification; its effect and the final price are shown before activation or payment.";

/** The go-to of «lawyer30-goto»: the lawyer's library month, the code kept (owner decision D4: in place). */
export function lawyer30Choice(): PlansChoice {
  const found = findOption("lawyer", LIBRARY_TRIAL_PLAN, "once", true);
  // Merge review M-6: lib-m1 off sale → the code alone (its activation page says why), never a crash.
  if (!found) return { card: null, option: null, coupon: LIBRARY_TRIAL_COUPON };
  return { card: found.card, option: found.option, coupon: LIBRARY_TRIAL_COUPON };
}

// ── the hand-off ────────────────────────────────────────────────────────────

/**
 * Owner update (11 Dec): the signed-in page that resolves a code given with
 * no plan, once the account exists (src/app/redeem/page.tsx) — its activation,
 * its one product's checkout, or the plans it discounts. Reads only.
 */
export const REDEEM_PATH = "/redeem";

/** A code with no plan (owner update, 11 Dec): no card, a well-formed code. */
export function isCodeOnly(choice: PlansChoice): boolean {
  return choice.card === null && normalizeCouponCode(choice.coupon) !== null;
}

/**
 * The next a code with no plan hands on: LAWYER30 for the lawyer → its
 * activation (LIBRARY_TRIAL_ACTIVATE_HREF, which waits for the licence as
 * today); LAWYER30 for the firm → nothing (it is not a firm's; the box says
 * so); any other code → /redeem?code=, resolved once the account exists.
 */
function codeOnlyNext(category: PlansCategory, code: string): string | null {
  if (code === LIBRARY_TRIAL_COUPON) {
    if (category !== "lawyer") return null;
    const found = findOption("lawyer", LIBRARY_TRIAL_PLAN, "once", true);
    const href = found ? checkoutHref(found.option.itemId, found.option.billing, true, true) : null;
    return href ? `${href}&coupon=${encodeURIComponent(code)}` : null;
  }
  return `${REDEEM_PATH}?code=${encodeURIComponent(code)}`;
}

/**
 * The next a choice hands on: (a) a plan → its checkout (checkoutHref, as is);
 * (b) a plan and a code → the same, with the code where it can apply; (c) a
 * code with no plan → codeOnlyNext. null for free or a card whose option is
 * not picked yet.
 */
export function nextForChoice(category: PlansCategory, choice: PlansChoice): string | null {
  if (category === "provider" || category === "ngo" || category === "government") return plansCard(category, choice.card)?.href ?? null;
  if (choice.card === "founder" || choice.option?.itemId === FOUNDER_PLAN_ID) {
    return category === "lawyer" && choice.card === "founder" && choice.option?.itemId === FOUNDER_PLAN_ID && choice.option.billing === "once"
      ? checkoutHref(FOUNDER_PLAN_ID, "once", true, true)
      : null;
  }
  if (isCodeOnly(choice)) return codeOnlyNext(category, normalizeCouponCode(choice.coupon)!);
  // A choice with no product (one service): its page, with no code (the box says so).
  const page = plansCard(category, choice.card)?.href;
  if (page) return page;
  if (!choice.option) return null;
  if (!plansCard(category, choice.card)?.options.some(o => o.itemId === choice.option?.itemId && o.billing === choice.option.billing)) return null;
  const href = checkoutHref(choice.option.itemId, choice.option.billing, true, true);
  if (!href) return null;
  const code = carriedCoupon(category, choice);
  return code ? `${href}&coupon=${encodeURIComponent(code)}` : href;
}

function findOption(
  category: PlansCategory,
  itemId: string,
  billing: string | null,
  exact: boolean,
): { card: PlansCardKey; option: PlansOption } | null {
  const found: { card: PlansCardKey; option: PlansOption }[] = [];
  for (const c of PLANS_CONFIG[category].cards) for (const option of c.options) if (option.itemId === itemId) found.push({ card: c.key, option });
  if (found.length === 0) return null;
  const same = found.find((f) => f.option.billing === billing);
  if (same) return same;
  if (exact) return null;
  return found.find((f) => f.option.billing === "yearly") ?? found[0];
}

const BASE = "https://same-origin.invalid";

function choiceFromNext(category: PlansCategory, next: string): PlansChoice | null {
  let url: URL;
  try {
    url = new URL(next, BASE);
  } catch {
    return null;
  }
  if (url.origin !== BASE) return null;
  const path = url.pathname.toLowerCase().replace(/\/+$/, "");
  if (path === "/checkout") {
    const billing = url.searchParams.get("billing");
    const found = findOption(category, url.searchParams.get("item") ?? "", isBilling(billing) ? billing : null, true);
    return found ? { card: found.card, option: found.option, coupon: normalizeCouponCode(url.searchParams.get("coupon")) } : null;
  }
  if (path === LAWS_OFFER_PATH) {
    if (category !== "lawyer") return null;
    return { ...lawyer30Choice(), via: "laws-offer" };
  }
  if (path === "/laws/subscribe") {
    const found = findOption(category, url.searchParams.get("plan") ?? "", "once", true);
    return found ? { card: found.card, option: found.option, coupon: null } : null;
  }
  if (path === REDEEM_PATH) {
    const code = normalizeCouponCode(url.searchParams.get("code"));
    return code ? { card: null, option: null, coupon: code } : null;
  }
  return null;
}

/**
 * The choice a sign-up link names for this category, or null: its `next`
 * first (a checkout, the lawyers' offer, a library plan, /redeem's code), else /pricing's
 * `?plan=` (and `?billing=`; a cycle not sold falls back to yearly).
 */
export function choiceFromEntry(category: PlansCategory, entry: PlansEntry): PlansChoice | null {
  const raw = entry.plan?.trim();
  if (category === "ngo" || category === "government") {
    const card = PLANS_CONFIG[category].cards.find(c => c.key === raw || c.key.split("-")[1] === raw);
    return card ? pickedCardChoice(card, null) : null;
  }
  const fromNext = entry.next ? choiceFromNext(category, entry.next) : null;
  if (fromNext) return fromNext;
  if (category === "provider") {
    const key = raw === "pro" || raw === "elite" ? "provider-" + raw : raw;
    const c = PLANS_CONFIG.provider.cards.find(item => item.key === key);
    return c ? pickedCardChoice(c, null) : null;
  }
  const plan = category === "consultant" && raw === "independent" ? "consultant-independent" : raw;
  if (!plan) return null;
  const found = findOption(category, plan, isBilling(entry.billing) ? entry.billing : null, false);
  return found ? { card: found.card, option: found.option, coupon: null } : null;
}

/** `?plan=` and `?billing=` of the sign-up page's query string. */
export function plansEntryFrom(search: string | null | undefined): { plan: string | null; billing: string | null } {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search ?? "");
  } catch {
    return { plan: null, billing: null };
  }
  return { plan: params.get("plan")?.trim() || null, billing: params.get("billing")?.trim() || null };
}

/** Same card, option and code (the entry's `via` is only how the summary reads). */
export function sameChoice(a: PlansChoice, b: PlansChoice): boolean {
  return (
    a.card === b.card &&
    (a.option?.itemId ?? null) === (b.option?.itemId ?? null) &&
    (a.option?.billing ?? null) === (b.option?.billing ?? null) &&
    normalizeCouponCode(a.coupon) === normalizeCouponCode(b.coupon)
  );
}

/**
 * The next the sign-up hands on: the entry's, unchanged, while the choice is
 * still the one the entry named (or nothing was picked); once the visitor
 * changes it, the new choice's (null for free).
 */
export function effectiveNext(
  entryNext: string | null,
  choice: PlansChoice,
  entryChoice: PlansChoice | null,
  category: PlansCategory,
): string | null {
  return sameChoice(choice, entryChoice ?? NO_PLANS_CHOICE) ? entryNext : nextForChoice(category, choice);
}

/**
 * The billing of a paid choice that waits on the sign-up page itself — one
 * the URL's `next` does not carry (the licence panel's own redirect reads
 * that `next`, so it stays off while this is set). null when nothing paid
 * is chosen, or when the entry's `next` already is the choice.
 */
export function waitingBilling(entryNext: string | null, choice: PlansChoice, entryChoice: PlansChoice | null): Billing | null {
  if (!choice.option) return null;
  if (entryNext !== null && sameChoice(choice, entryChoice ?? NO_PLANS_CHOICE)) return null;
  return choice.option.billing;
}

/**
 * Whether the choice waits for step 5's «أكمل اختيارك»: a picked option or a
 * code with no plan that the URL's `next` does not already carry. (A code has
 * no billing, so waitingBilling stays null for it and nothing is saved as a
 * pending plan.)
 */
const REQUEST_KEYS = new Set<PlansCardKey>(
  [...PLANS_CONFIG.provider.cards, ...PLANS_CONFIG.ngo.cards, ...PLANS_CONFIG.government.cards].map(c => c.key),
);

export function choiceWaits(entryNext: string | null, choice: PlansChoice, entryChoice: PlansChoice | null): boolean {
  if (!choice.option && !(choice.card && REQUEST_KEYS.has(choice.card)) && !isCodeOnly(choice)) return false;
  return !(entryNext !== null && sameChoice(choice, entryChoice ?? NO_PLANS_CHOICE));
}

/**
 * Merge review I-1 (L-31 + L-36): where the licence panel on step 5 goes once
 * the account is verified — the choice step 4 left, never the link's
 * abandoned next. A choice that waits → its own continuation (the checkout
 * with its code, or the code's page): the same link as «أكمل اختيارك».
 * Otherwise the hand-off: the link's next while untouched; null (free) → the
 * dashboard (afterVerifiedHref).
 */
export function licencePanelNext(
  entryNext: string | null,
  choice: PlansChoice,
  entryChoice: PlansChoice | null,
  category: PlansCategory,
): string | null {
  const waiting = choiceWaits(entryNext, choice, entryChoice) ? nextForChoice(category, choice) : null;
  return waiting ?? effectiveNext(entryNext, choice, entryChoice, category);
}

/**
 * Phase 2 (the client form, an individual): where the sign-up goes on to —
 * a choice that waits (its checkout with its code, the code's page), else the
 * hand-off (the link's next while untouched, the new choice's once changed,
 * null for free). The same rule as the licence panel's exit, with no licence.
 */
export function plansHandoffNext(
  entryNext: string | null,
  choice: PlansChoice,
  entryChoice: PlansChoice | null,
  category: PlansCategory,
): string | null {
  if (category === "ngo" || category === "government") {
    if (choice.card) return nextForChoice(category, choice);
    if (!entryNext || entryChoice) return null;
    // A previous account type's payment or quote must not follow the free choice.
    try {
      const url = new URL(entryNext, BASE);
      const path = url.pathname.toLowerCase().replace(/\/+$/, "");
      if (url.origin !== BASE || ["/checkout", LAWS_OFFER_PATH, REDEEM_PATH, "/plans"].includes(path)
        || (path === "/contact" && url.searchParams.has("plan"))) return null;
    } catch {
      return null;
    }
    return entryNext;
  }
  return licencePanelNext(entryNext, choice, entryChoice, category);
}

/**
 * Merge review I-2: the kept choice (keptChoice.ts, replayed by /verify-phone
 * and /login) is dropped when the sign-up hands on no next and either the
 * link had one (changed to free) or the visitor picked on the plans step and
 * then dropped it (a plan or a code removed). A page nobody touched leaves an
 * earlier guest checkout's kept choice alone.
 */
export function dropsKeptChoice(signupNext: string | null, entryNext: string | null, picked: boolean): boolean {
  return signupNext === null && (entryNext !== null || picked);
}

/**
 * The choice once a card is picked: the code kept, and its only option picked
 * with it (the individual's smart plan is sold yearly only — nothing to choose
 * at level 2). A card with several options waits for level 2.
 */
export function pickedCardChoice(card: PlansCard, coupon: string | null): PlansChoice {
  return { card: card.key, option: card.options.length === 1 ? card.options[0] : null, coupon };
}

/**
 * False while a card is picked without its level-2 option («أرسل الطلب» waits,
 * and the step says why). One service has no option: ready as soon as picked.
 * ربعي («قريباً») is never ready.
 */
export function plansChoiceReady(choice: PlansChoice): boolean {
  return choice.card === null || choice.option !== null || choice.card === "service" || REQUEST_KEYS.has(choice.card);
}
