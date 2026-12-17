"use client";

import { useState } from "react";
import { ArrowLeft, CheckCircle } from "@phosphor-icons/react";
import type { OfferCardDto } from "@/lib/offers/offerRules";
import { CLAIM_FAILED_AR } from "@/lib/offers/targetedOffers";
import { forgetOffers } from "./useOffers";

const BUTTON =
  "inline-flex items-center gap-1.5 rounded-xl bg-[#0B3D2E] px-4 py-2 text-[13px] font-bold text-white hover:brightness-110 disabled:opacity-60 dark:bg-[#C8A762] dark:text-[#0B3D2E]";

/**
 * «استلم الآن» — the account takes the days or points the management gave it
 * (POST /api/v1/offers/[id]/claim; the server decides what and how much, and
 * gives once however often this is pressed). Once taken, the same place says
 * so and opens it. A failure says nothing was added, and may be retried.
 */
export function GiftClaimButton({ offer, onCta }: { offer: OfferCardDto; onCta?: () => void }) {
  const [state, setState] = useState<{ step: "idle" | "busy" } | { step: "done" | "failed"; message: string }>({ step: "idle" });

  const claim = async () => {
    setState({ step: "busy" });
    onCta?.();
    try {
      const res = await fetch(`/api/v1/offers/${encodeURIComponent(offer.id)}/claim`, { method: "POST", credentials: "same-origin" });
      const body = (await res.json().catch(() => null)) as { granted?: unknown; message?: unknown; error?: unknown } | null;
      if (res.ok && body?.granted === true && typeof body.message === "string") {
        forgetOffers();
        setState({ step: "done", message: body.message });
        return;
      }
      setState({ step: "failed", message: typeof body?.error === "string" ? body.error : CLAIM_FAILED_AR });
    } catch {
      // the answer was lost on the way: pressing again is safe, it gives once
      setState({ step: "failed", message: "انقطع الاتصال قبل وصول الرد. اضغط مرة أخرى — تُضاف المنحة مرة واحدة فقط." });
    }
  };

  return (
    <div className="flex flex-col items-start gap-2">
      <p role={state.step === "failed" ? "alert" : "status"} className={`text-[13px] leading-relaxed ${state.step === "failed" ? "text-red-700 dark:text-red-400" : "font-semibold text-[#0B3D2E] dark:text-emerald-300"}`}>
        {state.step === "done" ? (
          <span className="inline-flex items-start gap-1.5">
            <CheckCircle size={18} weight="fill" className="mt-0.5 flex-shrink-0" aria-hidden />
            {state.message}
          </span>
        ) : state.step === "failed" ? (
          state.message
        ) : null}
      </p>
      {state.step === "done" ? (
        <a href={offer.ctaHref} className={BUTTON}>
          {offer.ctaLabel}
          <ArrowLeft size={13} weight="bold" aria-hidden />
        </a>
      ) : (
        <button type="button" onClick={() => void claim()} disabled={state.step === "busy"} className={BUTTON}>
          {state.step === "busy" ? "جارٍ الاستلام…" : "استلم الآن"}
        </button>
      )}
    </div>
  );
}
