"use client";

import { Info, SealCheck } from "@phosphor-icons/react";
import { useUser } from "@/hooks/useUser";
import { MEMBER_PLAN_READ_FAILED_AR, memberPlanLines, type MemberPlanRead } from "./memberPlans";

/**
 * «باقتك الحالية» first on /pricing and /plans after sign-in (release 30,
 * track F; owner v9, 16 Dec 2026, OWN16-12): what the plan is and until
 * when, from the server's rows (useMemberPlan). Under it, on /pricing, the
 * «عرض الكل» switch for the lower plans (`lowerCount` > 0 and `onToggle`),
 * and on the lawyers' tab a way to the fitting top-ups, which OWN15-06 keeps
 * in their own section (`onTopups`).
 *
 *   - no running plan, or still loading: nothing (the normal list);
 *   - a failed read: a quiet note, and every plan stays listed.
 */
export function MemberPlanBlock({
  read,
  isAr,
  lowerCount = 0,
  showAll = false,
  onToggle,
  onTopups,
}: {
  read: MemberPlanRead;
  isAr: boolean;
  lowerCount?: number;
  showAll?: boolean;
  onToggle?: () => void;
  onTopups?: () => void;
}) {
  const { userType, practiceKind } = useUser();
  if (read.kind === "failed") {
    return (
      <p role="status" className="mx-auto mt-4 flex max-w-3xl items-start gap-2 px-4 text-xs text-zinc-600 dark:text-zinc-400">
        <Info size={16} className="mt-0.5 shrink-0" aria-hidden />
        {isAr ? MEMBER_PLAN_READ_FAILED_AR : "Your current plan could not be checked just now, so every plan is listed."}
      </p>
    );
  }
  if (read.kind !== "plan") return null;
  const lines = memberPlanLines(read, userType, practiceKind);

  return (
    <section aria-label={isAr ? "باقتك الحالية" : "Your current plan"} className="mx-auto mt-6 max-w-3xl px-4">
      <div className="rounded-2xl border border-royal/20 bg-white px-5 py-4 dark:border-white/10 dark:bg-dark-card">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <SealCheck size={20} weight="fill" className="shrink-0 text-royal dark:text-gold" aria-hidden />
          <span className="text-xs font-bold text-zinc-600 dark:text-zinc-400">{isAr ? "باقتك الحالية" : "Your current plan"}</span>
          <span className="text-base font-extrabold text-ink">{lines.nameAr}</span>
          {lines.cycleAr && <span className="rounded-full bg-royal/10 px-2.5 py-0.5 text-xs font-bold text-royal dark:bg-gold/15 dark:text-gold">{lines.cycleAr}</span>}
        </div>
        <p className="mt-1.5 text-sm text-zinc-600 dark:text-zinc-300">{lines.untilAr}</p>
        {onTopups && (
          <button type="button" onClick={onTopups} className="mt-2 text-xs font-bold text-royal underline underline-offset-4 dark:text-gold">
            {isAr ? "شحن النقاط لباقتك" : "Top up points for your plan"}
          </button>
        )}
        {lowerCount > 0 && onToggle && (
          <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-zinc-200 pt-3 dark:border-white/10">
            <p className="flex-1 text-xs text-zinc-600 dark:text-zinc-400">
              {showAll
                ? isAr ? "تظهر كل الباقات، ومنها ما هو أقل من باقتك." : "Every plan is shown, lower ones included."
                : isAr ? "نعرض الترقيات المناسبة لباقتك، والأقل منها خلف «عرض الكل»." : "Showing the upgrades for your plan; lower ones are behind «Show all»."}
            </p>
            <button
              type="button"
              aria-expanded={showAll}
              onClick={onToggle}
              className="shrink-0 rounded-xl border border-royal/30 px-4 py-2 text-xs font-bold text-royal transition-colors hover:bg-royal/5 dark:border-gold/40 dark:text-gold dark:hover:bg-gold/10"
            >
              {showAll ? (isAr ? "عرض الترقيات فقط" : "Upgrades only") : isAr ? "عرض الكل" : "Show all"}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
