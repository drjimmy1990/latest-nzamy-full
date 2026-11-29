"use client";

/**
 * <GuestOfferPopup /> — the visitor's LAWYER30 popup (batch l20, LAWYER30
 * spec v3.4 §2 item ٣ and the conflict map §3; T-LIB30-09 / -10).
 *
 * The dashboard's <OfferPopup /> is for signed-in accounts only and GET
 * /api/v1/offers gives a visitor no popup on purpose (its once-per-session
 * key is the sign-in), so a visitor never saw the campaign. This popup is
 * the visitor's own, fed by the campaign row (GET
 * /api/v1/campaigns/library-trial), not by the offers table:
 *   - only on `/` and `/laws` exactly (guestPopupAllowedOnPath) — never on
 *     /founder, /checkout, /login, /laws-offer or any other page;
 *   - only to a visitor who is NOT signed in, and only while the campaign is
 *     live on the server's clock;
 *   - after 5 seconds on the page or 40 % of it scrolled, whichever first;
 *   - at most once per browser session (sessionStorage, per campaign);
 *   - one popup only: it carries the library month alone (no founder offer),
 *     and the pages it is mounted on carry no other popup.
 * The countdown renders after mount only (CampaignCountdown).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { X } from "@phosphor-icons/react";
import { useUser } from "@/hooks/useUser";
import {
  GUEST_POPUP_DELAY_MS,
  GUEST_POPUP_SESSION_PREFIX,
  LAWS_OFFER_PATH,
  LIBRARY_TRIAL_COUPON,
  guestPopupAllowedOnPath,
  guestPopupCopy,
  guestPopupDue,
  scrollRatioOf,
  trialPlanPrice,
} from "@/lib/campaigns/libraryTrialOffer";
import { CampaignCountdown } from "./CampaignCountdown";
import { useLibraryTrial } from "./useLibraryTrial";

function seen(key: string): boolean {
  try {
    return window.sessionStorage.getItem(GUEST_POPUP_SESSION_PREFIX + key) === "1";
  } catch {
    return false;
  }
}

function markSeen(key: string): void {
  try {
    window.sessionStorage.setItem(GUEST_POPUP_SESSION_PREFIX + key, "1");
  } catch {
    // Storage blocked: the component's own state still shows it once per page load.
  }
}

export default function GuestOfferPopup() {
  const pathname = usePathname();
  const { loading: userLoading, isLoggedIn } = useUser();
  const eligible = guestPopupAllowedOnPath(pathname) && !userLoading && !isLoggedIn;
  const { campaign, offsetMs } = useLibraryTrial(eligible);
  const live = eligible && campaign !== "loading" && campaign?.state === "live" ? campaign : null;
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  // Arm the trigger: 5 s on the page or 40 % scrolled, once per session.
  useEffect(() => {
    if (!live || seen(live.slug)) return;
    const started = Date.now();
    let fired = false;
    const fire = (timerDone: boolean) => {
      if (fired) return;
      const ratio = scrollRatioOf(window.scrollY, window.innerHeight, document.documentElement.scrollHeight);
      if (!timerDone && !guestPopupDue(Date.now() - started, ratio)) return;
      fired = true;
      markSeen(live.slug);
      setOpen(true);
      cleanup();
    };
    const onScroll = () => fire(false);
    const timer = window.setTimeout(() => fire(true), GUEST_POPUP_DELAY_MS);
    window.addEventListener("scroll", onScroll, { passive: true });
    function cleanup() {
      window.clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
    }
    return cleanup;
  }, [live]);

  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  if (!open || !live) return null;
  const copy = guestPopupCopy(trialPlanPrice(), live.trialDays);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 p-4 sm:items-center"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        dir="rtl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="guest-offer-title"
        className="relative w-full max-w-md rounded-3xl border border-[#C8A762]/50 bg-[#06201A] p-6 text-white shadow-2xl"
      >
        <button
          ref={closeRef}
          type="button"
          onClick={close}
          aria-label="إغلاق"
          className="absolute left-3 top-3 rounded-full p-2 text-white/70 hover:bg-white/10 hover:text-white"
        >
          <X size={16} weight="bold" />
        </button>
        <h2 id="guest-offer-title" className="font-brand text-xl font-extrabold leading-snug text-[#E6CD8E]">
          {copy.title}
        </h2>
        <p className="mt-3 text-[15px] leading-7 text-white/90">{copy.body}</p>
        <p className="mt-3 text-sm text-white/75">
          الكوبون: <b dir="ltr" className="font-mono text-[#E6CD8E]">{LIBRARY_TRIAL_COUPON}</b> — للمحامين المرخّصين الممارسين
        </p>
        <div className="mt-4">
          <CampaignCountdown endsAt={live.endsAt} offsetMs={offsetMs} onEnd={close} compact />
        </div>
        <div className="mt-5 flex flex-wrap gap-2.5">
          <Link
            href={LAWS_OFFER_PATH}
            onClick={close}
            className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-gradient-to-l from-[#E6CD8E] to-[#C8A762] px-5 font-bold text-[#2A1F07]"
          >
            {copy.cta}
          </Link>
          <button
            type="button"
            onClick={close}
            className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-white/40 px-5 font-bold text-white hover:bg-white/10"
          >
            {copy.later}
          </button>
        </div>
      </div>
    </div>
  );
}
