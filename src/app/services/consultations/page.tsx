"use client";

import { motion, AnimatePresence } from "framer-motion";
import { useState } from "react";
import Link from "next/link";
import {
  ChatCircleDots,
  CalendarCheck,
  Brain,
  ArrowLeft,
  ArrowRight,
  CaretDown,
  Check,
  Clock,
  CurrencyCircleDollar,
  Video,
  Microphone,
  User,
  Lightning,
  Sparkle,
} from "@phosphor-icons/react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import SmartSchedulingPicker, { type SchedulingChoice } from "@/components/SmartSchedulingPicker";
import { useTheme } from "@/components/ThemeProvider";
import { consultationTypePrice } from "@/components/consultation/consultationPrices";
import { useClientPricingCatalog } from "@/hooks/useClientPricingCatalog";

// ─── Types ────────────────────────────────────────────────────────────────────

type Lang = "ar" | "en";

// Wave 1 task 6, fix round 1 (I2): no typed prices. The cards used to say
// «٩٩ ر.س» for the AI tier (q327 withdrew it; /ai/consult is beta-gated) and
// «٢٩٩ ر.س» for a call, against the catalogue's 500. A call and an in-person
// visit now read the same client catalogue as /book/consultation
// (consultationTypePrice, live via useClientPricingCatalog); the AI tier is
// «قريباً». Owner ٤٣٣ (3 Nov 2026): the call card shows both of its prices —
// voice 20 min (voice-call) and video 30 min (video-short) — and the copy
// names the catalogue's durations (20 / 30 / 45); no session is an hour long.
type Kind = "ai" | "video" | "in-person";
const COMING_SOON: Record<Lang, string> = { ar: "قريباً", en: "Coming soon" };

// ─── Data ─────────────────────────────────────────────────────────────────────

const consultationTypes = {
  ar: [
    {
      icon: Brain,
      kind: "ai" as Kind,
      title: "ذكاء نظامي",
      subtitle: "قيد الإعداد",
      desc: "إجابات قانونية من نموذج متخصص في الأنظمة واللوائح السعودية — غير متاحة حالياً.",
      // Dropped «لحظي ٢٤/٧»: no model is wired to the AI tools, so nothing can
      // be instantly available round the clock — and the FAQ on this same page
      // now says the roster is still being onboarded and no wait time can be
      // quoted. The remaining bullets describe the tier, not its uptime.
      features: [] as string[],
      // No «الأوفر» badge (owner, Q164, 2026-10-03: no superlative badges);
      // the three prices sit side by side on the cards.
      badge: null,
      color: "from-emerald-500/10 to-emerald-500/5",
      border: "border-emerald-500/20",
      accent: "text-emerald-600 dark:text-emerald-400",
    },
    {
      icon: Video,
      title: "استشارة صوتية / مرئية",
      kind: "video" as Kind,
      subtitle: "جلسة مباشرة مع محامٍ",
      desc: "جلسة استشارية مباشرة مع محامٍ معتمد — صوتية ٢٠ دقيقة أو مرئية ٣٠ دقيقة، وتقرير مكتوب بعد الجلسة",
      features: ["صوتية ٢٠ دقيقة أو مرئية ٣٠ دقيقة", "مع محامٍ معتمد", "تقرير مكتوب بعد الجلسة", "متابعة مجانية ٢٤ ساعة"],
      // No «الأكثر طلبًا» badge (owner, Q164): no booking data supports it.
      badge: null,
      color: "from-royal/10 to-royal/5",
      border: "border-royal/20",
      accent: "text-royal",
    },
    {
      icon: User,
      title: "استشارة حضورية",
      kind: "in-person" as Kind,
      subtitle: "لقاء شخصي في المكتب",
      desc: "استشارة حضورية في مكتب المحامي لمن يفضل التواصل المباشر — ٤٥ دقيقة مع محامٍ متخصص وملف قضية كامل",
      features: ["٤٥ دقيقة في مكتب المحامي", "توقيع وثائق رسمية", "ملف قضية مكتوب كامل", "متابعة مجانية أسبوع"],
      badge: null,
      color: "from-gold/10 to-gold/5",
      border: "border-gold/20",
      accent: "text-gold",
    },
  ],
  en: [
    {
      icon: Brain,
      kind: "ai" as Kind,
      title: "Nezamy AI",
      subtitle: "In preparation",
      desc: "Legal answers from a model specialized in Saudi regulations — not available yet.",
      features: [] as string[],
      badge: null,
      color: "from-emerald-500/10 to-emerald-500/5",
      border: "border-emerald-500/20",
      accent: "text-emerald-600 dark:text-emerald-400",
    },
    {
      icon: Video,
      title: "Voice / Video Consultation",
      kind: "video" as Kind,
      subtitle: "Live session with a lawyer",
      desc: "Live consultation session with a certified lawyer — 20 minutes by voice or 30 minutes by video, with a written report after the session",
      features: ["Voice 20 min or video 30 min", "With a certified lawyer", "Written report after session", "Free 24-hour follow-up"],
      badge: null,
      color: "from-royal/10 to-royal/5",
      border: "border-royal/20",
      accent: "text-royal",
    },
    {
      icon: User,
      title: "In-Person Consultation",
      kind: "in-person" as Kind,
      subtitle: "Face-to-face at the office",
      desc: "In-person consultation at the lawyer's office for those who prefer direct contact — 45 minutes with a specialist lawyer and a full case file",
      features: ["45 min at lawyer's office", "Sign official documents", "Full written case file", "Free one-week follow-up"],
      badge: null,
      color: "from-gold/10 to-gold/5",
      border: "border-gold/20",
      accent: "text-gold",
    },
  ],
};

const steps = {
  ar: [
    // Was «اختر المحامي — تصفّح ملفات المحامين وفلتر حسب التخصص والتقييم»: the
    // directory is closed during the beta (BETA_MONOPOLY_MODE), there is no
    // ratings table, and the office assigns the lawyer (N16).
    { num: "١", title: "إسناد المحامي", desc: "يُراجع فريق نظامي طلبك ويُسنده إلى محامٍ مختص" },
    { num: "٢", title: "احجز الموعد", desc: "اختر نوع الاستشارة والوقت المناسب وادفع بأمان" },
    { num: "٣", title: "الجلسة", desc: "التواصل عبر المنصة بالصوت أو الفيديو أو الدردشة" },
    { num: "٤", title: "التقرير", desc: "احصل على ملخص مكتوب وتوصيات المحامي بعد الجلسة" },
  ],
  en: [
    { num: "1", title: "Lawyer Assignment", desc: "Nezamy's team reviews your request and assigns a specialist lawyer" },
    { num: "2", title: "Book a Slot", desc: "Select consultation type, preferred time and pay securely" },
    { num: "3", title: "The Session", desc: "Connect via the platform by voice, video or chat" },
    { num: "4", title: "The Report", desc: "Receive a written summary and lawyer recommendations after the session" },
  ],
};

// The «محامون معتمدون» showcase that used to live here listed four named
// lawyers with star ratings (4.7–4.9) and session counts (156–312). None of it
// existed: the directory has no published lawyers, and there is no ratings or
// sessions table anywhere to derive those numbers from. Publishing invented
// performance figures for named advocates also runs against القاعدة ٣٨ of the
// professional conduct rules (قرار وزير العدل ٦٧٦، ١٩/٤/١٤٤٦هـ). The array and
// the section that rendered it are gone; when real lawyers are onboarded this
// should read from the directory rather than from a literal.

const faqs = {
  ar: [
    { q: "كيف تتم الاستشارة الفورية؟", a: "بعد إرسال طلبك يتواصل معك فريق نظامي لتأكيد الموعد وترتيب الأتعاب عبر المنصة، ثم تُحوَّل إلى غرفة دردشة/صوت/فيديو مع أول محامٍ متاح من التخصص المطلوب. ولأن قائمة المحامين لا تزال قيد التجهيز، لا يمكننا حالياً تحديد وقت انتظار متوقع." },
    { q: "هل الاستشارة سرية؟", a: "نعم، تلتزم المنصة بسرية المعلومات القانونية بموجب النظام السعودي. وتقنياً: الاتصال مؤمَّن عبر TLS، وعزل صفوف (RLS) يمنع حساباً آخر من قراءة محادثاتك. ولا توجد طبقة تشفير طرف-لطرف (E2E)." },
    // The scheduled half said «تتيح لك اختيار محامٍ بعينه»: the office assigns
    // the lawyer (N16), the same as step ١ above.
    { q: "ما الفرق بين الاستشارة الفورية والمجدولة؟", a: "الفورية تربطك بأول محامٍ متاح، ولا يمكننا حالياً تحديد وقت انتظار متوقع. المجدولة تحدّد فيها وقتاً يناسبك، ويُراجع فريق نظامي طلبك ويُسنده إلى محامٍ مختص. ومدة الجلسة في الحالتين حسب نوعها: صوتية ٢٠ دقيقة، مرئية ٣٠ دقيقة، حضورية ٤٥ دقيقة." },
    // Was «نعم، نضمن الرضا الكامل … استرداد كامل خلال ٢٤ ساعة من انتهاء الجلسة»,
    // which /refund-policy (owner answer ١٨٠, sections ٢ and ٤) does not offer.
    // This answer restates that policy and links to it; it adds no term.
    { q: "هل يمكن استرداد المبلغ إذا لم أكن راضيًا؟", a: "تُحصَّل أتعاب الاستشارة عبر منصة نظامي (للمنصة أولاً ثم تُحوَّل للمحامي). الإلغاء قبل ٢٤ ساعة من موعد الجلسة إلغاءٌ كامل، وما عدا ذلك يخضع لاتفاقك مع الجهة التي تعاقدت معها (المنصة أو مكتب المحاماة)، ويحق لك تقديم شكوى جودة تُحال إلى فريق نظامي للمراجعة.", link: { href: "/refund-policy", label: "سياسة الاسترداد" } },
    // Was «ذكاء نظامي أداة مساعدة ممتازة …»: /ai/consult is beta-gated and the
    // AI card above says «غير متاحة حالياً» (Wave 1 task 6, fix round 2).
    { q: "هل ذكاء نظامي متاح الآن؟", a: "ليس بعد؛ ذكاء نظامي غير متاح حالياً. وحين يُتاح يبقى أداة مساعدة للاستفسارات العامة، ولا يغني عن محامٍ مرخّص في القضايا المعقدة والتمثيل القضائي." },
  ],
  en: [
    { q: "How does an instant consultation work?", a: "After payment you are immediately connected to a voice/video/chat room with the first available lawyer in the requested specialty. Because the lawyer roster is still being onboarded, we cannot quote an expected wait time yet." },
    { q: "Is the consultation confidential?", a: "Yes — the platform complies with Saudi legal confidentiality requirements. Technically: traffic is secured with TLS, and row-level security (RLS) prevents another account from reading your conversations. There is no end-to-end (E2E) encryption." },
    { q: "What is the difference between instant and scheduled?", a: "Instant connects you with the first available lawyer; we cannot quote a wait time yet. Scheduled lets you pick a time that suits you; Nezamy's team reviews your request and assigns a specialist lawyer. Either way the session length follows its type: voice 20 minutes, video 30 minutes, in person 45 minutes." },
    { q: "Can I get a refund if I am not satisfied?", a: "Consultation fees are collected through the Nezamy platform (by the platform first, then paid to the lawyer). Cancelling up to 24 hours before the session is a full cancellation. Anything else follows your agreement with the party you contracted with (the platform or the law office), and you may file a quality complaint for the Nezamy team to review.", link: { href: "/refund-policy", label: "Refund Policy" } },
    { q: "Is Nezamy AI available now?", a: "Not yet; Nezamy AI is not available at the moment. Once it is, it will be an aid for general queries and no substitute for a licensed lawyer in complex cases or court representation." },
  ],
};

// ─── Component ────────────────────────────────────────────────────────────────

export default function ConsultationsPage() {
  const { theme, lang } = useTheme();
  const isRTL = lang === "ar";
  const isDark = theme === "dark";
  const L = lang as Lang;
  const { catalog } = useClientPricingCatalog();
  const priceOf = (kind: Kind): string => {
    if (kind === "ai") return COMING_SOON[L];
    if (kind === "video") {
      // One card, two catalogue entries (owner ٤٣٣): voice-call and video-short.
      const voice = consultationTypePrice("voice", catalog, L);
      const video = consultationTypePrice("video", catalog, L);
      return L === "ar" ? `صوتية ${voice} · مرئية ${video}` : `Voice ${voice} · Video ${video}`;
    }
    return consultationTypePrice(kind, catalog, L);
  };
  const priceSize = (kind: Kind) => (kind === "video" ? "text-lg" : "text-2xl");
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [scheduling, setScheduling] = useState<SchedulingChoice>(null);

  const Arrow = isRTL ? ArrowLeft : ArrowRight;

  return (
    <div className={`min-h-screen ${isDark ? "bg-[#0c0f12]" : "bg-gray-50"}`} dir={isRTL ? "rtl" : "ltr"}>
      <Navbar />

      {/* ── Hero ─────────────────────────────────────────────────────────── */}
      <section className="relative overflow-hidden pt-28 pb-20">
        <div className="absolute inset-0 bg-gradient-to-br from-royal/8 via-transparent to-gold/5 pointer-events-none" />
        <div className="absolute top-0 inset-x-0 h-px bg-gradient-to-r from-transparent via-royal/30 to-transparent" />

        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6 }}
            className="text-center mb-14"
          >
            <div className="inline-flex items-center gap-2 bg-royal/10 text-royal text-sm font-medium px-4 py-1.5 rounded-full mb-5 border border-royal/20">
              <ChatCircleDots weight="fill" size={16} />
              <span>{isRTL ? "خدمة الاستشارات" : "Consultation Service"}</span>
            </div>
            <h1 className={`text-4xl sm:text-5xl font-bold mb-4 ${isDark ? "text-white" : "text-gray-900"}`}>
              {isRTL ? "الاستشارات القانونية" : "Legal Consultations"}
            </h1>
            <p className={`text-lg max-w-2xl mx-auto ${isDark ? "text-gray-400" : "text-gray-600"}`}>
              {isRTL
                ? "تواصل مع محامٍ معتمد — صوتاً أو مرئياً أو نصاً"
                : "Connect with a certified lawyer — by voice, video or text"}
            </p>
          </motion.div>

          {/* Consultation type cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {consultationTypes[L].map((item, i) => (
              <motion.div
                key={item.title}
                initial={{ opacity: 0, y: 30 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: i * 0.1 }}
                className={`relative rounded-2xl border p-6 bg-gradient-to-br ${item.color} ${item.border} ${isDark ? "dark:bg-dark-card dark:border-white/10" : "bg-white"} overflow-hidden group hover:shadow-lg transition-all duration-300`}
              >
                {item.badge && (
                  <div className="absolute top-4 end-4 bg-royal text-white text-xs font-bold px-2.5 py-1 rounded-full">
                    {item.badge}
                  </div>
                )}
                <div className={`w-12 h-12 rounded-xl flex items-center justify-center mb-4 ${isDark ? "bg-white/10" : "bg-white"} shadow-sm`}>
                  <item.icon size={24} className={item.accent} weight="duotone" />
                </div>
                <h3 className={`text-xl font-bold mb-1 ${isDark ? "text-white" : "text-gray-900"}`}>{item.title}</h3>
                <p className={`text-sm mb-3 ${isDark ? "text-gray-400" : "text-gray-500"}`}>{item.subtitle}</p>
                <p className={`text-sm mb-5 leading-relaxed ${isDark ? "text-gray-300" : "text-gray-600"}`}>{item.desc}</p>
                <ul className="space-y-2 mb-6">
                  {item.features.map((f) => (
                    <li key={f} className="flex items-center gap-2 text-sm">
                      <Check size={14} className="text-royal flex-shrink-0" weight="bold" />
                      <span className={isDark ? "text-gray-300" : "text-gray-700"}>{f}</span>
                    </li>
                  ))}
                </ul>
                <div className="flex items-end justify-between">
                  <div>
                    <span className={`${priceSize(item.kind)} font-black ${item.accent}`}>{priceOf(item.kind)}</span>
                  </div>
                  <motion.a
                    href="/register/client"
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.97 }}
                    className="flex items-center gap-1.5 bg-royal text-white text-sm font-semibold px-4 py-2 rounded-xl hover:bg-royal/90 transition-colors"
                  >
                    {isRTL ? "ابدأ" : "Start"}
                    <Arrow size={14} weight="bold" />
                  </motion.a>
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ── How It Works ─────────────────────────────────────────────────── */}
      <section className={`py-20 ${isDark ? "bg-[#0e1217]" : "bg-white"}`}>
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="text-center mb-14"
          >
            <h2 className={`text-3xl font-bold mb-3 ${isDark ? "text-white" : "text-gray-900"}`}>
              {isRTL ? "كيف تعمل المنصة؟" : "How It Works"}
            </h2>
            <p className={`text-base ${isDark ? "text-gray-400" : "text-gray-500"}`}>
              {isRTL ? "٤ خطوات بسيطة للحصول على استشارتك القانونية" : "4 simple steps to get your legal consultation"}
            </p>
          </motion.div>

          <div className="relative">
            {/* Connector line */}
            <div className={`hidden md:block absolute top-10 ${isRTL ? "right-[12.5%]" : "left-[12.5%]"} w-3/4 h-0.5 bg-gradient-to-r from-royal/20 via-gold/30 to-royal/20`} />

            <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
              {steps[L].map((step, i) => (
                <motion.div
                  key={step.num}
                  initial={{ opacity: 0, y: 24 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: i * 0.12 }}
                  className="flex flex-col items-center text-center"
                >
                  <div className="relative w-20 h-20 rounded-2xl bg-gradient-to-br from-royal to-royal/70 flex items-center justify-center shadow-lg mb-5 z-10">
                    <span className="text-2xl font-black text-white">{step.num}</span>
                    <div className="absolute inset-0 rounded-2xl bg-white/10" />
                  </div>
                  <h3 className={`text-lg font-bold mb-2 ${isDark ? "text-white" : "text-gray-900"}`}>{step.title}</h3>
                  <p className={`text-sm leading-relaxed ${isDark ? "text-gray-400" : "text-gray-500"}`}>{step.desc}</p>
                </motion.div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ── Smart Scheduling ─────────────────────────────────────────────── */}
      <section className={`py-20 ${isDark ? "bg-[#0c0f12]" : "bg-gray-50"}`}>
        <div className="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="text-center mb-10"
          >
            <div className={`inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-medium mb-4 ${
              isDark ? "bg-[#C8A762]/10 border-[#C8A762]/20 text-[#C8A762]" : "bg-royal/10 border-royal/20 text-royal"
            }`}>
              <Lightning size={15} weight="fill" />
              {isRTL ? "احجز استشارتك الآن" : "Book Your Consultation Now"}
            </div>
            <h2 className={`text-3xl font-bold mb-3 ${isDark ? "text-white" : "text-gray-900"}`}>
              {isRTL ? "كيف تفضل الحجز؟" : "How would you like to book?"}
            </h2>
            <p className={`text-base ${isDark ? "text-gray-400" : "text-gray-500"}`}>
              {isRTL
                ? "اختر الطريقة الأنسب لك — فورياً أو بموعد مجدول أو بأقرب وقت"
                : "Choose the best option for you — instant, scheduled, or next available"}
            </p>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.1 }}
            className={`rounded-3xl border p-6 ${isDark ? "border-white/10 bg-[#161b22]" : "border-slate-200 bg-white shadow-sm"}`}
          >
            <SmartSchedulingPicker
              mode="consultation"
              selected={scheduling}
              onSelect={(c) => {
                setScheduling(c);
                if (c === "calendar") {/* calendar opens inline inside picker */}
                else if (c === "instant") window.location.href = "/register/client";
              }}
              isRTL={isRTL}
              isDark={isDark}
            />
            {scheduling && scheduling !== "earliest" && scheduling !== "calendar" && (
              <motion.a
                href="/register/client"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#0B3D2E] py-3.5 text-sm font-semibold text-white hover:bg-[#0a3328] transition-colors"
              >
                {isRTL ? "التالي — التسجيل والدفع" : "Next — Register & Pay"}
                {isRTL ? <ArrowLeft size={16} weight="bold" /> : <ArrowRight size={16} weight="bold" />}
              </motion.a>
            )}
          </motion.div>
        </div>
      </section>

      {/* The «محامون معتمدون» grid stood here — see the note beside the deleted
          `lawyers` array above. Nothing replaces it: rendering an empty grid or
          a zero count would be its own claim. The section returns when the
          lawyer directory has published profiles to read from. */}

      {/* ── Pricing ───────────────────────────────────────────────────────── */}
      <section className={`py-20 ${isDark ? "bg-[#0e1217]" : "bg-white"}`}>
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="text-center mb-12"
          >
            <h2 className={`text-3xl font-bold mb-3 ${isDark ? "text-white" : "text-gray-900"}`}>
              {isRTL ? "الأسعار" : "Pricing"}
            </h2>
            <p className={`text-base ${isDark ? "text-gray-400" : "text-gray-500"}`}>
              {isRTL ? "أسعار شفافة بدون رسوم مخفية" : "Transparent pricing with no hidden fees"}
            </p>
          </motion.div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {consultationTypes[L].map((item, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.1 }}
                className={`rounded-2xl border p-7 relative ${
                  i === 0
                    ? "border-royal bg-gradient-to-br from-royal/8 to-royal/3 ring-2 ring-royal/20"
                    : isDark
                    ? "border-white/10 bg-[#161b22]"
                    : "border-gray-100 bg-white"
                }`}
              >
                {/* No «الأكثر طلبًا» pill (owner, Q164, 2026-10-03): no
                    booking data supports a popularity claim. The first card
                    keeps its ring emphasis, which claims nothing. */}
                <item.icon size={28} className={`${item.accent} mb-4`} weight="duotone" />
                <h3 className={`text-lg font-bold mb-1 ${isDark ? "text-white" : "text-gray-900"}`}>{item.title}</h3>
                <div className="flex items-end gap-1 my-4">
                  <span className={`${priceSize(item.kind)} font-black ${item.accent}`}>{priceOf(item.kind)}</span>
                </div>
                <ul className="space-y-2.5 mb-7">
                  {item.features.map((f) => (
                    <li key={f} className="flex items-center gap-2 text-sm">
                      <div className="w-4 h-4 rounded-full bg-royal/10 flex items-center justify-center flex-shrink-0">
                        <Check size={10} className="text-royal" weight="bold" />
                      </div>
                      <span className={isDark ? "text-gray-300" : "text-gray-600"}>{f}</span>
                    </li>
                  ))}
                </ul>
                <a
                  href="/register/client"
                  className={`block text-center py-2.5 rounded-xl text-sm font-semibold transition-all ${
                    i === 0
                      ? "bg-royal text-white hover:bg-royal/90"
                      : isDark
                      ? "bg-white/10 text-white hover:bg-white/15"
                      : "bg-gray-100 text-gray-800 hover:bg-gray-200"
                  }`}
                >
                  {isRTL ? "ابدأ الآن" : "Get Started"}
                </a>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ── FAQ ───────────────────────────────────────────────────────────── */}
      <section className={`py-20 ${isDark ? "bg-[#0c0f12]" : "bg-gray-50"}`}>
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="text-center mb-12"
          >
            <h2 className={`text-3xl font-bold mb-3 ${isDark ? "text-white" : "text-gray-900"}`}>
              {isRTL ? "الأسئلة الشائعة" : "Frequently Asked Questions"}
            </h2>
          </motion.div>

          <div className="space-y-3">
            {faqs[L].map((faq, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 12 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.08 }}
                className={`rounded-xl border overflow-hidden ${
                  isDark ? "bg-[#161b22] border-white/10" : "bg-white border-gray-100"
                }`}
              >
                <button
                  onClick={() => setOpenFaq(openFaq === i ? null : i)} aria-expanded={openFaq === i}
                  className="w-full flex items-center justify-between p-5 text-start"
                >
                  <span className={`font-semibold text-sm ${isDark ? "text-white" : "text-gray-900"}`}>{faq.q}</span>
                  <motion.div animate={{ rotate: openFaq === i ? 180 : 0 }} transition={{ duration: 0.2 }}>
                    <CaretDown size={16} className={isDark ? "text-gray-400" : "text-gray-500"} />
                  </motion.div>
                </button>
                <AnimatePresence initial={false}>
                  {/* seo1: the answer is always in the HTML (hidden while closed), not added on click. */}
                  <div hidden={openFaq !== i}>
                    <motion.div
                      initial={false}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.25, ease: "easeInOut" }}
                      className="overflow-hidden"
                    >
                      <p className={`px-5 pb-5 text-sm leading-relaxed ${isDark ? "text-gray-400" : "text-gray-600"}`}>
                        {faq.a}
                        {faq.link && (
                          <>
                            {" "}
                            <Link href={faq.link.href} className="font-semibold text-royal underline underline-offset-2 dark:text-gold">
                              {faq.link.label}
                            </Link>
                          </>
                        )}
                      </p>
                    </motion.div>
                  </div>
                </AnimatePresence>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ── CTA ───────────────────────────────────────────────────────────── */}
      <section className="py-20">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            whileInView={{ opacity: 1, scale: 1 }}
            viewport={{ once: true }}
            className="relative rounded-3xl bg-gradient-to-br from-royal via-royal/90 to-[#0a3025] p-12 text-center overflow-hidden"
          >
            <div className="absolute inset-0 bg-[url('/grid.svg')] opacity-5" />
            <div className="absolute top-0 inset-x-0 h-px bg-gradient-to-r from-transparent via-gold/40 to-transparent" />
            <Lightning size={40} className="text-gold mx-auto mb-4" weight="duotone" />
            <h2 className="text-3xl font-bold text-white mb-3">
              {isRTL ? "ابدأ استشارتك الآن" : "Start Your Consultation Now"}
            </h2>
            <p className="text-white/70 mb-8 text-base max-w-xl mx-auto">
              {isRTL
                ? "اعرض مسألتك القانونية على محامٍ مرخّص عبر نظامي"
                : "Put your legal question to a licensed lawyer through Nezamy"}
            </p>
            <motion.a
              href="/register/client"
              whileHover={{ scale: 1.04 }}
              whileTap={{ scale: 0.97 }}
              className="inline-flex items-center gap-2.5 bg-gold text-[#0B3D2E] font-bold px-8 py-3.5 rounded-xl text-base hover:bg-gold/90 transition-colors shadow-lg"
            >
              {isRTL ? "ابدأ استشارتك الآن" : "Start Your Consultation"}
              <Arrow size={18} weight="bold" />
            </motion.a>
          </motion.div>
        </div>
      </section>

      <Footer />
          </div>
  );
}
