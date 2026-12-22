"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import AILoading from "@/app/ai/loading";
import { stagedUi } from "@/components/ai/sayegh/staged/StagedParts";
import NegotiationStudio from "@/components/contracts/negotiation/NegotiationStudio";
import { useTheme } from "@/components/ThemeProvider";
import { useNegotiationShown } from "@/hooks/useNegotiationShown";

/** «مفاوض العقود» (owner v10, contracts.html): the super admin's until negotiation.NEGOTIATION_OPEN; the run path and the routes refuse anyone else by their own rule. */
export default function NegotiatePage() {
  return (
    <Suspense fallback={<AILoading />}>
      <Gate />
    </Suspense>
  );
}

function Gate() {
  const { isDark } = useTheme();
  const shown = useNegotiationShown();
  const id = useSearchParams().get("c");
  const ui = stagedUi(isDark);
  if (shown === null) return <AILoading />;
  if (!shown) {
    return (
      <div className="mx-auto max-w-3xl p-5" dir="rtl">
        <div className={`${ui.card} space-y-2`}>
          <p className={ui.body}>مفاوض العقود غير متاح لحسابك الآن.</p>
          <Link href="/ai/contracts" className={ui.button}>افتح محترف العقود</Link>
        </div>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-4xl space-y-4 p-5 md:p-7" dir="rtl">
      <header>
        <h1 className={`text-xl font-bold ${isDark ? "text-white" : "text-zinc-900"}`}>مفاوض العقود</h1>
        <p className={ui.muted}>حدود كل مسألة قبل أن تجلس، واعتراضهم المتوقع ورده، وما تعطيه مقابل ما تأخذه، جولة بعد جولة.</p>
      </header>
      <NegotiationStudio id={id} isDark={isDark} />
    </div>
  );
}
