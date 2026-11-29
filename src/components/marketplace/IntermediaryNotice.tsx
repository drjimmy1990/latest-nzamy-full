"use client";

/**
 * IntermediaryNotice — N9 (owner, RAW[38]; F02 §1 #34; reworded by owner
 * ٢٦٥, batch seo4): how a market request works, written on the market terms
 * and at every offer / request card. One component so the wording never
 * drifts; the text lives in src/lib/marketplace/marketSettings.ts
 * (INTERMEDIARY_NOTICE_AR).
 *
 * `withPayment` adds how the fees are paid (owner ٢٣٤: collected through the
 * platform, then paid to the lawyer — NO_PLATFORM_PAYMENT_AR).
 */
import { ShieldWarning } from "@phosphor-icons/react";
import { INTERMEDIARY_NOTICE_AR, NO_PLATFORM_PAYMENT_AR } from "@/lib/marketplace/marketSettings";

export default function IntermediaryNotice({
  withPayment = false,
  className = "",
}: {
  withPayment?: boolean;
  className?: string;
}) {
  return (
    <p
      className={`flex items-start gap-1.5 text-xs leading-relaxed text-amber-700 dark:text-amber-300 ${className}`}
      data-testid="market-intermediary-notice"
    >
      <ShieldWarning size={14} weight="bold" className="mt-0.5 shrink-0" aria-hidden />
      <span>
        {INTERMEDIARY_NOTICE_AR}
        {withPayment ? ` ${NO_PLATFORM_PAYMENT_AR}` : ""}
      </span>
    </p>
  );
}
