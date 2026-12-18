"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Gift, X } from "@phosphor-icons/react";
import { isSupabaseMode } from "@/lib/services/api";
import { fetchTermsStatus } from "@/lib/legal/termsAcceptanceClient";
import { POPUP_SESSION_PREFIX, popupAllowedOnPath, type OfferCardDto } from "@/lib/offers/offerRules";
import { MANAGEMENT_TAG_AR, managementPopupAllowedOnPath, popupSeenKey } from "@/lib/offers/targetedOffers";
import { fetchOffers, forgetOffers, reportOfferEvent } from "./useOffers";
import { fetchCampaignLadder } from "./useCampaignLadder";
import { ladderHoldsPopup } from "@/lib/campaigns/campaignLadderView";
import { useUser } from "@/hooks/useUser";
import { OfferCard } from "./OfferCard";

/**
 * The offer popup (owner item 5): after the user enters his dashboard, ONE
 * offer — the highest-priority one meant for him whose closed popup is past
 * its return delay (the server picks it: GET /api/v1/offers `popupId`).
 *
 *   - Only on dashboard pages (popupAllowedOnPath): never during signup,
 *     payment (billing, wallets, checkout) or the terms, never in the admin
 *     console; and never while the terms re-ask modal is open (an account
 *     that must accept new terms gets no offer first).
 *   - At most once per session: once shown, this tab's sessionStorage
 *     remembers it (keyed by the sign-in), so a reload does not bring it back.
 *   - Closing it records a dismissal (offer_dismissals), so it stays away for
 *     the offer's return delay (default 3 days); the offer stays a card in
 *     «العروض» and on /pricing meanwhile. The button records a click.
 *   - N-07 (owner package v3): an offer that is a LATER step of the lawyer's
 *     staged offers while an earlier step is current (the founder offer while
 *     LAWYER30 is) is held — not shown, not marked seen; the staged card
 *     shows it as a secondary line. A failed ladder read holds nothing.
 *     The ladder is the lawyer's: another account (known from the shared
 *     session, no request) never reads it (fix pass F4).
 *
 *   - Owner v9 OWN16-04 (16 Dec 2026): what the management GAVE this account
 *     (`giftPopupId`) comes first, once per offer — the server never names it
 *     again after it was shown or closed. It opens on the dashboard's home page
 *     only (managementPopupAllowedOnPath), is not a step of the staged offers,
 *     and waits in «العروض» until it is taken or ends.
 *
 * Mounted once in src/app/dashboard/layout.tsx.
 */

/*
 * "Not again in the same session" = this browser tab's session
 * (sessionStorage), keyed by the sign-in. A reload keeps it away (protocol
 * هـ3); a new tab or a new browser session after the return delay brings it
 * back (هـ6) — the server's dismissal clock decides that part.
 */
function seen(key: string): boolean {
  try {
    return window.sessionStorage.getItem(POPUP_SESSION_PREFIX + key) === "1";
  } catch {
    return false;
  }
}

function markSeen(key: string): void {
  try {
    window.sessionStorage.setItem(POPUP_SESSION_PREFIX + key, "1");
  } catch {
    // Storage blocked: the component's own state still shows it once per page load.
  }
}

export default function OfferPopup() {
  const pathname = usePathname();
  const allowed = isSupabaseMode && popupAllowedOnPath(pathname);
  const giftAllowed = isSupabaseMode && managementPopupAllowedOnPath(pathname);
  const [shown, setOffer] = useState<{ userId: string; card: OfferCardDto } | null>(null);
  const attempted = useRef<string | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  // F4: the staged offers are the lawyer's — read the ladder for a lawyer session, or while the
  // session is still loading (then the hold stays as it was); never for any other account.
  const { userType, userId, loading: userLoading } = useUser();
  const offer = !userLoading && shown && shown.userId === userId ? shown.card : null;
  const ladderWanted = useRef(true);
  useEffect(() => {
    ladderWanted.current = userLoading || userType === "lawyer";
  }, [userLoading, userType]);

  useEffect(() => {
    if (!allowed || userLoading || !userId || attempted.current === userId) return;
    let live = true;
    void (async () => {
      const terms = await fetchTermsStatus();
      if (!live || terms.kind === "needs_acceptance") return;
      const reply = await fetchOffers();
      if (!live || !reply || !reply.sessionKey) return;
      const gift = reply.offers.find((o) => o.id === reply.giftPopupId);
      if (gift && !seen(popupSeenKey(gift, reply.sessionKey))) {
        if (!giftAllowed) return; // it opens on the next visit to the home page, before any ordinary offer
        attempted.current = userId;
        markSeen(popupSeenKey(gift, reply.sessionKey));
        setOffer({ userId, card: gift });
        reportOfferEvent(gift.id, "impression");
        return;
      }
      if (!reply.popupId || seen(reply.sessionKey)) return;
      const card = reply.offers.find((o) => o.id === reply.popupId);
      if (!card) return;
      const ladder = ladderWanted.current ? await fetchCampaignLadder(userId) : null;
      if (!live || ladderHoldsPopup(ladder, card.id)) return;
      attempted.current = userId;
      markSeen(reply.sessionKey);
      setOffer({ userId, card });
      reportOfferEvent(card.id, "impression");
    })();
    return () => {
      live = false;
    };
  }, [allowed, giftAllowed, userId, userLoading]);

  const dismiss = () => {
    if (!offer) return;
    reportOfferEvent(offer.id, "dismiss");
    forgetOffers();
    setOffer(null);
  };

  useEffect(() => {
    if (!offer) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offer]);

  if (!offer || !(offer.gift ? giftAllowed : allowed)) return null;

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/50 px-4 backdrop-blur-sm" dir="rtl" onClick={dismiss}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={offer.title}
        onClick={(e) => e.stopPropagation()}
        className={`relative max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#C8A762]/40 bg-white p-6 pt-10 shadow-2xl dark:border-[#C8A762]/30 dark:bg-zinc-900 ${offer.gift ? "nz-founder-rise" : ""}`}
      >
        {offer.gift ? (
          <div className="-mx-6 -mt-10 mb-5 bg-gradient-to-l from-[#0B3D2E] to-[#145c46] px-6 pb-5 pt-8 text-center text-white">
            <Gift size={44} weight="duotone" className="nz-founder-sparkle mx-auto !opacity-100 text-[#E6C987]" aria-hidden />
            <p className="mt-2 text-lg font-extrabold">{MANAGEMENT_TAG_AR}</p>
            <p className="mt-1 text-[13px] text-white/85">منحتك إدارة نظامي ما يلي — استفد منه الآن.</p>
          </div>
        ) : null}
        <button
          ref={closeRef}
          type="button"
          onClick={dismiss}
          aria-label="إغلاق"
          className={`absolute end-3 top-3 flex h-8 w-8 items-center justify-center rounded-lg ${offer.gift ? "text-white hover:bg-white/15" : "text-slate-500 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-white/5"}`}
        >
          <X size={16} aria-hidden />
        </button>
        <OfferCard
          offer={offer}
          onCta={() => {
            reportOfferEvent(offer.id, "click");
          }}
        />
        <p className="mt-4 text-[11px] text-slate-500 dark:text-zinc-400">يبقى هذا العرض في قسم «العروض» في لوحتك ما دام قائمًا.</p>
      </div>
    </div>
  );
}
