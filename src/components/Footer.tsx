"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Scales, ArrowLeft, ArrowRight } from "@phosphor-icons/react";
import { useTheme } from "./ThemeProvider";
import { useUser } from "@/hooks/useUser";
import { BETA_MONOPOLY_MODE } from "@/lib/betaConfig";
import {
  LEGAL_IDENTITY_AR,
  LEGAL_IDENTITY_EN,
  CONSULTATION_PROVISION_AR,
  CONSULTATION_PROVISION_EN,
} from "@/constants/legalIdentity";

const footerLinksAr = {
  "عن المنصة": [
    { label: "من نحن", href: "/about" },
    { label: "انضم كمحامي", href: "/join" },
    { label: "كن شريكاً", href: "/partners" },
  ],
  "روابط هامة": [
    { label: "تواصل معنا", href: "/contact" },
    { label: "الأسئلة الشائعة", href: "/faq" },
    { label: "الشروط والأحكام", href: "/terms" },
    { label: "سياسة الخصوصية", href: "/privacy" },
    { label: "سياسة الاسترجاع والاستبدال", href: "/refund-policy" },
    { label: "إخلاء مسؤولية AI", href: "/ai-disclaimer" },
  ],
  "خدمات المنصة": [
    { label: "الاستشارات", href: "/services/consultations" },
    { label: "العقود", href: "/services/contracts" },
    // «التمثيل القضائي» و«التوثيق»: تدقيق صريح — رُوجعت صفحتا الهبوط
    // (services/legal-representation، services/notary) بتاريخ ٢٠٢٦-٠٩-٠٤ ولا
    // تحملان أرقاماً أو تقييمات مختلَقة اليوم؛ الأولى تحمل تعليقاً صريحاً
    // يوثّق إزالة أربع إحصاءات مختلَقة استناداً لقاعدة ٣٨ من قواعد السلوك
    // المهني (قرار وزير العدل ٦٧٦). بوابة BETA_MONOPOLY_MODE أدناه تغطي
    // /pro/marketplace فقط؛ هذان الرابطان ليسا سوق مهنيين خارجيين فلا علاقة
    // لهما بتلك البوابة. ملاحظة: صفحة legal-representation ما زالت تعد
    // بـ«محامين متخصصين مع تقييماتهم وسجل قضاياهم» (page.tsx:55) رغم عدم
    // وجود جدول تقييمات ودليل محامين منشور صفر — راجع سجل الإغلاق.
    { label: "التمثيل القضائي", href: "/services/legal-representation" },
    { label: "التوثيق", href: "/services/notary" },
    { label: "التعقيب", href: "/services/tracking" },
    { label: "التحكيم", href: "/services/arbitration" },
    { label: "صنّاع المحتوى", href: "/services/creators" },
  ],
  "للمحامين": [
    { label: "نظامي ERP", href: "/erp" },
    { label: "المكتبة القانونية", href: "/laws" },
    { label: "ذكاء نظامي", href: "/ai#max" },
    // «سوق المهنيين» is appended below, and only when the marketplace is
    // actually offered. Advertising it from every page while the route
    // redirects away is a link the footer cannot honour.
  ],
};

const footerLinksEn = {
  "About the Platform": [
    { label: "About Us", href: "/about" },
    { label: "Join as a Lawyer", href: "/join" },
    { label: "Become a Partner", href: "/partners" },
  ],
  "Important Links": [
    { label: "Contact Us", href: "/contact" },
    { label: "FAQ", href: "/faq" },
    { label: "Terms & Conditions", href: "/terms" },
    { label: "Privacy Policy", href: "/privacy" },
    { label: "Refund & Exchange Policy", href: "/refund-policy" },
    { label: "AI Disclaimer", href: "/ai-disclaimer" },
  ],
  "Platform Services": [
    { label: "Consultations", href: "/services/consultations" },
    { label: "Contracts", href: "/services/contracts" },
    { label: "Legal Representation", href: "/services/legal-representation" },
    { label: "Notarization", href: "/services/notary" },
    { label: "Follow-up Services", href: "/services/tracking" },
    { label: "Arbitration", href: "/services/arbitration" },
    { label: "Content Creators", href: "/services/creators" },
  ],
  "For Lawyers": [
    { label: "Nezamy ERP", href: "/erp" },
    { label: "Legal Library", href: "/laws" },
    { label: "Nezamy AI", href: "/ai#max" },
  ],
};

// The marketplace is one product behind one flag. When BETA_MONOPOLY_MODE is
// switched off, `/marketplace` and `/pro/marketplace` both open and the footer
// link comes back with them — from this one place, so the two can no longer
// drift apart the way they just did.
if (!BETA_MONOPOLY_MODE) {
  footerLinksAr["للمحامين"].push({ label: "سوق المهنيين", href: "/pro/marketplace" });
  footerLinksEn["For Lawyers"].push({ label: "Professional Marketplace", href: "/pro/marketplace" });
}

/**
 * Owner file 20 row 4 (batch l9): the licence line from the admin settings
 * (GET /api/v1/public/platform-licence). Nothing until it answers, and
 * nothing while license_number is empty — the line is hidden whole.
 */
function usePlatformLicenceLine(): { lineAr: string | null; lineEn: string | null } {
  const [line, setLine] = useState<{ lineAr: string | null; lineEn: string | null }>({ lineAr: null, lineEn: null });
  useEffect(() => {
    let alive = true;
    fetch("/api/v1/public/platform-licence")
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { lineAr?: unknown; lineEn?: unknown } | null) => {
        if (!alive || !body) return;
        setLine({
          lineAr: typeof body.lineAr === "string" && body.lineAr ? body.lineAr : null,
          lineEn: typeof body.lineEn === "string" && body.lineEn ? body.lineEn : null,
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return line;
}

export default function Footer() {
  const { lang } = useTheme();
  const { isLoggedIn } = useUser();
  const isAr = lang === "ar";
  const licence = usePlatformLicenceLine();
  const licenceLine = isAr ? licence.lineAr : licence.lineEn;
  const footerLinks = isAr ? footerLinksAr : footerLinksEn;

  return (
    <footer className="relative border-t border-slate-100 bg-white pt-16 pb-8 dark:border-white/10 dark:bg-dark-bg">
      <div className="mx-auto max-w-[1400px] px-4">
        {/* CTA Banner (Hidden for logged in users) */}
        {!isLoggedIn && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="-mt-16 sm:-mt-24 md:-mt-32 mb-16 rounded-[2.5rem] bg-royal p-6 sm:p-10 shadow-[0_20px_60px_-15px_rgba(11,61,46,0.4)]"
          >
            <div className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
              <div>
                <h2 className="font-brand text-2xl font-bold text-white md:text-3xl">
                  {isAr ? "جاهز تبدأ رحلتك القانونية الذكية؟" : "Ready to start your smart legal journey?"}
                </h2>
                <p className="mt-2 max-w-[45ch] text-sm text-white/70">
                  {isAr ? "سجّل مجاناً الآن واحصل على أول استشارة AI بدون رسوم" : "Sign up free now and get your first AI consultation at no cost"}
                </p>
              </div>
              <motion.a
                href="/register"
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                className="inline-flex items-center gap-2 rounded-2xl bg-white px-8 py-4 text-sm font-bold text-royal shadow-[0_4px_16px_-4px_rgba(0,0,0,0.15)] w-full justify-center sm:w-auto cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                {isAr ? "سجّل مجاناً" : "Sign Up Free"}
                {isAr ? <ArrowLeft size={16} weight="bold" /> : <ArrowRight size={16} weight="bold" />}
              </motion.a>
            </div>
          </motion.div>
        )}

        {/* Links grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-8 lg:gap-12">
          {Object.entries(footerLinks).map(([category, links]) => (
            <div key={category}>
              <h3 className="font-brand mb-4 text-sm font-bold text-ink">{category}</h3>
              <ul className="space-y-3">
                {links.map((link) => (
                  <li key={link.label}>
                    <a
                      href={link.href}
                      className="inline-block py-1 text-sm text-ink-muted transition-colors hover:text-royal dark:hover:text-[#C8A762] cursor-pointer rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-royal/40 dark:focus-visible:ring-gold/40"
                    >
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        {/* Bottom */}
        <div className="mt-12 flex flex-col items-center justify-between gap-4 border-t border-slate-100 pt-8 md:flex-row dark:border-white/10">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-royal text-white">
              <Scales weight="bold" size={16} />
            </div>
            <span className="font-brand text-sm font-bold text-royal dark:text-white">{isAr ? "نظامي" : "Nezamy"}</span>
            <span className="text-xs text-ink-faint dark:text-zinc-400">nezamy.sa</span>
          </div>
          <p className="text-xs text-ink-faint dark:text-zinc-400">
            {isAr
              ? `جميع الحقوق محفوظة لنظامي ${new Date().getFullYear()}`
              : `All rights reserved. Nezamy ${new Date().getFullYear()}`}
          </p>
        </div>

        {/* Owner decision ٢٥٧: the operator's registered name and numbers,
            and who gives the consultations (the platform itself or the
            licensed lawyers who join it) — on every page with this footer. */}
        <p className="mt-4 text-center text-[11px] leading-relaxed text-ink-faint dark:text-zinc-400 md:text-start">
          {isAr
            ? `${LEGAL_IDENTITY_AR} ${CONSULTATION_PROVISION_AR}`
            : `${LEGAL_IDENTITY_EN} ${CONSULTATION_PROVISION_EN}`}
          {licenceLine ? ` ${licenceLine}` : null}
        </p>
      </div>
    </footer>
  );
}
