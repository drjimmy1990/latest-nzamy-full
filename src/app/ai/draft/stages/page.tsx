"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import AILoading from "@/app/ai/loading";
import { sayeghV2StudioShown } from "@/components/ai/sayegh/sayeghV2View";
import StagedDrafter from "@/components/ai/sayegh/staged/StagedDrafter";
import { stagedUi } from "@/components/ai/sayegh/staged/StagedParts";
import { useTheme } from "@/components/ThemeProvider";
import { useAdminToolsView } from "@/hooks/useAdminToolsView";
import { useToolUsable } from "@/hooks/useToolUsable";
import { useUser } from "@/hooks/useUser";

/** «الصائغ المرحلي»: whom the integrated drafter serves (sayeghV2StudioShown); the run path refuses anyone else by its own rules. */
export default function StagedDraftPage() {
  return (
    <Suspense fallback={<AILoading />}>
      <Gate />
    </Suspense>
  );
}

function Gate() {
  const { isDark } = useTheme();
  const user = useUser();
  const usable = useToolUsable("sayegh-v2");
  const { showAll, simulatesConsultant } = useAdminToolsView();
  const conversation = useSearchParams().get("c");
  // Another memo opened from the history starts the page afresh; the one that begins here only gets its address.
  const [begun, setBegun] = useState<string | null>(null);
  const ui = stagedUi(isDark);
  if (user.loading || usable === null) return <AILoading />;
  const shown = sayeghV2StudioShown({ usable, userType: user.userType, staffRole: user.staffRole, adminShowAll: showAll });
  if (!shown || simulatesConsultant || user.practiceKind === "consultant") {
    return (
      <div className="mx-auto max-w-3xl p-5" dir="rtl">
        <div className={`${ui.card} space-y-2`}>
          <p className={ui.body}>الصياغة مرحلة بمرحلة غير متاحة لحسابك الآن.</p>
          <Link href="/ai/draft" className={ui.button}>افتح الصائغ القانوني</Link>
        </div>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-4xl space-y-4 p-5 md:p-7" dir="rtl">
      <header>
        <h1 className={`text-xl font-bold ${isDark ? "text-white" : "text-zinc-900"}`}>الصائغ القانوني — مرحلة بمرحلة</h1>
        <p className={ui.muted}>لا تُكتب مرحلة قبل أن تعتمد التي قبلها، ولك أن تعيد أي مرحلة بتعقيبك.</p>
      </header>
      <StagedDrafter key={conversation && conversation !== begun ? conversation : "here"} conversation={conversation} onBegun={setBegun} preview={user.userType === "admin"} isDark={isDark} />
    </div>
  );
}
