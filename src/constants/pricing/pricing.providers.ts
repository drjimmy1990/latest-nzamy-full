import { Scales, MagnifyingGlass, Brain, ShieldCheck, Star } from "@phosphor-icons/react";
import { Plan, ComparisonCategory } from "./pricing.types";
import { aiToolPriceText } from "@/lib/ai/toolPointsDisplay";
import { COMMISSION_PCT, commissionPctText } from "@/lib/pricing/commission";

// ─── Plans: Service Providers (موثق / محكم / معقب) — Simple 3 Tiers ───────────
// الفلسفة: عمل مقدمي الخدمات بسيط ولا يحتاج تعقيد الباقات الكثيرة.
// ٣ مستويات فقط تعتمد على تقليل العمولة وزيادة الظهور.
// Commission (owner ٤٢١, src/lib/pricing/commission.ts): 15% free accounts,
// 7% any subscriber (pro, elite, the consultant), 5% only founders and
// firm-enterprise — so pro and elite now pay the same rate and differ in
// visibility. The marketplace is parked (BETA_MONOPOLY_MODE): display only.
// Owner ٢٦٨ (29 Nov, batch seo4, «اعمل الصح»): no plan buys a place in search
// results (the fairness charter, src/lib/lawyers/cityPages.ts) — the elite
// plan's «Top Listing» and the comparison's search-ranking row are gone. No
// listing orders providers by plan (the directory sorts by experience or rate,
// the city pages rotate), so nothing else changed. Prices unchanged.
// Batch l20 (owner ٢٦٨, decisions file of 29 Nov): its replacement — «إشعارات
// فورية بطلبات السوق المطابقة لتخصصك ومدينتك + شارة موثّق معتمد وملف مهني
// موسّع» — is shown marked «قيد التفعيل», both parts: nothing notifies a
// lawyer of a new market request today (20261206_40: «broadcast» is the
// request appearing in the list), and the verified seal and the profile are
// every verified lawyer's, not tied to this plan — so neither is sold as live.
// The comparison's «سكرتير ذكي» went too (owner ١١٥: the secretary is «قريباً»).
// l20 fixer (review F9): no provider plan is sold in code (no provider-pro /
// provider-elite item in the catalog), so nothing plan-bound is delivered:
// no priority / VIP WhatsApp support, no «محترف» badge on a profile, no
// performance analytics (the provider earnings page is sample data), and no
// weekly AI allowance (AI tools are paid in points; no weekly cap exists).
// Those lines are marked «قيد التفعيل» / "coming soon" — nothing removed,
// no price changed.
const SOON_AR = (s: string) => `${s} (قيد التفعيل)`;
const SOON_EN = (s: string) => `${s} (coming soon)`;
const ELITE_MARKET_ALERTS_AR = "إشعارات فورية بطلبات السوق المطابقة لتخصصك ومدينتك (قيد التفعيل)";
const ELITE_BADGE_PROFILE_AR = "شارة موثّق معتمد وملف مهني موسّع (قيد التفعيل)";
const ELITE_MARKET_ALERTS_EN = "Instant alerts for market requests matching your specialty and city (coming soon)";
const ELITE_BADGE_PROFILE_EN = "Certified verified badge and an extended professional profile (coming soon)";
const FREE_PCT = COMMISSION_PCT.free;
const SUB_PCT = COMMISSION_PCT.subscriber;
const pctAr = (n: number) => commissionPctText(n, "ar");
const pctEn = (n: number) => commissionPctText(n, "en");
export const plansProviders: { ar: Plan[]; en: Plan[] } = {
  ar: [
    {
      id: "provider-free", name: "أساسي", badge: null,
      priceMonthly: "مجاني", priceYearly: "مجاني", periodMonthly: "", periodYearly: "",
      desc: "استقبل طلبات العملاء فوراً وادفع عمولة فقط عند التنفيذ.",
      target: "جميع مقدمي الخدمات", cta: "سجّل مجاناً",
      ctaHref: "/register/provider?type=service", highlighted: false, color: "border-slate-200/50",
      commissionPct: FREE_PCT,
      features: {
        ai: ["أدوات AI أساسية: ٥ استخدامات/أسبوع (قيد التفعيل)", "قوالب مبسطة للعمل", null, null],
        platform: ["ملف شخصي في السوق", "استقبال طلبات العملاء", "نظام مراسلة", null],
        support: [`عمولة المنصة: ${pctAr(FREE_PCT)} من كل عملية`, "دعم فني بالبريد"],
      },
    },
    {
      id: "provider-pro", name: "احترافي", badge: null,
      priceMonthly: "٢,٩٨٨", priceYearly: "٢,٩٨٨", periodMonthly: "ر.س / سنة", periodYearly: "ر.س / سنة",
      desc: `عمولة أقل (${pctAr(SUB_PCT)})، ومزايا الباقة الإضافية قيد التفعيل.`,
      target: "المحترفون النشطون", cta: "اشترك سنوياً",
      ctaHref: "/register/provider?type=service&plan=pro", highlighted: true, color: "border-royal/20",
      commissionPct: SUB_PCT,
      features: {
        ai: ["أدوات AI: ٣٠ استخداماً/أسبوع (قيد التفعيل)", "المكتبة القانونية باشتراك", "قوالب متقدمة (توثيق/تحكيم)", null],
        platform: ["شارة «محترف» على ملفك (قيد التفعيل)", "إحصائيات أداء أساسية (قيد التفعيل)", null, null],
        support: [`عمولة المنصة: ${pctAr(SUB_PCT)}`, "دعم فني عبر واتساب"],
      },
    },
    {
      id: "provider-elite", name: "نخبة", badge: "~٤٩٩ ر.س / شهر",
      priceMonthly: "٥,٩٨٨", priceYearly: "٥,٩٨٨", periodMonthly: "ر.س / سنة", periodYearly: "ر.س / سنة",
      desc: `عمولة المشتركين (${pctAr(SUB_PCT)})، ومزايا النخبة قيد التفعيل.`,
      target: "الخبراء المعتمدون", cta: "انضم للنخبة",
      ctaHref: "/register/provider?type=service&plan=elite", highlighted: false, color: "border-gold/30",
      commissionPct: SUB_PCT,
      features: {
        // No «السكرتير الذكي + تنبيهات» (owner ١١٥): the secretary is «قريباً»,
        // so no plan sells it.
        ai: ["استخدام AI مفتوح لدورك (قيد التفعيل)", "المكتبة القانونية باشتراك", null],
        platform: [ELITE_MARKET_ALERTS_AR, ELITE_BADGE_PROFILE_AR, null, null],
        support: [`عمولة المنصة: ${pctAr(SUB_PCT)}`, "دعم واتساب بأولوية (قيد التفعيل)"],
      },
    },
    {
      id: "consultant-independent", name: "مستشار مستقل", badge: "المادة ١٨",
      // Owner answer ١٧٣ (2026-10-16): the same price and point use as
      // «المحامي المحترف»; the difference is the dashboard rights (Art. 18).
      // Yearly only, with no points (owner ٢٩١): points come from top-ups.
      periodMonthly: "ر.س / شهر", periodYearly: "ر.س / سنة",
      desc: "للمستشارين القانونيين المستقلين: دراسة الأنظمة وصياغة العقود والاستشارات، بلا ترافع ولا إدارة جلسات (المادة ١٨ من نظام المحاماة).",
      target: "المستشارون القانونيون المستقلون", cta: "اشترك الآن",
      ctaHref: "/register/provider?type=consultant&plan=independent", highlighted: false, color: "border-purple-300",
      commissionPct: SUB_PCT,
      features: {
        // The registry's charge (Wave 1 task 4), never a figure typed here.
        ai: ["النقاط بحزم الشحن المستقلة، بتكلفة أدوات باقة المحامي نفسها", `صياغة العقود وتدقيقها: ${aiToolPriceText("contracts-pro", "ar")}`, `المساعد القانوني: ${aiToolPriceText("assistant", "ar")}`, null],
        platform: ["العملاء والملفات الاستشارية والتقويم", "ملف مهني للمستشار", "🚫 لا ترافع ولا إدارة جلسات (المادة ١٨)", null],
        support: [],
      },
    },
  ],
  en: [
    {
      id: "provider-free", name: "Basic", badge: null,
      priceMonthly: "Free", priceYearly: "Free", periodMonthly: "", periodYearly: "",
      desc: "Receive client requests instantly. Pay commission only when you earn.",
      target: "All Service Providers", cta: "Sign Up Free",
      ctaHref: "/register/provider?type=service", highlighted: false, color: "border-slate-200/50",
      commissionPct: FREE_PCT,
      features: {
        ai: ["Basic AI tools: 5 uses/week (coming soon)", "Simple work templates", null, null],
        platform: ["Marketplace profile", "Receive client requests", "Messaging system", null],
        support: [`Platform commission: ${pctEn(FREE_PCT)}`, "Email support"],
      },
    },
    {
      id: "provider-pro", name: "Professional", badge: null,
      priceMonthly: "2,988", priceYearly: "2,988", periodMonthly: "SAR / year", periodYearly: "SAR / year",
      desc: `Lower commission (${pctEn(SUB_PCT)}); the plan's extra features are coming soon.`,
      target: "Active Professionals", cta: "Subscribe Yearly",
      ctaHref: "/register/provider?type=service&plan=pro", highlighted: true, color: "border-royal/20",
      commissionPct: SUB_PCT,
      features: {
        ai: ["AI tools: 30 uses/week (coming soon)", "Legal library by subscription", "Advanced templates (Notary/Arbitration)", null],
        platform: ["Professional badge (coming soon)", "Basic analytics (coming soon)", null, null],
        support: [`Platform commission: ${pctEn(SUB_PCT)}`, "WhatsApp support"],
      },
    },
    {
      id: "provider-elite", name: "Elite", badge: "~499 SAR/mo",
      priceMonthly: "5,988", priceYearly: "5,988", periodMonthly: "SAR / year", periodYearly: "SAR / year",
      desc: `Subscriber commission (${pctEn(SUB_PCT)}); the elite features are coming soon.`,
      target: "Certified Experts", cta: "Join the Elite",
      ctaHref: "/register/provider?type=service&plan=elite", highlighted: false, color: "border-gold/30",
      commissionPct: SUB_PCT,
      features: {
        ai: ["Unlimited AI for your role (coming soon)", "Legal library by subscription", null],
        platform: [ELITE_MARKET_ALERTS_EN, ELITE_BADGE_PROFILE_EN, null, null],
        support: [`Platform commission: ${pctEn(SUB_PCT)}`, "Priority WhatsApp support (coming soon)"],
      },
    },
    // Moved here from the `ar` list, where it rendered an English card on the
    // Arabic page with the same React key as the Arabic consultant card.
    {
      id: "consultant-independent", name: "Independent Consultant", badge: "Article 18",
      periodMonthly: "SAR / month", periodYearly: "SAR / year",
      desc: "For independent legal consultants: statutory research, contract drafting and advice — no pleading or hearing management (Article 18).",
      target: "Independent Legal Consultants", cta: "Subscribe Now",
      ctaHref: "/register/provider?type=consultant&plan=independent", highlighted: false, color: "border-purple-300",
      commissionPct: SUB_PCT,
      features: {
        ai: ["Points from separate top-ups, at the lawyer plan's tool costs", `Contract drafting and review: ${aiToolPriceText("contracts-pro", "en")}`, `Legal assistant: ${aiToolPriceText("assistant", "en")}`, null],
        platform: ["Clients, advisory files and calendar", "Consultant profile", "🚫 No pleading or hearing management (Art. 18)", null],
        support: [],
      },
    },
  ],
};

// ─── Comparison Tables: Providers ─────────────────────────────────────────────
export const comparisonProviders: { ar: ComparisonCategory[]; en: ComparisonCategory[] } = {
  ar: [
    { category: "العمولة والتكلفة", icon: Scales, rows: [
      { feature: "عمولة المنصة من أرباحك", "provider-free": pctAr(FREE_PCT), "provider-pro": pctAr(SUB_PCT), "provider-elite": pctAr(SUB_PCT) },
      { feature: "الاشتراك السنوي", "provider-free": "مجاني", "provider-pro": "٢,٩٨٨ ر.س", "provider-elite": "٥,٩٨٨ ر.س" },
    ]},
    { category: "أدوات الذكاء الاصطناعي", icon: Brain, rows: [
      { feature: "استخدام أدوات AI", "provider-free": SOON_AR("٥/أسبوع"), "provider-pro": SOON_AR("٣٠/أسبوع"), "provider-elite": SOON_AR("مفتوح") },
      { feature: "المكتبة القانونية", "provider-free": "❌", "provider-pro": "باشتراك", "provider-elite": "باشتراك" },
      { feature: "قوالب العمل", "provider-free": "أساسية", "provider-pro": "متقدمة", "provider-elite": "متقدمة" },
    ]},
    { category: "الظهور والسوق", icon: Star, rows: [
      { feature: "علامة الثقة (Badge)", "provider-free": "❌", "provider-pro": "محترف (قيد التفعيل)", "provider-elite": "موثّق معتمد (قيد التفعيل)" },
    ]},
  ],
  en: [
    { category: "Commission & Cost", icon: Scales, rows: [
      { feature: "Platform commission", "provider-free": pctEn(FREE_PCT), "provider-pro": pctEn(SUB_PCT), "provider-elite": pctEn(SUB_PCT) },
      { feature: "Annual subscription", "provider-free": "Free", "provider-pro": "2,988 SAR", "provider-elite": "5,988 SAR" },
    ]},
    { category: "AI Tools", icon: Brain, rows: [
      { feature: "AI tool usage", "provider-free": SOON_EN("5/week"), "provider-pro": SOON_EN("30/week"), "provider-elite": SOON_EN("Unlimited") },
      { feature: "Legal Library", "provider-free": "❌", "provider-pro": "By subscription", "provider-elite": "By subscription" },
      { feature: "Work templates", "provider-free": "Basic", "provider-pro": "Advanced", "provider-elite": "Advanced" },
    ]},
    { category: "Visibility & Market", icon: Star, rows: [
      { feature: "Trust Badge", "provider-free": "❌", "provider-pro": "Professional (coming soon)", "provider-elite": "Certified verified (coming soon)" },
    ]},
  ],
};
