"use client";

import Link from "next/link";
import { useTheme } from "@/components/ThemeProvider";
import { memoReviewShown } from "@/components/ai/memoReview/memoReviewView";
import { useAdminToolsView } from "@/hooks/useAdminToolsView";
import { useToolUsable } from "@/hooks/useToolUsable";
import { useUser } from "@/hooks/useUser";
import { MEMO_REVIEW_PAGE } from "@/lib/ai/memoReview";

/** From the review tab to «مراجعة المذكرة فقرة فقرة»; nothing for an account the page does not serve. */
export default function MemoReviewLink() {
  const { isDark } = useTheme();
  const user = useUser();
  const usable = useToolUsable("brief-check");
  const { showAll, simulatesConsultant } = useAdminToolsView();
  if (simulatesConsultant || !memoReviewShown({ usable, userType: user.userType, staffRole: user.staffRole, adminShowAll: showAll })) return null;
  return (
    <Link href={MEMO_REVIEW_PAGE} className={`block rounded-2xl border p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762] ${isDark ? "border-[#C8A762]/25 bg-zinc-900 hover:border-[#C8A762]/50" : "border-[#0B3D2E]/15 bg-white hover:border-[#0B3D2E]/40"}`}>
      <span className="block text-[14px] font-bold">المراجعة فقرة فقرة</span>
      <span className={`block text-[12px] ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>كل ملاحظة على فقرتها بسندها وصياغة مقترحة تطبّقها أو تتجاهلها، ثم تنزّل المذكرة معدّلة.</span>
    </Link>
  );
}
