import { Plan } from "./pricing.types";
import { libraryPlanPointsLine } from "../../lib/points/pointsSettings";

/**
 * pricing.library.ts
 * ─────────────────────────────────────────────────────────────
 * Stand-alone Library subscription plans.
 * Shown when audience is "lawyers" or "firms" AND libraryMode === true
 * (a firm: the 3 / 6 / 12-month passes and the named seat card — owner v9).
 *
 * Pricing: the price book (src/lib/pricing/priceBook.ts) is the source of
 * truth — the cards carry no typed price for the individual plans:
 *   lib-m1:     1,199 SAR / month (batch l20: LAWYER30 spec v3.4, 28 Nov 2026)
 *   lib-q1:     1,990 SAR / 3 months
 *   lib-q2:     3,790 SAR / 6 months
 *   lib-annual: 6,990 SAR / year (batch l9: owner register 14 item 1, 19 Nov 2026)
 *
 * No `priceOriginal` and no «خصم ٥٠٪ لفترة الإطلاق» pill: the struck-through
 * "was" prices (2,000 / 3,500 / 6,000, and 2× every firm-library price) were
 * never charged anywhere, and the percentage matched none of them (the real
 * gaps were 17–25%). A reference price comes back only once a real one exists.
 *
 * All plans include:
 *   ✓ Full access to laws, regulations, judicial principles
 *   ✓ Advanced search in the legal library — the texts only; AI tools spend
 *     the user's points (owner answer ١٩٩, 2026-10-18)
 *   ✗ No colleague invitations: owner answer ٩٣ (20 Nov 2026, batch l12)
 *     stopped the library invitation codes and the colleague invite, so no
 *     card promises one. Nothing notifies subscribers of new legislation, so
 *     no card promises legislative alerts.
 * ─────────────────────────────────────────────────────────────
 */

export const plansLibrary: { ar: Plan[]; en: Plan[] } = {
  ar: [
    {
      id: "lib-m1",
      name: "شهري",
      badge: null,
      periodMonthly: "ر.س / شهر",
      periodYearly:  "ر.س / شهر",
      desc: "وصول كامل للمكتبة القانونية لمدة شهر (٣٠ يوماً)، دفعة واحدة بلا تجديد تلقائي",
      target: "للتجربة",
      pricingFormulaLabel: "حساب لمستخدم واحد (١ مقعد)",
      cta: "اشترك الآن",
      ctaHref: "/laws/subscribe?plan=lib-m1",
      highlighted: false,
      color: "border-blue-200/60 dark:border-blue-500/20",
      features: {
        ai: [
          // l20 (LAWYER30 v3.4 §2.1): 25 points (5 questions), below the quarterly 50
          libraryPlanPointsLine("lib-m1", "ar"),
          "وصول كامل للأنظمة واللوائح والمبادئ القضائية",
          "بحث متقدّم في المكتبة القانونية",
        ],
        platform: [
          "قراءة هادئة — وضع التركيز",
          "حفظ المفضلة والملاحظات",
        ],
        support: ["دعم بريد إلكتروني"],
      },
    },
    {
      id: "lib-q1",
      name: "ربع سنوي",
      badge: null,
      periodMonthly: "ر.س / ٣ أشهر",
      periodYearly:  "ر.س / ٣ أشهر",
      desc: "وصول كامل للمكتبة القانونية لمدة ٣ أشهر",
      target: "للتجربة",
      pricingFormulaLabel: "حساب لمستخدم واحد (١ مقعد)",
      cta: "اشترك الآن",
      ctaHref: "/laws/subscribe?plan=lib-q1",
      highlighted: false,
      color: "border-blue-200/60 dark:border-blue-500/20",
      features: {
        ai: [
          // l9 (file 15 row 13): the points the plan includes (library_plan_points)
          libraryPlanPointsLine("lib-q1", "ar"),
          "وصول كامل للأنظمة واللوائح والمبادئ القضائية",
          "بحث متقدّم في المكتبة القانونية",
        ],
        platform: [
          "قراءة هادئة — وضع التركيز",
          "حفظ المفضلة والملاحظات",
        ],
        support: ["دعم بريد إلكتروني"],
      },
    },
    {
      id: "lib-q2",
      name: "نصف سنوي",
      badge: null,
      periodMonthly: "ر.س / ٦ أشهر",
      periodYearly:  "ر.س / ٦ أشهر",
      desc: "وصول كامل للمكتبة القانونية لمدة ٦ أشهر",
      target: "للمحترفين",
      pricingFormulaLabel: "حساب لمستخدم واحد (١ مقعد)",
      cta: "اشترك الآن",
      ctaHref: "/laws/subscribe?plan=lib-q2",
      highlighted: true,
      color: "border-royal/20",
      features: {
        ai: [
          // l9 (file 15 row 13): the points the plan includes (library_plan_points)
          libraryPlanPointsLine("lib-q2", "ar"),
          "وصول كامل للأنظمة واللوائح والمبادئ القضائية",
          "بحث متقدّم في المكتبة القانونية",
        ],
        platform: [
          "قراءة هادئة — وضع التركيز",
          "حفظ المفضلة والملاحظات",
          "إضافة للمسودة والحافظة",
        ],
        support: ["دعم واتساب"],
      },
    },
    {
      id: "lib-annual",
      name: "سنوي",
      // No «الأوفر قيمة والأكثر اعتماداً» badge (owner, Q164, 2026-10-03): no
      // subscription data supports an adoption claim.
      badge: null,
      periodMonthly: "ر.س / سنة",
      periodYearly:  "ر.س / سنة",
      desc: "وصول كامل للمكتبة القانونية لمدة ١٢ شهراً",
      target: "للمكاتب",
      pricingFormulaLabel: "حساب لمستخدم واحد (١ مقعد)",
      cta: "اشترك الآن",
      ctaHref: "/laws/subscribe?plan=lib-annual",
      highlighted: false,
      color: "border-gold/20",
      features: {
        ai: [
          // l9 (file 15 row 13): the points the plan includes (library_plan_points)
          libraryPlanPointsLine("lib-annual", "ar"),
          "وصول كامل للأنظمة واللوائح والمبادئ القضائية",
          "بحث متقدّم في المكتبة القانونية",
          "تصدير نصوص الأنظمة بصيغة PDF",
        ],
        platform: [
          "قراءة هادئة — وضع التركيز",
          "حفظ المفضلة والملاحظات",
          "إضافة للمسودة والحافظة",
          "مشاركة مقتطفات الأنظمة",
        ],
        support: ["دعم عبر واتساب", "مدير حساب شخصي"],
      },
    },
  ],
  en: [
    {
      id: "lib-m1",
      name: "Monthly",
      badge: null,
      periodMonthly: "SAR / month",
      periodYearly:  "SAR / month",
      desc: "Full library access for one month (30 days), one payment, no auto-renewal",
      target: "Trial",
      pricingFormulaLabel: "1 user account (1 seat)",
      cta: "Subscribe Now",
      ctaHref: "/laws/subscribe?plan=lib-m1",
      highlighted: false,
      color: "border-blue-200/60 dark:border-blue-500/20",
      features: {
        ai: [
          // l20 (LAWYER30 v3.4 §2.1): 25 points (5 questions), below the quarterly 50
          libraryPlanPointsLine("lib-m1", "en"),
          "Full access to laws, regulations & principles",
          "Advanced search in the legal library",
        ],
        platform: [
          "Focus reading mode",
          "Favorites & notes",
        ],
        support: ["Email support"],
      },
    },
    {
      id: "lib-q1",
      name: "Quarterly",
      badge: null,
      periodMonthly: "SAR / 3 months",
      periodYearly:  "SAR / 3 months",
      desc: "Full library access for 3 months",
      target: "Trial",
      pricingFormulaLabel: "1 user account (1 seat)",
      cta: "Subscribe Now",
      ctaHref: "/laws/subscribe?plan=lib-q1",
      highlighted: false,
      color: "border-blue-200/60 dark:border-blue-500/20",
      features: {
        ai: [
          // l9 (file 15 row 13): the points the plan includes (library_plan_points)
          libraryPlanPointsLine("lib-q1", "en"),
          "Full access to laws, regulations & principles",
          "Advanced search in the legal library",
        ],
        platform: [
          "Focus reading mode",
          "Favorites & notes",
        ],
        support: ["Email support"],
      },
    },
    {
      id: "lib-q2",
      name: "Semi-Annual",
      badge: null,
      periodMonthly: "SAR / 6 months",
      periodYearly:  "SAR / 6 months",
      desc: "Full library access for 6 months",
      target: "Professionals",
      pricingFormulaLabel: "1 user account (1 seat)",
      cta: "Subscribe Now",
      ctaHref: "/laws/subscribe?plan=lib-q2",
      highlighted: true,
      color: "border-royal/20",
      features: {
        ai: [
          // l9 (file 15 row 13): the points the plan includes (library_plan_points)
          libraryPlanPointsLine("lib-q2", "en"),
          "Full access to laws, regulations & principles",
          "Advanced search in the legal library",
        ],
        platform: [
          "Focus reading mode",
          "Favorites & notes",
          "Draft cart & clipboard",
        ],
        support: ["WhatsApp support"],
      },
    },
    {
      id: "lib-annual",
      name: "Annual",
      badge: null,
      periodMonthly: "SAR / year",
      periodYearly:  "SAR / year",
      desc: "Full library access for 12 months",
      target: "Firms",
      pricingFormulaLabel: "1 user account (1 seat)",
      cta: "Subscribe Now",
      ctaHref: "/laws/subscribe?plan=lib-annual",
      highlighted: false,
      color: "border-gold/20",
      features: {
        ai: [
          // l9 (file 15 row 13): the points the plan includes (library_plan_points)
          libraryPlanPointsLine("lib-annual", "en"),
          "Full access to laws, regulations & principles",
          "Advanced search in the legal library",
          "Export law texts as PDF",
        ],
        platform: [
          "Focus reading mode",
          "Favorites & notes",
          "Draft cart & clipboard",
          "Share law excerpts",
        ],
        support: ["WhatsApp support", "Dedicated account manager"],
      },
    },
  ],
};

// Owner v9 (16 Dec 2026, OWN16-28 / decision 3): a law firm's team reaches
// the library through NAMED seats — each held by one lawyer of the team
// (librarySeats.ts; /pricing's seat card under these cards) — never a library
// open to every seat. The four «مكتب صغير … مؤسسة» cards (one yearly price for
// 1–5, 6–20, 21–50 or 51+ active seats, through sales; owner ٢٠٠) sold
// exactly that and are gone. The firms' library section shows the book's
// 3 / 6 / 12-month passes for the office account itself: the same three as
// the firm's library card on /plans (plansStep.ts, ruling 2).
const FIRM_LIBRARY_PASS_IDS: readonly string[] = ["lib-q1", "lib-q2", "lib-annual"];

export const plansFirmsLibrary: { ar: Plan[]; en: Plan[] } = {
  ar: plansLibrary.ar.filter((plan) => FIRM_LIBRARY_PASS_IDS.includes(plan.id)),
  en: plansLibrary.en.filter((plan) => FIRM_LIBRARY_PASS_IDS.includes(plan.id)),
};
