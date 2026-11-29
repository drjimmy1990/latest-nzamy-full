"use client";

import { motion } from "framer-motion";
import { useState } from "react";
import {
  Scales,
  Brain,
  ChartBar,
  Users,
  FileText,
  Lightning,
  Check,
  ArrowLeft,
  ArrowRight,
  Briefcase,
  ShieldCheck,
  CalendarBlank,
  Bell,
  ChatCircleDots,
  CurrencyDollar,
  Buildings,
  CaretDown,
} from "@phosphor-icons/react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { useTheme } from "@/components/ThemeProvider";
import Link from "next/link";
import { VAT_NOTICE } from "@/lib/pricing/vatNotice";
import { bookPriceText } from "@/lib/pricing/priceBook";

// ─── Data ────────────────────────────────────────────────────────────────────

const features = {
  ar: [
    { icon: Brain, title: "مساعد AI متخصص", desc: "ذكاء اصطناعي مُدرَّب على الأنظمة والتشريعات السعودية يساعدك في الصياغة والبحث والتحليل.", color: "from-violet-500 to-purple-600" },
    { icon: ChartBar, title: "لوحة تحكم متكاملة", desc: "تابع قضاياك ومواعيدك وأتعابك ومستنداتك من مكان واحد مع إحصائيات لحظية.", color: "from-royal to-emerald-600" },
    { icon: Users, title: "إدارة الموكلين", desc: "قاعدة بيانات ذكية لجميع موكليك مع سجل كامل للتواصل والمستندات والاتفاقيات.", color: "from-blue-500 to-cyan-600" },
    { icon: FileText, title: "مكتبة قوالب ذكية", desc: "قوالب قانونية جاهزة يمكن تخصيصها بالذكاء الاصطناعي.", color: "from-amber-500 to-orange-600" },
    { icon: CalendarBlank, title: "إدارة المواعيد", desc: "تقويم ذكي مدمج مع محكمة.جوف وإشعارات تلقائية للجلسات والمواعيد النهائية.", color: "from-pink-500 to-rose-600" },
    { icon: CurrencyDollar, title: "نظام الأتعاب والفواتير", desc: "إصدار فواتير احترافية وتتبع المدفوعات — يسدّد موكّلو مكتبك أتعابهم لك بالطريقة التي تعتمدها، وتسجّلها في النظام.", color: "from-teal-500 to-green-600" },
  ],
  en: [
    { icon: Brain, title: "Specialized AI Assistant", desc: "AI that takes Saudi laws and regulations as its source to help you draft, research, and analyze.", color: "from-violet-500 to-purple-600" },
    { icon: ChartBar, title: "Integrated Dashboard", desc: "Track your cases, appointments, fees, and documents in one place with real-time stats.", color: "from-royal to-emerald-600" },
    { icon: Users, title: "Client Management", desc: "Smart database for all your clients with full communication history, docs, and agreements.", color: "from-blue-500 to-cyan-600" },
    { icon: FileText, title: "Smart Template Library", desc: "Ready-made legal templates you can tailor with AI.", color: "from-amber-500 to-orange-600" },
    { icon: CalendarBlank, title: "Appointment Management", desc: "Smart calendar integrated with court portals with auto-notifications.", color: "from-pink-500 to-rose-600" },
    { icon: CurrencyDollar, title: "Fees & Invoicing", desc: "Issue professional invoices and track payments — your office's own clients pay you the way you choose, and you record it in the system.", color: "from-teal-500 to-green-600" },
  ],
};

// Prices come from the price book (src/lib/pricing/priceBook.ts). The pricing
// doc of 25 Oct, §2 rule 1: professionals are offered quarterly / half-yearly /
// yearly, never monthly — so the yearly price is the one shown (until P2/P6
// add the quarterly and half-yearly ones). The old 299 / 799 prices and the
// API / SSO / account-manager promises are gone.
// Extra seats go through sales (owner answer ٢١٧, 2026-10-18), and the office
// plan no longer says it includes the lawyer plan: firm plans bundle no points.
// No plan bundles points (owner ٢٩١, 26 Oct 2026): points come from top-ups.
const plans = [
  {
    // Batch l14 (owner 23 Nov, §حادي عشر #2): lawyer-pro is «إدارة المكتب»,
    // sold quarterly / half-yearly / yearly.
    name: { ar: "إدارة المكتب", en: "Office Management" },
    price: { ar: bookPriceText("lawyer-pro", "yearly", "ar"), en: bookPriceText("lawyer-pro", "yearly", "en") },
    unit: { ar: "ر.س/سنة", en: "SAR/yr" },
    desc: { ar: "للمحامي المرخّص", en: "For a licensed lawyer" },
    features: {
      ar: [
        "القضايا والجلسات والمهل",
        "الموكّلون والاستشارات والعقود",
        `أو ${bookPriceText("lawyer-pro", "quarterly", "ar")} ر.س لثلاثة أشهر، و${bookPriceText("lawyer-pro", "semiannual", "ar")} ر.س لستة أشهر`,
        `مع المكتبة القانونية: ${bookPriceText("lawyer-bundle", "yearly", "ar")} ر.س/سنة (خصم ١٥٪)`,
        "النقاط بحزم الشحن المستقلة",
      ],
      en: [
        "Cases, hearings and deadlines",
        "Clients, consultations and contracts",
        `Or SAR ${bookPriceText("lawyer-pro", "quarterly", "en")} for 3 months, SAR ${bookPriceText("lawyer-pro", "semiannual", "en")} for 6 months`,
        `With the legal library: SAR ${bookPriceText("lawyer-bundle", "yearly", "en")}/yr (15% off)`,
        "Points from separate top-ups",
      ],
    },
    highlight: false,
  },
  {
    name: { ar: "مكتب المحاماة", en: "Law Office" },
    price: { ar: bookPriceText("firm-basic", "yearly", "ar"), en: bookPriceText("firm-basic", "yearly", "en") },
    unit: { ar: "ر.س/سنة", en: "SAR/yr" },
    desc: { ar: "٥ مقاعد مشمولة", en: "5 seats included" },
    features: {
      ar: ["٥ مقاعد مشمولة", "القضايا والجلسات والمهل", "أعضاء المكتب وصلاحياتهم"],
      en: ["5 seats included", "Cases, hearings and deadlines", "Members and their permissions"],
    },
    salesLine: { ar: "مقاعد إضافية: تواصل مع المبيعات", en: "Extra seats: contact sales", href: "/contact?type=firm-seats" },
    highlight: true,
  },
  {
    name: { ar: "شركة المحاماة", en: "Law Firm" },
    price: { ar: bookPriceText("firm-enterprise", "yearly", "ar"), en: bookPriceText("firm-enterprise", "yearly", "en") },
    unit: { ar: "ر.س/سنة", en: "SAR/yr" },
    desc: { ar: "١٥ مقعداً مشمولاً", en: "15 seats included" },
    features: {
      ar: ["ما في باقة مكتب المحاماة", "١٥ مقعداً مشمولاً"],
      en: ["Everything in Law Office", "15 seats included"],
    },
    salesLine: { ar: "مقاعد إضافية: تواصل مع المبيعات", en: "Extra seats: contact sales", href: "/contact?type=firm-seats" },
    highlight: false,
  },
];

const faqs = [
  { q: { ar: "ما الفرق بين نظامي Pro ونظامي العادي؟", en: "What's the difference between Nezamy Pro and regular Nezamy?" }, a: { ar: "نظامي Pro مخصص للمحامين ومقدمي الخدمات القانونية، ويوفر أدوات متقدمة لإدارة الأعمال القانونية بالكامل، بينما نظامي العادي موجه لطالبي الخدمة.", en: "Nezamy Pro is designed for lawyers and legal service providers, offering advanced tools for full legal practice management, while regular Nezamy is for service seekers." } },
  { q: { ar: "هل يمكنني الاستمرار في استقبال العملاء من منصة نظامي؟", en: "Can I continue receiving clients from the Nezamy platform?" }, a: { ar: "نعم، عند الاشتراك في Pro يمكنك الاستمرار في الظهور في قائمة المقدمين واستقبال طلبات العملاء.", en: "Yes, subscribing to Pro allows you to remain listed as a provider and receive client requests." } },
  { q: { ar: "هل يعمل نظامي Pro مع منظومة وزارة العدل؟", en: "Does Nezamy Pro integrate with the Ministry of Justice?" }, a: { ar: "ليس بعد. التكامل مع بوابة ناجز قيد التطوير، وتُدخل بيانات القضايا والجلسات في نظامي يدوياً حالياً.", en: "Not yet. A Najiz integration is in development; case and hearing data is entered into Nezamy by hand today." } },
  { q: { ar: "هل يوجد نسخة تجريبية؟", en: "Is there a free trial?" }, a: { ar: "التسجيل مجاني ولا يلزم بطاقة ائتمان، وتُفعَّل مزايا الباقة الاحترافية عند الاشتراك.", en: "Signing up is free with no credit card; the professional plan's features start when you subscribe." } },
];

// ─── Component ────────────────────────────────────────────────────────────────

export default function ProPage() {
  const { isRTL, isDark } = useTheme();
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const Arrow = isRTL ? ArrowLeft : ArrowRight;

  return (
    <div dir={isRTL ? "rtl" : "ltr"} className={`min-h-screen ${isDark ? "bg-dark-bg text-white" : "bg-white text-slate-900"}`}>
      <Navbar />

      {/* ── Hero ── */}
      <section className="relative overflow-hidden pt-32 pb-24">
        <div className="absolute inset-0 bg-gradient-to-br from-royal via-[#0d4a35] to-[#061f17]" />
        <div className="absolute inset-0 opacity-10" style={{ backgroundImage: "radial-gradient(circle at 50% 50%, #C8A762 0%, transparent 60%)" }} />
        <div className="relative mx-auto max-w-6xl px-4">
          <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} className="text-center">
            <span className="mb-4 inline-flex items-center gap-2 rounded-full border border-gold/30 bg-gold/10 px-4 py-1.5 text-sm font-medium text-gold">
              <Lightning size={14} weight="fill" />
              {isRTL ? "للمحامين ومزودي الخدمة" : "For Lawyers & Service Providers"}
            </span>
            <h1 className="mt-4 text-4xl font-bold text-white sm:text-5xl md:text-6xl">
              {isRTL ? "نظامي Pro" : "Nezamy Pro"}
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-lg text-white/70">
              {isRTL
                ? "منصة إدارة الأعمال القانونية المتكاملة — ذكاء اصطناعي متخصص، إدارة موكلين، تتبع قضايا، وفوترة ذكية في مكان واحد."
                : "The complete legal practice management platform — specialized AI, client management, case tracking, and smart billing in one place."}
            </p>
            <div className="mt-10 flex flex-wrap justify-center gap-4">
              <Link href="/register/provider" className="inline-flex items-center gap-2 rounded-xl bg-gold px-8 py-4 font-semibold text-royal transition hover:bg-gold/90">
                {isRTL ? "سجّل مجاناً" : "Sign up free"}
                <Arrow size={18} />
              </Link>
              <Link href="#features" className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-8 py-4 font-semibold text-white backdrop-blur transition hover:bg-white/20">
                {isRTL ? "استكشف الميزات" : "Explore Features"}
              </Link>
            </div>
          </motion.div>

          {/* Mock dashboard preview */}
          <motion.div
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3 }}
            className="mt-16 overflow-hidden rounded-2xl border border-white/10 bg-[#0d1a14] shadow-2xl"
          >
            <div className="flex items-center gap-2 border-b border-white/10 bg-[#0a1510] px-4 py-3">
              <div className="h-3 w-3 rounded-full bg-red-500/70" />
              <div className="h-3 w-3 rounded-full bg-yellow-500/70" />
              <div className="h-3 w-3 rounded-full bg-green-500/70" />
              <span className="mx-auto text-xs text-white/40">نظامي Pro — لوحة التحكم</span>
            </div>
            <div className="grid grid-cols-2 gap-4 p-6 sm:grid-cols-4">
              {[
                { label: isRTL ? "القضايا الفعالة" : "Active Cases", value: "٢٣", trend: "+٣" },
                { label: isRTL ? "موعد هذا الأسبوع" : "This Week's Hearings", value: "٥", trend: "غداً" },
                { label: isRTL ? "الأتعاب المعلقة" : "Pending Fees", value: "١٢,٥٠٠", trend: "ر.س" },
                // «رضا الموكلين ٩٨٪ ↑٢٪» removed. The other three tiles are a
                // labelled product mock-up of a lawyer's own dashboard and read
                // as sample figures; a satisfaction RATE does not — it is a
                // claim about the platform's customers, and there are no
                // reviews, no ratings table and zero consultations behind it.
                // It is the same «٩٨٪ رضا العملاء» already deleted from four
                // /services pages (matrix row 77); this tile and the two below
                // are where that fix did not reach.
                { label: isRTL ? "المستندات" : "Documents", value: "١٤", trend: isRTL ? "هذا الشهر" : "This month" },
              ].map((stat, i) => (
                <div key={i} className="rounded-xl border border-white/5 bg-white/5 p-4">
                  <p className="text-xs text-white/40">{stat.label}</p>
                  <p className="mt-1 text-2xl font-bold text-white">{stat.value}</p>
                  <p className="mt-0.5 text-xs text-green-400">{stat.trend}</p>
                </div>
              ))}
            </div>
          </motion.div>
        </div>
      </section>

      {/* ── Features ── */}
      <section id="features" className={`py-24 ${isDark ? "bg-dark-bg" : "bg-slate-50"}`}>
        <div className="mx-auto max-w-6xl px-4">
          <div className="text-center">
            <h2 className={`text-3xl font-bold ${isDark ? "text-white" : "text-slate-900"}`}>
              {isRTL ? "كل ما تحتاجه في مكان واحد" : "Everything You Need in One Place"}
            </h2>
            <p className={`mx-auto mt-4 max-w-xl text-lg ${isDark ? "text-gray-400" : "text-slate-500"}`}>
              {isRTL ? "أدوات مصممة خصيصاً للمحامي السعودي المحترف" : "Tools designed specifically for the Saudi legal professional"}
            </p>
          </div>
          <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {(isRTL ? features.ar : features.en).map((feat, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.08 }}
                className={`group rounded-2xl border p-6 transition hover:shadow-lg ${isDark ? "border-white/10 bg-dark-card hover:border-white/20" : "border-slate-200 bg-white hover:border-slate-300"}`}
              >
                <div className={`mb-4 inline-flex rounded-xl bg-gradient-to-br ${feat.color} p-3 text-white`}>
                  <feat.icon size={24} weight="bold" />
                </div>
                <h3 className={`text-lg font-semibold ${isDark ? "text-white" : "text-slate-900"}`}>{feat.title}</h3>
                <p className={`mt-2 text-sm leading-relaxed ${isDark ? "text-gray-400" : "text-slate-500"}`}>{feat.desc}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Pricing ── */}
      <section className={`py-24 ${isDark ? "bg-[#0e1218]" : "bg-white"}`}>
        <div className="mx-auto max-w-5xl px-4">
          <div className="text-center">
            <h2 className={`text-3xl font-bold ${isDark ? "text-white" : "text-slate-900"}`}>
              {isRTL ? "خطط مرنة تناسب كل مكتب" : "Flexible Plans for Every Firm"}
            </h2>
          </div>
          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {plans.map((plan, i) => (
              <motion.div
                key={i}
                whileHover={{ y: -6 }}
                className={`relative rounded-2xl border p-8 ${plan.highlight
                  ? "border-gold bg-gradient-to-br from-royal to-[#0d4a35] text-white shadow-xl"
                  : isDark ? "border-white/10 bg-dark-card" : "border-slate-200 bg-white"
                }`}
              >
                {/* No «الأكثر شعبية» badge (owner, Q164, 2026-10-03): no
                    subscription data supports a popularity claim. The card
                    keeps its emphasis styling, which claims nothing. */}
                <h3 className={`text-xl font-bold ${plan.highlight ? "text-white" : isDark ? "text-white" : "text-slate-900"}`}>
                  {isRTL ? plan.name.ar : plan.name.en}
                </h3>
                <p className={`mt-1 text-sm ${plan.highlight ? "text-white/70" : isDark ? "text-gray-400" : "text-slate-500"}`}>
                  {isRTL ? plan.desc.ar : plan.desc.en}
                </p>
                <div className="mt-6 flex items-baseline gap-1">
                  <span className={`text-4xl font-black ${plan.highlight ? "text-gold" : isDark ? "text-white" : "text-slate-900"}`}>
                    {isRTL ? plan.price.ar : plan.price.en}
                  </span>
                  <span className={`text-sm ${plan.highlight ? "text-white/60" : isDark ? "text-gray-400" : "text-slate-500"}`}>
                    {isRTL ? plan.unit.ar : plan.unit.en}
                  </span>
                </div>
                <ul className="mt-6 space-y-3">
                  {(isRTL ? plan.features.ar : plan.features.en).map((f, j) => (
                    <li key={j} className="flex items-center gap-2 text-sm">
                      <Check size={16} weight="bold" className={plan.highlight ? "text-gold" : "text-royal"} />
                      <span className={plan.highlight ? "text-white/90" : isDark ? "text-gray-300" : "text-slate-700"}>{f}</span>
                    </li>
                  ))}
                </ul>
                {plan.salesLine && (
                  <Link
                    href={plan.salesLine.href}
                    className={`mt-4 inline-flex text-sm font-semibold underline-offset-4 hover:underline ${plan.highlight || isDark ? "text-gold" : "text-royal"}`}
                  >
                    {isRTL ? plan.salesLine.ar : plan.salesLine.en}
                  </Link>
                )}
                <Link href="/register/provider" className={`mt-8 flex w-full items-center justify-center rounded-xl py-3 text-sm font-semibold transition ${plan.highlight
                  ? "bg-gold text-royal hover:bg-gold/90"
                  : isDark ? "border border-white/20 text-white hover:bg-white/10" : "border border-slate-300 text-slate-700 hover:bg-slate-50"
                }`}>
                  {isRTL ? "ابدأ الآن" : "Get Started"}
                </Link>
              </motion.div>
            ))}
          </div>
          {/* Lawyer and firm plans are sold VAT-exclusive (owner ٢٤٨). */}
          <p className={`mt-6 text-center text-xs font-medium ${isDark ? "text-gray-400" : "text-slate-500"}`}>
            {isRTL ? VAT_NOTICE.exclusive.ar : VAT_NOTICE.exclusive.en}
          </p>
        </div>
      </section>

      {/* ── Testimonials — removed (T28-18) ──
          Three named lawyers («أحمد الغامدي», «ليلى الزهراني», «خالد المطيري»),
          five stars each and «أكثر إنتاجية بنسبة ٤٠٪» — none of them real: no
          reviews exist behind them. Removed rather than replaced; the page reads
          features → pricing → FAQ. */}

      {/* ── FAQ ── */}
      <section className={`py-20 ${isDark ? "bg-dark-bg" : "bg-slate-50"}`}>
        <div className="mx-auto max-w-3xl px-4">
          <h2 className={`mb-8 text-center text-2xl font-bold ${isDark ? "text-white" : "text-slate-900"}`}>
            {isRTL ? "أسئلة شائعة" : "FAQ"}
          </h2>
          <div className="space-y-3">
            {faqs.map((faq, i) => (
              <div key={i} className={`overflow-hidden rounded-xl border ${isDark ? "border-white/10 bg-dark-card" : "border-slate-200 bg-slate-50"}`}>
                <button onClick={() => setOpenFaq(openFaq === i ? null : i)} className="flex w-full items-center justify-between px-6 py-4 text-start">
                  <span className={`font-medium ${isDark ? "text-white" : "text-slate-900"}`}>{isRTL ? faq.q.ar : faq.q.en}</span>
                  <CaretDown size={16} className={`shrink-0 transition-transform ${openFaq === i ? "rotate-180" : ""} ${isDark ? "text-gray-400" : "text-slate-400"}`} />
                </button>
                {openFaq === i && (
                  <div className={`border-t px-6 pb-4 pt-3 text-sm leading-relaxed ${isDark ? "border-white/10 text-gray-400" : "border-slate-200 text-slate-600"}`}>
                    {isRTL ? faq.a.ar : faq.a.en}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── CTA ── */}
      <section className="bg-gradient-to-br from-royal to-[#0d4a35] py-20">
        <div className="mx-auto max-w-3xl px-4 text-center">
          <h2 className="text-3xl font-bold text-white">
            {isRTL ? "جاهز لتطوير مكتبك القانوني؟" : "Ready to Elevate Your Legal Practice?"}
          </h2>
          <p className="mx-auto mt-4 max-w-lg text-white/70">
            {isRTL ? "التسجيل مجاني ولا يلزم بطاقة ائتمان." : "Signing up is free. No credit card required."}
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-4">
            <Link href="/register/provider" className="inline-flex items-center gap-2 rounded-xl bg-gold px-8 py-4 font-semibold text-royal transition hover:bg-gold/90">
              {isRTL ? "ابدأ مجاناً" : "Start Free"}
              <Arrow size={18} />
            </Link>
            <Link href="/contact" className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-8 py-4 font-semibold text-white backdrop-blur transition hover:bg-white/20">
              {isRTL ? "تواصل مع فريق المبيعات" : "Talk to Sales"}
            </Link>
          </div>
        </div>
      </section>

      <Footer />
          </div>
  );
}
