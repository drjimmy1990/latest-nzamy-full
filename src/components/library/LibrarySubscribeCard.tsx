"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Crown, Lock, X, ArrowLeft, Coins } from "@phosphor-icons/react";
import { bookPriceText } from "@/lib/pricing/priceBook";
import { VatNoticeText } from "@/components/pricing/VatNoticeText";
import { activeCampaign, campaignFromApi, type Campaign } from "@/lib/pricing/campaigns";
import { useLibraryAccountLocked, useLibraryLockNoteState } from "@/lib/library/useLibraryFullAccess";
import { LIBRARY_ACCOUNT_LOCKED_AR } from "@/lib/library/accountAccess";
import { LIBRARY_TOPUP_LABEL_AR, libraryPointsLockedMessageAr } from "@/lib/library/pointsGate";

/**
 * The subscribe card a non-subscriber sees on locked library content (owner
 * message 18 Nov, item 2.4; audit م-3): the button «اشترك في المكتبة», the
 * library's price (the catalogue's annual price — priceBook, 6,990) and, while
 * the founder campaign is on sale, its banner (GET /api/v1/campaigns/active,
 * the same source as PromotionalCampaignBanner; nothing when it is off).
 *
 * Owner decision (18 Nov, «Library»): shown only to account types whose
 * library is open: when the signed-in account's type is locked (item 9,
 * useLibraryAccountLocked) both exports show the owner's locked message
 * instead — no price, no button, no founder banner. A signed-out visitor
 * keeps the card; a failed read says so in the same line (libraryMenuAccess).
 */

/** The owner's item-9 sentence, inline (no price, no button, no banner); v3: the server's message for the type when sent. */
function AccountLockedLine({ message, className = "" }: { message?: string | null; className?: string }) {
  return (
    <div role="note" dir="rtl" data-library-account-locked className={`flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs font-bold text-slate-700 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-300 ${className}`}>
      <Lock size={14} weight="fill" className="flex-shrink-0 text-[#C8A762]" />
      <span>{message || LIBRARY_ACCOUNT_LOCKED_AR}</span>
    </div>
  );
}

export const LIBRARY_SUBSCRIBE_HREF = "/laws/subscribe?plan=lib-annual";
export const LIBRARY_SUBSCRIBE_LABEL = "اشترك في المكتبة";

function useFounderCampaign(): Campaign | null {
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/v1/campaigns/active")
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        const fromRoute = body ? campaignFromApi(body) : null;
        // Today is read after mount (the SSR cached-date trap).
        const live = fromRoute ? activeCampaign(new Date(), [fromRoute]) : null;
        if (!cancelled) setCampaign(live);
      })
      .catch(() => {
        /* no banner */
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return campaign;
}

export function LibrarySubscribeCard({ title, onClose, className = "" }: { title?: string; onClose?: () => void; className?: string }) {
  const { locked, loading, message: lockMessage } = useLibraryAccountLocked();
  const founder = useFounderCampaign();
  // The hook reads «locked» until the server answers (the menus need that): show neither the
  // lock line nor the price before then.
  if (loading) return null;
  if (locked) return <AccountLockedLine message={lockMessage} className={className} />;
  const price = bookPriceText("lib-annual", "once", "ar");
  return (
    <section
      dir="rtl"
      aria-label={LIBRARY_SUBSCRIBE_LABEL}
      className={`relative rounded-2xl border border-[#C8A762]/40 bg-white p-5 shadow-sm dark:border-[#C8A762]/30 dark:bg-zinc-900 ${className}`}
    >
      {onClose && (
        <button type="button" onClick={onClose} aria-label="إغلاق" className="absolute left-3 top-3 rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-white/10">
          <X size={16} />
        </button>
      )}
      <div className="mb-2 flex items-center gap-2">
        <Lock size={18} weight="fill" className="text-[#C8A762]" />
        <h3 className="text-base font-black text-slate-900 dark:text-white">
          {title ?? "النص الكامل متاح لمشتركي المكتبة القانونية"}
        </h3>
      </div>
      <p className="mb-3 text-sm leading-7 text-slate-700 dark:text-zinc-300">
        اشترك في المكتبة القانونية واطّلع على النصوص كاملة: الأنظمة واللوائح، والمبادئ والأحكام القضائية، والمراجع الفقهية.
      </p>
      <p className="mb-4 text-sm font-bold text-slate-900 dark:text-white">
        {price} ر.س سنوياً
        {/* l16 (A-01): the 15 % sentence only once the platform's VAT number is saved */}
        <VatNoticeText className="mr-2 text-xs font-normal text-slate-500 dark:text-zinc-400" />
      </p>
      {founder && (
        <a
          href={founder.ctaHref}
          className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-[#C8A762]/40 bg-[#0B3D2E] px-3 py-2 text-xs text-white hover:brightness-110"
        >
          <span className="flex items-center gap-2">
            <Crown size={14} weight="fill" className="text-[#C8A762]" />
            <span className="font-bold text-[#C8A762]">{founder.badgeAr}</span>
            <span className="text-white/90">{founder.messageAr}</span>
          </span>
          <ArrowLeft size={12} weight="bold" className="shrink-0" />
        </a>
      )}
      <Link
        href={LIBRARY_SUBSCRIBE_HREF}
        className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#0B3D2E] px-5 text-sm font-black text-white hover:brightness-110 dark:bg-[#C8A762] dark:text-[#0B3D2E]"
      >
        {LIBRARY_SUBSCRIBE_LABEL}
      </Link>
    </section>
  );
}

/**
 * The note on a locked item (replaces the old static amber <span>): its own
 * message plus a real button that opens the subscribe card in a dialog.
 *
 * LIVE-10 (owner 27 Nov, batch l19): a SUBSCRIBER whose points fell below the
 * minimum (50) is not offered the subscription again — he sees the owner's
 * sentence «رصيدك أقل من ٥٠ نقطة؛ اشحن لتستمر في المكتبة» with the top-up
 * button, as PaywallModal shows it on the laws reader — here in the note's own
 * compact form, since a book repeats the note under every locked block. One
 * access read (and, when locked by points, one payments read) per page for
 * every note (useLibraryLockNoteState); the account-type lock still comes first.
 */
export function LibraryLockedNote({ message, className = "" }: { message: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const { accountLocked, accountLockMessage, pointsLock, topupHref } = useLibraryLockNoteState();
  if (accountLocked) return <AccountLockedLine message={accountLockMessage} className={className} />;
  if (pointsLock) {
    return (
      <div
        role="note"
        dir="rtl"
        data-library-locked-note-points
        className={`flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/20 bg-amber-500/[0.05] px-4 py-3 text-xs font-bold text-amber-700 dark:text-amber-400 ${className}`}
      >
        <Lock size={14} weight="fill" className="flex-shrink-0" />
        <span className="flex-1">{pointsLock.message || libraryPointsLockedMessageAr(pointsLock.minPoints)}</span>
        <Link
          href={topupHref ?? pointsLock.topupHref}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#C8A762] px-3 text-xs font-black text-white hover:brightness-110"
        >
          <Coins size={14} weight="bold" />
          {LIBRARY_TOPUP_LABEL_AR}
        </Link>
      </div>
    );
  }
  return (
    <>
      <div
        role="note"
        className={`flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/20 bg-amber-500/[0.05] px-4 py-3 text-xs font-bold text-amber-700 dark:text-amber-400 ${className}`}
      >
        <Lock size={14} weight="fill" className="flex-shrink-0" />
        <span className="flex-1">{message}</span>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex min-h-[36px] items-center rounded-lg bg-[#0B3D2E] px-3 text-xs font-black text-white hover:brightness-110 dark:bg-[#C8A762] dark:text-[#0B3D2E]"
        >
          {LIBRARY_SUBSCRIBE_LABEL}
        </button>
      </div>
      {open && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" onClick={() => setOpen(false)}>
          <div className="w-full max-w-md" onClick={(e) => e.stopPropagation()}>
            <LibrarySubscribeCard onClose={() => setOpen(false)} />
          </div>
        </div>
      )}
    </>
  );
}
