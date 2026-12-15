"use client";

import { useSyncExternalStore } from "react";
import { NOTICE_DISMISS_KEY_PREFIX } from "@/lib/founder/founderNotice";
import { FOUNDER_STEP_KEY } from "@/lib/campaigns/campaignLadderView";
import Link from "next/link";
import { BookOpen, CaretLeft, CheckCircle, Gift, Info } from "@phosphor-icons/react";
import { ladderView, visibleLadderItems, type LadderItem, type LadderReply } from "@/lib/campaigns/campaignLadderView";
import { useCampaignLadder } from "./useCampaignLadder";

/**
 * The staged offers (owner package v3, N-07 / priority #19): the lawyer's
 * campaign ladder as ONE card — the current step (its line, small print and
 * its one action), a later offer open to him right now as a secondary line
 * with its link, active / used steps as compact lines, and the plain library
 * link when nothing is current and no library is open. Every decision and
 * every word is the route's (campaignLadder.ts, laid out by campaignLadderView.ts's ladderView); loading, a failed read and
 * an account the ladder is not for render nothing.
 *
 *   dashboard — /dashboard/lawyer, `reply` read by the page (which also
 *               de-duplicates the founder cards with it);
 *   offers    — «العروض» (StagedOffersSection): the steps that ARE offers
 *               rows are left to OffersList below it.
 */

function ItemRow({ item }: { item: LadderItem }) {
  const { step } = item;
  if (item.kind === "current") {
    return (
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-[#C8A762]/20 dark:bg-[#C8A762]/15">
          <Gift size={18} weight="fill" className="text-[#C8A762]" aria-hidden />
        </div>
        <div className="min-w-[220px] flex-1 space-y-1">
          <p className="text-[13px] font-bold text-[#0B3D2E] dark:text-white">{step.title}</p>
          {step.text && <p className="text-[12px] leading-relaxed text-slate-700 dark:text-zinc-300">{step.text}</p>}
          {step.note && <p className="text-[11px] leading-relaxed text-slate-500 dark:text-zinc-400">{step.note}</p>}
        </div>
        {step.cta && (
          <Link
            href={step.cta.href}
            className="flex flex-shrink-0 items-center gap-1 self-center rounded-xl bg-[#C8A762] px-3 py-2 text-[12px] font-bold text-[#0B3D2E] hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B3D2E] dark:focus-visible:ring-white"
          >
            {step.cta.label} <CaretLeft size={11} aria-hidden />
          </Link>
        )}
      </div>
    );
  }
  if (item.kind === "secondary") {
    return (
      <div className="flex flex-wrap items-center gap-2 border-t border-[#C8A762]/20 pt-2">
        <p className="min-w-[200px] flex-1 text-[12px] text-slate-700 dark:text-zinc-300">{step.line}</p>
        {step.cta && (
          <Link href={step.cta.href} className="flex flex-shrink-0 items-center gap-1 text-[12px] font-bold text-[#C8A762] hover:underline">
            {step.cta.label} <CaretLeft size={11} aria-hidden />
          </Link>
        )}
      </div>
    );
  }
  const Icon = step.state === "active" ? CheckCircle : Info;
  return (
    <p className="flex items-start gap-2 text-[12px] leading-relaxed text-slate-600 dark:text-zinc-400">
      <Icon size={14} weight="fill" className="mt-0.5 flex-shrink-0 text-[#C8A762]" aria-hidden />
      {step.line}
    </p>
  );
}

function watchDismissal(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener("founder-dismissed", notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener("founder-dismissed", notify);
  };
}

function liveDismissed() {
  try { return localStorage.getItem(NOTICE_DISMISS_KEY_PREFIX + "live") === "1"; }
  catch { return false; }
}

export default function StagedOffersCard({
  reply,
  variant = "dashboard",
}: {
  /** useCampaignLadder's answer: undefined loading, null none / failed. */
  reply: LadderReply | null | undefined;
  variant?: "dashboard" | "offers";
}) {
  const dismissed = useSyncExternalStore(watchDismissal, liveDismissed, () => false);
  const visible = variant === "dashboard" && dismissed && reply?.applies
    ? { ...reply, steps: reply.steps.filter(step => step.key !== FOUNDER_STEP_KEY || step.state === "active") }
    : reply;
  const view = ladderView(visible);
  if (!view || (visible !== reply && visible?.applies && !visible.steps.length)) return null;
  const items = visibleLadderItems(view, variant);
  if (items.length === 0 && !view.fallback) return null;
  return (
    <section
      aria-label="عروضك"
      dir="rtl"
      className="space-y-3 rounded-2xl border border-[#C8A762]/40 bg-[#C8A762]/[0.07] p-4 dark:border-[#C8A762]/25 dark:bg-[#C8A762]/[0.06]"
    >
      {items.map((item) => (
        <ItemRow key={item.step.key} item={item} />
      ))}
      {view.fallback && (
        <Link href={view.fallback.href} className="flex items-center gap-1.5 text-[12px] font-bold text-[#0B3D2E] hover:underline dark:text-[#C8A762]">
          <BookOpen size={14} weight="duotone" aria-hidden /> {view.fallback.label} <CaretLeft size={11} aria-hidden />
        </Link>
      )}
    </section>
  );
}

/** «العروض»: the same card for a lawyer account, above OffersList (nothing for other accounts). */
export function StagedOffersSection() {
  const reply = useCampaignLadder(true);
  return <StagedOffersCard reply={reply} variant="offers" />;
}
