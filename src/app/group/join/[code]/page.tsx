"use client";

import { motion } from "framer-motion";
import { UsersThree, ArrowRight } from "@phosphor-icons/react";
import Link from "next/link";
import { useTheme } from "@/components/ThemeProvider";

/**
 * /group/join/[code] — group invitations (profile audit 2026-12-10, G-04).
 *
 * Joining a group by invite link opens with «ربعي», which stays «قريباً»
 * (owner question ح١٤, default (ب)). Until then this page reads nothing,
 * names no inviter or group and joins nothing: it says the invitations are
 * not open yet. «مجموعتي» does not build these links meanwhile.
 */
export default function GroupJoinPage() {
  const { isDark } = useTheme();

  const sp = { type: "spring" as const, stiffness: 120, damping: 20 };
  const fadeUp = { hidden: { opacity: 0, y: 20 }, visible: { opacity: 1, y: 0, transition: sp } };

  const card = isDark
    ? "relative rounded-[2rem] border border-white/10 bg-zinc-900/50 backdrop-blur-xl shadow-2xl overflow-hidden"
    : "relative rounded-[2rem] border border-zinc-200 bg-white/70 backdrop-blur-xl shadow-xl overflow-hidden";

  return (
    <div className={`min-h-screen flex items-center justify-center p-4 md:p-8 ${isDark ? "bg-zinc-950 text-white" : "bg-zinc-50 text-zinc-900"}`} dir="rtl">
      <motion.div initial="hidden" animate="visible" variants={fadeUp} className="w-full max-w-lg">
        <div className="text-center mb-8">
          <Link href="/" className="inline-block">
            <span className={`text-2xl font-black tracking-tight ${isDark ? "text-white" : "text-zinc-900"}`}>
              نظامي<span className="text-emerald-500">.</span>
            </span>
          </Link>
        </div>

        <div className={`${card} p-8 text-center`}>
          <div className={`w-20 h-20 mx-auto mb-6 rounded-full flex items-center justify-center ${isDark ? "bg-emerald-500/10 border border-emerald-500/20" : "bg-emerald-50 border border-emerald-200"}`}>
            <UsersThree size={40} weight="duotone" className={isDark ? "text-emerald-400" : "text-emerald-600"} />
          </div>

          <p className={`text-sm font-medium mb-2 ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>دعوة انضمام إلى مجموعة</p>
          <h1 className="text-2xl font-bold mb-3">الانضمام إلى المجموعات قريباً</h1>
          <p className={`text-sm leading-relaxed mb-8 ${isDark ? "text-zinc-300" : "text-zinc-600"}`}>
            روابط دعوة المجموعات غير مفعّلة حالياً، فلا يمكن الانضمام من هذه الصفحة.
            ستعمل هذه الروابط عند إطلاق خدمة المجموعات.
          </p>

          <Link
            href="/"
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3.5 font-bold text-white transition-colors hover:bg-emerald-700"
          >
            العودة إلى الصفحة الرئيسية <ArrowRight size={18} weight="bold" />
          </Link>
        </div>
      </motion.div>
    </div>
  );
}
