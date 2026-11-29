import { Plan } from "./pricing.types";
import { libraryPlanPointsLine } from "../../lib/points/pointsSettings";

/**
 * pricing.library.ts
 * ─────────────────────────────────────────────────────────────
 * Stand-alone Library subscription plans.
 * Shown when audience is "lawyers" or "firms" AND libraryMode === true.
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

export const plansFirmsLibrary: { ar: Plan[]; en: Plan[] } = {
  ar: [
    {
      id: "lib-firm-small",
      name: "مكتب صغير",
      badge: "١–٥ أعضاء",
      priceMonthly: "٤٬٨٠٠",
      priceYearly:  "٤٬٨٠٠",
      periodMonthly: "ر.س / سنة",
      periodYearly:  "ر.س / سنة",
      desc: "مثالي للمكاتب الصغيرة وفرق العمل المحدودة",
      target: "١–٥ أعضاء",
      pricingFormulaLabel: "متاح لـ ١ إلى ٥ مستخدمين (مقاعد)",
      cta: "اشترك الآن",
      ctaHref: "/contact?type=firm-library",
      highlighted: false,
      color: "border-blue-200/60 dark:border-blue-500/20",
      features: {
        ai: [
          "وصول كامل للأنظمة واللوائح والمبادئ القضائية",
          "بحث متقدّم في المكتبة القانونية",
        ],
        platform: [
          "١–٥ مقاعد نشطة",
          "قراءة هادئة — وضع التركيز",
          "حفظ المفضلة والملاحظات المشتركة",
        ],
        support: ["دعم بريد إلكتروني وواتساب"],
      },
    },
    {
      id: "lib-firm-medium",
      name: "شركة متوسطة",
      badge: "٦–٢٠ عضواً",
      priceMonthly: "١٢٬٠٠٠",
      priceYearly:  "١٢٬٠٠٠",
      periodMonthly: "ر.س / سنة",
      periodYearly:  "ر.س / سنة",
      desc: "لشركات المحاماة المتوسطة ذات الفرق المتعددة",
      target: "٦–٢٠ عضواً",
      pricingFormulaLabel: "متاح لـ ٦ إلى ٢٠ مستخدماً (مقاعد)",
      cta: "اشترك الآن",
      ctaHref: "/contact?type=firm-library",
      highlighted: true,
      color: "border-royal/20",
      features: {
        ai: [
          "وصول كامل للأنظمة واللوائح والمبادئ القضائية",
          "بحث متقدّم في المكتبة القانونية",
        ],
        platform: [
          "٦–٢٠ مقعداً نشطاً",
          "قراءة هادئة — وضع التركيز",
          "حفظ المفضلة والملاحظات المشتركة",
        ],
        support: ["دعم عبر واتساب"],
      },
    },
    {
      id: "lib-firm-large",
      name: "شركة كبيرة",
      badge: "٢١–٥٠ عضواً",
      priceMonthly: "٢٤٬٠٠٠",
      priceYearly:  "٢٤٬٠٠٠",
      periodMonthly: "ر.س / سنة",
      periodYearly:  "ر.س / سنة",
      desc: "لشركات المحاماة الكبرى والشركاء المتعددين",
      target: "٢١–٥٠ عضواً",
      pricingFormulaLabel: "متاح لـ ٢١ إلى ٥٠ مستخدماً (مقاعد)",
      cta: "اشترك الآن",
      ctaHref: "/contact?type=firm-library",
      highlighted: false,
      color: "border-gold/20",
      features: {
        ai: [
          "وصول كامل للأنظمة واللوائح والمبادئ القضائية",
          "بحث متقدّم في المكتبة القانونية",
        ],
        platform: [
          "٢١–٥٠ مقعداً نشطاً",
          "قراءة هادئة — وضع التركيز",
          "حفظ المفضلة والملاحظات المشتركة",
        ],
        support: ["دعم عبر واتساب", "مدير حساب مخصص"],
      },
    },
    {
      id: "lib-firm-enterprise",
      name: "مؤسسي",
      badge: "٥٠+ عضو",
      priceMonthly: "مخصص",
      priceYearly:  "مخصص",
      periodMonthly: "سنوياً",
      periodYearly:  "سنوياً",
      desc: "للكيانات الكبرى والشبكات القضائية الواسعة",
      target: "٥٠+ عضو",
      pricingFormulaLabel: "عدد مقاعد مخصص (٥٠+ مستخدم)",
      cta: "تواصل معنا",
      ctaHref: "/contact",
      highlighted: false,
      color: "border-zinc-200/60 dark:border-white/10",
      features: {
        ai: [
          "وصول كامل للأنظمة واللوائح والمبادئ القضائية",
          "بحث متقدّم في المكتبة القانونية",
        ],
        platform: [
          "عدد مقاعد غير محدود أو مخصص",
          "قراءة هادئة — وضع التركيز",
          "حفظ المفضلة والملاحظات المشتركة",
        ],
        support: ["مدير حساب مخصص"],
      },
    },
  ],
  en: [
    {
      id: "lib-firm-small",
      name: "Small Office",
      badge: "1–5 seats",
      priceMonthly: "4,800",
      priceYearly:  "4,800",
      periodMonthly: "SAR / year",
      periodYearly:  "SAR / year",
      desc: "Perfect for small offices and limited teams",
      target: "1–5 seats",
      pricingFormulaLabel: "For 1 to 5 users (seats)",
      cta: "Subscribe Now",
      ctaHref: "/contact?type=firm-library",
      highlighted: false,
      color: "border-blue-200/60 dark:border-blue-500/20",
      features: {
        ai: [
          "Full access to laws, regulations & principles",
          "Advanced search in the legal library",
        ],
        platform: [
          "1–5 active seats",
          "Focus reading mode",
          "Shared favorites & notes",
        ],
        support: ["Email & WhatsApp support"],
      },
    },
    {
      id: "lib-firm-medium",
      name: "Medium Firm",
      badge: "6–20 seats",
      priceMonthly: "12,000",
      priceYearly:  "12,000",
      periodMonthly: "SAR / year",
      periodYearly:  "SAR / year",
      desc: "For medium law firms with multiple practice groups",
      target: "6–20 seats",
      pricingFormulaLabel: "For 6 to 20 users (seats)",
      cta: "Subscribe Now",
      ctaHref: "/contact?type=firm-library",
      highlighted: true,
      color: "border-royal/20",
      features: {
        ai: [
          "Full access to laws, regulations & principles",
          "Advanced search in the legal library",
        ],
        platform: [
          "6–20 active seats",
          "Focus reading mode",
          "Shared favorites & notes",
        ],
        support: ["WhatsApp support"],
      },
    },
    {
      id: "lib-firm-large",
      name: "Large Firm",
      badge: "21–50 seats",
      priceMonthly: "24,000",
      priceYearly:  "24,000",
      periodMonthly: "SAR / year",
      periodYearly:  "SAR / year",
      desc: "For major law firms and multi-partner networks",
      target: "21–50 seats",
      pricingFormulaLabel: "For 21 to 50 users (seats)",
      cta: "Subscribe Now",
      ctaHref: "/contact?type=firm-library",
      highlighted: false,
      color: "border-gold/20",
      features: {
        ai: [
          "Full access to laws, regulations & principles",
          "Advanced search in the legal library",
        ],
        platform: [
          "21–50 active seats",
          "Focus reading mode",
          "Shared favorites & notes",
        ],
        support: ["WhatsApp support & account manager"],
      },
    },
    {
      id: "lib-firm-enterprise",
      name: "Corporate / Enterprise",
      badge: "50+ seats",
      priceMonthly: "Custom",
      priceYearly:  "Custom",
      periodMonthly: "annually",
      periodYearly:  "annually",
      desc: "For national networks and major judicial entities",
      target: "50+ seats",
      pricingFormulaLabel: "Custom seat limit (50+ users)",
      cta: "Contact Us",
      ctaHref: "/contact",
      highlighted: false,
      color: "border-zinc-200/60 dark:border-white/10",
      features: {
        ai: [
          "Full access to laws, regulations & principles",
          "Advanced search in the legal library",
        ],
        platform: [
          "Unlimited or custom seats",
          "Focus reading mode",
          "Shared favorites & notes",
        ],
        support: ["Dedicated account manager"],
      },
    },
  ],
};
