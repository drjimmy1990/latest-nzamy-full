"use client";

import type { ReactNode } from "react";
import { motion } from "framer-motion";
import { PencilLine, SealCheck, FileMagnifyingGlass } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";

// ─── Main Component ──────────────────────────────────────────────────────────

interface DraftPreStepProps {
  onStartDraft: () => void;
  initialMode?: string;
  /**
   * l28 item F (owner ٩): opens the «مراجعة وفحص ثغرات مذكرة PDF» tab of this
   * page. Given for a lawyer, a firm and an admin who is not previewing a
   * consultant (app/ai/draft/page.tsx reviewOffered); without it card B is not drawn.
   */
  onOpenReview?: () => void;
  /** Under the title: the points bar and «كيف أستخدمها؟» (app/ai/draft/page.tsx). */
  head?: ReactNode;
}

// Mode labels for the context banner
const MODE_LABELS: Record<string, { label: string; desc: string; color: string }> = {
  // E-03 (profile review 2026-12-10): the four specialist modes are team orders
  // (draftKindFromMemo → null), so they say the Nezamy team drafts them.
  arbitration: { label: "صياغة حكم تحكيم",  desc: "يصوغ فريق نظامي حكم التحكيم التجاري بطلب منك",  color: "indigo" },
  notary:      { label: "صياغة عقد توثيق",   desc: "يصوغ فريق نظامي عقد التوثيق الرسمي بطلب منك",    color: "emerald" },
  report:      { label: "صياغة تقرير",         desc: "يصوغ فريق نظامي التقرير بطلب منك",         color: "blue" },
  minutes:     { label: "صياغة محضر",          desc: "يصوغ فريق نظامي محضر الاجتماع بطلب منك",           color: "amber" },
  reply:       { label: "مذكرة رد",           desc: "سيبدأ الصائغ في صياغة مذكرة الرد مباشرةً",    color: "rose" },
};

export function DraftPreStep({ onStartDraft, initialMode = "", onOpenReview, head }: DraftPreStepProps) {
  const { isDark } = useTheme();

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-6" dir="rtl">

        {/* Header */}
        <div>
          <div className="flex items-center gap-2.5 mb-1">
            <h1 className={`text-2xl font-bold tracking-tight ${isDark ? "text-white" : "text-zinc-900"}`}>
              الصائغ القانوني
            </h1>
            <span className="rounded-full bg-[#C8A762]/15 border border-[#C8A762]/30 px-2.5 py-0.5 text-[10px] font-black text-[#C8A762]">احترافية</span>
          </div>
          <p className={`text-[13px] ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>اختر المسار المناسب لمهمتك</p>
        </div>
        {head}

        {/* Mode context banner — shown when arriving from a sidebar link with ?mode= */}
        {initialMode && MODE_LABELS[initialMode] && (() => {
          const m = MODE_LABELS[initialMode];
          return (
            <motion.div
              initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}
              className={`flex items-start gap-3 rounded-2xl border px-4 py-3 ${
                isDark ? "border-[#C8A762]/20 bg-[#C8A762]/5" : "border-[#0B3D2E]/15 bg-[#0B3D2E]/5"
              }`}>
              <SealCheck size={16} weight="fill" className={isDark ? "text-[#C8A762] mt-0.5 flex-shrink-0" : "text-[#0B3D2E] mt-0.5 flex-shrink-0"} />
              <div>
                <p className={`text-[12px] font-bold ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}>
                  تم تحديد المسار: {m.label}
                </p>
                <p className={`text-[11px] ${isDark ? "text-zinc-500" : "text-zinc-500"}`}>{m.desc}</p>
              </div>
            </motion.div>
          );
        })()}

        {/* Two cards again. Card B «مراجعة وتدقيق مذكرة» was removed (owner
            items ٨٧/٨٨) because it showed a fake "processing" delay over
            MOCK_PARAS as an AI reading of the client's memo. It is back as the
            way into the review tab of this page (l28 item F; the old
            /ai/brief-check), the AI review only since owner package v3 (the
            brief-check run; the team order of registry Q77 is gone) — no delay,
            no mock output. */}
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">

          {/* A — صياغة جديدة */}
          <motion.button
            whileHover={{ scale: 1.02, y: -2 }}
            whileTap={{ scale: 0.98 }}
            onClick={onStartDraft}
            className={`group relative overflow-hidden rounded-3xl border p-6 text-start transition-all duration-300 ${
              isDark
                ? "border-[#0B3D2E]/40 bg-[#0B3D2E]/10 hover:border-[#0B3D2E]/70 hover:bg-[#0B3D2E]/20"
                : "border-[#0B3D2E]/20 bg-gradient-to-br from-[#0B3D2E]/5 to-emerald-50/80 hover:border-[#0B3D2E]/40 hover:shadow-lg hover:shadow-[#0B3D2E]/10"
            }`}
          >
            {/* Glow */}
            <div className="absolute -top-10 -right-10 w-32 h-32 rounded-full bg-emerald-500/10 blur-2xl group-hover:bg-emerald-500/20 transition-all" />

            {/* Icon */}
            <div className="relative mb-5">
              <div className="h-14 w-14 rounded-2xl bg-gradient-to-br from-[#0B3D2E] to-[#155e41] flex items-center justify-center shadow-lg shadow-[#0B3D2E]/30">
                <PencilLine size={24} weight="duotone" className="text-[#C8A762]" />
              </div>
            </div>

            {/* Content */}
            <div className="relative space-y-2">
              <p className={`font-bold text-[17px] ${isDark ? "text-zinc-100" : "text-zinc-800"}`}>صياغة جديدة</p>
              <p className={`text-[13px] leading-relaxed ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
                مذكرة · دعوى · رد · استئناف · طعن — يحلّل الذكاء الاصطناعي الوقائع ويكتبها مستنداً إلى المكتبة، ومراجعة فريق نظامي اختيارية
              </p>
            </div>

            {/* Features */}
            <div className="relative flex flex-wrap gap-2 mt-5">
              {["تحديد نوع المذكرة", "رفع المستندات", "صياغة محكّمة وفق منهجية الصائغ القانوني", "استلام الملف النهائي"].map(f => (
                <span key={f} className={`text-[10px] font-semibold px-2.5 py-1 rounded-full border ${
                  isDark
                    ? "border-emerald-700/30 text-emerald-400 bg-emerald-900/20"
                    : "border-[#0B3D2E]/20 text-[#0B3D2E] bg-[#0B3D2E]/5"
                }`}>✓ {f}</span>
              ))}
            </div>

            {/* CTA */}
            <div className={`relative mt-5 flex items-center gap-2 text-[12px] font-bold ${isDark ? "text-emerald-400" : "text-[#0B3D2E]"}`}>
              <span>ابدأ الصياغة</span>
              <motion.span animate={{ x: [0, 4, 0] }} transition={{ duration: 1.5, repeat: Infinity }}>←</motion.span>
            </div>
          </motion.button>

          {/* B — مراجعة وتدقيق مذكرة: switches to the review tab. Owner ٤١٧ / ٤٤٣
              (8 Nov 2026): the review is the lawyer's and the firm's, so the card
              is drawn for them (and an admin) only, never for a consultant
              (Art. 18) — the page passes onOpenReview to those accounts alone. */}
          {onOpenReview && (
          <motion.button
            type="button"
            whileHover={{ scale: 1.02, y: -2 }}
            whileTap={{ scale: 0.98 }}
            onClick={onOpenReview}
            className={`group relative block overflow-hidden rounded-3xl border p-6 text-start transition-all duration-300 ${
              isDark
                ? "border-amber-700/30 bg-amber-900/10 hover:border-amber-600/50 hover:bg-amber-900/20"
                : "border-amber-200/80 bg-gradient-to-br from-amber-50/80 to-orange-50/40 hover:border-amber-300 hover:shadow-lg hover:shadow-amber-500/10"
            }`}
          >
            {/* Glow */}
            <div className="absolute -top-10 -left-10 w-32 h-32 rounded-full bg-amber-500/10 blur-2xl group-hover:bg-amber-500/20 transition-all" />

            {/* Icon */}
            <div className="relative mb-5">
              <div className="h-14 w-14 rounded-2xl bg-gradient-to-br from-amber-600 to-amber-400 flex items-center justify-center shadow-lg shadow-amber-500/30">
                <FileMagnifyingGlass size={24} weight="duotone" className="text-white" />
              </div>
            </div>

            {/* Content */}
            <div className="relative space-y-2">
              <p className={`font-bold text-[17px] ${isDark ? "text-zinc-100" : "text-zinc-800"}`}>مراجعة وتدقيق مذكرة</p>
              <p className={`text-[13px] leading-relaxed ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
                ارفع مذكرتك ليراجعها الذكاء الاصطناعي: الثغرات مع تصحيح مقترح، والتحقق من كل مادة تستشهد بها
              </p>
            </div>

            {/* Features */}
            <div className="relative flex flex-wrap gap-2 mt-5">
              {["رفع المذكرة", "تحديد صفة الموكل", "الثغرات مع تصحيح مقترح", "التحقق من المواد في المكتبة"].map(f => (
                <span key={f} className={`text-[10px] font-semibold px-2.5 py-1 rounded-full border ${
                  isDark
                    ? "border-amber-700/30 text-amber-400 bg-amber-900/20"
                    : "border-amber-300/60 text-amber-700 bg-amber-50"
                }`}>✓ {f}</span>
              ))}
            </div>

            {/* CTA */}
            <div className={`relative mt-5 flex items-center gap-2 text-[12px] font-bold ${isDark ? "text-amber-400" : "text-amber-600"}`}>
              <span>ارفع مذكرتك</span>
              <motion.span animate={{ x: [0, 4, 0] }} transition={{ duration: 1.5, repeat: Infinity, delay: 0.3 }}>←</motion.span>
            </div>
          </motion.button>
          )}
        </div>

        {/* Bottom hint */}
        <p className={`text-center text-[11px] ${isDark ? "text-zinc-700" : "text-zinc-400"}`}>
          لصياغة خطاب رسمي أو إنذار قانوني ← انتقل لـ{" "}
          <a href="/ai/legal-opinion" className={`font-bold underline ${isDark ? "text-[#C8A762]" : "text-amber-600"}`}>الرأي الفصل</a>
        </p>
      </motion.div>
  );
}
