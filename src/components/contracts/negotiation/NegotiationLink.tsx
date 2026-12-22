"use client";

import Link from "next/link";
import { ArrowsLeftRight } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { useNegotiationShown } from "@/hooks/useNegotiationShown";
import { NEGOTIATION_PAGE } from "@/lib/contracts/negotiation";

/** The third choice beside «صياغة عقد» and «مراجعة عقد»; nothing for an account the page does not serve. */
export default function NegotiationLink() {
  const { isDark } = useTheme();
  if (!useNegotiationShown()) return null;
  return (
    <Link href={NEGOTIATION_PAGE} className={`flex items-center gap-4 rounded-2xl border-2 p-5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762] ${isDark ? "border-white/[0.08] bg-zinc-900 hover:border-[#C8A762]/50" : "border-zinc-200 bg-white hover:border-[#0B3D2E]/40"}`}>
      <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${isDark ? "bg-white/[0.06]" : "bg-zinc-100"}`}>
        <ArrowsLeftRight size={24} weight="duotone" className={isDark ? "text-emerald-300" : "text-[#0B3D2E]"} aria-hidden="true" />
      </span>
      <span>
        <span className={`block text-[16px] font-bold ${isDark ? "text-zinc-100" : "text-zinc-900"}`}>تفاوض على عقد</span>
        <span className={`block text-[12px] ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>حدودك في كل مسألة، واعتراض الطرف الآخر ورده، وما تعطيه مقابل ما تأخذه، جولة بعد جولة</span>
      </span>
    </Link>
  );
}
