"use client";

import Link from "next/link";
import { SealCheck } from "@phosphor-icons/react";
import { useFounderPlanStatus } from "@/hooks/useFounderPlanStatus";
import { usePaymentsStatus } from "@/hooks/usePaymentsStatus";
import { useUser } from "@/hooks/useUser";
import type { FounderPlanCampaignId } from "@/lib/membership/founderCampaigns";
import { founderPlanCta, founderPlanEndsLine, founderPlanSeatsLine, type FounderPlanOffer } from "@/lib/pricing/founderPlanCards";

/**
 * The buy button of the client or the company founder plan (release 30), with
 * the seats left and the last day above it. Every decision is founderPlanCta's;
 * checkout reserves the seat and decides again on the server. `offer` is this
 * plan's entry of useFounderPlanOffers() (null while it loads), `returnTo` the
 * page checkout links back to (the landing page when left out).
 */
const PRIMARY =
  "inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-gradient-to-l from-[#E6CD8E] to-[#C8A762] px-6 py-3 text-base font-bold text-[#2A1F07] motion-safe:transition hover:brightness-105 focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#C8A762]";
const QUIET =
  "inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full border border-[#0B3D2E]/30 px-6 py-3 text-center text-sm font-bold text-[#0B3D2E] dark:border-white/25 dark:text-[#E6CD8E]";

export function FounderPlanButton({ id, offer, returnTo }: { id: FounderPlanCampaignId; offer: FounderPlanOffer | null; returnTo?: string }) {
  const { isLoggedIn, loading, userType } = useUser();
  const founder = useFounderPlanStatus();
  const gateway = usePaymentsStatus();
  const cta = founderPlanCta(id, {
    offer,
    sessionLoading: loading,
    signedIn: isLoggedIn,
    userType: userType ?? null,
    member: founder.loading ? "loading" : founder.status?.campaignId === id,
    gateway,
    returnTo,
  });
  const lines = [founderPlanSeatsLine(offer), founderPlanEndsLine(offer)].filter((l): l is string => l !== null);
  return (
    <div className="space-y-2.5">
      {lines.length > 0 && cta.kind !== "member" ? (
        <p className="text-sm font-bold text-[#7A5C16] dark:text-[#E6CD8E]">
          {lines.map((line) => (
            <span key={line} className="block">{line}</span>
          ))}
        </p>
      ) : null}
      {cta.kind === "guest" || cta.kind === "checkout" ? (
        <Link href={cta.href} className={PRIMARY}>{cta.labelAr}</Link>
      ) : (
        <p className={QUIET} role="status" aria-live="polite">
          {cta.kind === "member" ? <SealCheck size={18} weight="fill" className="shrink-0 text-[#C8A762]" aria-hidden /> : null}
          {cta.labelAr}
        </p>
      )}
      {cta.kind === "guest" ? <Link href={cta.registerHref} className={QUIET}>{cta.registerLabelAr}</Link> : null}
    </div>
  );
}
