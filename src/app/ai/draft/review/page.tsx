"use client";

import { Suspense, useCallback, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { BRIEF_REVIEW_HREF } from "@/app/ai/draft/_tab";
import AILoading from "@/app/ai/loading";
import MemoReviewStudio from "@/components/ai/memoReview/MemoReviewStudio";
import { memoReviewShown } from "@/components/ai/memoReview/memoReviewView";
import { stagedUi } from "@/components/ai/sayegh/staged/StagedParts";
import { begunHere, NO_MEMOS, pageKey } from "@/components/ai/sayegh/staged/stagedView";
import { useTheme } from "@/components/ThemeProvider";
import { useAdminToolsView } from "@/hooks/useAdminToolsView";
import { useToolUsable } from "@/hooks/useToolUsable";
import { useUser } from "@/hooks/useUser";

/** «مراجعة المذكرة فقرة فقرة»: the super admin's until memoReview.MEMO_REVIEW_OPEN; the run path refuses anyone else by its own rule. */
export default function MemoReviewPage() {
  return (
    <Suspense fallback={<AILoading />}>
      <Gate />
    </Suspense>
  );
}

function Gate() {
  const { isDark } = useTheme();
  const user = useUser();
  const usable = useToolUsable("brief-check");
  const { showAll, simulatesConsultant } = useAdminToolsView();
  const conversation = useSearchParams().get("c");
  // Another memo opened from the history starts the page afresh; the one that begins here only gets its address.
  const [own, setOwn] = useState(NO_MEMOS);
  const key = pageKey(own, conversation);
  const onBegun = useCallback((page: string, id: string) => setOwn((o) => begunHere(o, page, id)), [setOwn]);
  const ui = stagedUi(isDark);
  if (user.loading || usable === null) return <AILoading />;
  if (simulatesConsultant || user.practiceKind === "consultant" || !memoReviewShown({ usable, userType: user.userType, staffRole: user.staffRole, adminShowAll: showAll })) {
    return (
      <div className="mx-auto max-w-3xl p-5" dir="rtl">
        <div className={`${ui.card} space-y-2`}>
          <p className={ui.body}>المراجعة فقرة فقرة غير متاحة لحسابك الآن.</p>
          <Link href={BRIEF_REVIEW_HREF} className={ui.button}>افتح مراجعة المذكرات</Link>
        </div>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-4xl space-y-4 p-5 md:p-7" dir="rtl">
      <header>
        <h1 className={`text-xl font-bold ${isDark ? "text-white" : "text-zinc-900"}`}>مراجعة المذكرة — فقرة فقرة</h1>
        <p className={ui.muted}>كل ملاحظة على فقرتها بسندها من المكتبة. تطبّقها أو تتجاهلها أو تكتب بنفسك، ثم تنزّل المذكرة.</p>
      </header>
      <MemoReviewStudio key={key} page={key} conversation={conversation} onBegun={onBegun} preview={user.userType === "admin"} isDark={isDark} />
    </div>
  );
}
