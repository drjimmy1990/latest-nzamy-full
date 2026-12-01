"use client";

/**
 * <LibraryCounter variant="laws-offer" | "laws" | "founder" /> — the
 * reliability band of owner file 04 §1 ج (package v4.5, 1 Dec 2026; TC-20).
 *
 *   laws-offer  «انضم إلى {N} محامٍ ومكتبٍ في مكتبة نظامي القانونية»
 *               (the hero and above the activation form; integration mounts it).
 *   laws        the same sentence plus a quiet call to act — «فعّل شهرك
 *               المجاني بكوبون LAWYER30» only while that campaign is live,
 *               else the library plans. Shown to visitors and non-subscribers
 *               ONLY: hidden while the viewer's access is unknown and for
 *               anyone with the full library (a running library grant, which
 *               every founder member holds, or an admin) —
 *               GET /api/v1/library/access via useLibraryFullAccess.
 *   founder     the founder count against the seat capacity; never a word
 *               about LAWYER30 (file 07: no LAWYER30 inside /founder).
 *
 * The number is the server's (GET /api/v1/public/library-counter). While it
 * loads, or when the route has no number, the band renders nothing — never a
 * typed number. No `text-gray-100/200` (dark-mode surfaces in globals.css).
 */

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { UsersThree } from "@phosphor-icons/react";
import {
  LIBRARY_COUNTER_ENDPOINT,
  founderCounterSentenceAr,
  lawsCounterCta,
  libraryCounterSentenceAr,
  parseLibraryCounter,
  type LibraryCounterReply,
} from "@/lib/marketing/libraryCounter";
import { useLibraryFullAccess } from "@/lib/library/useLibraryFullAccess";
import { useUser } from "@/hooks/useUser";
import { LIBRARY_TRIAL_ENDPOINT, libraryTrialFromApi } from "@/lib/campaigns/libraryTrialOffer";

export type LibraryCounterVariant = "laws-offer" | "laws" | "founder";

interface Props {
  variant: LibraryCounterVariant;
  /** "onDark" on a dark hero (light text); "auto" follows the site theme (default). */
  tone?: "auto" | "onDark";
  className?: string;
}

function useCounter(): LibraryCounterReply | null {
  const [reply, setReply] = useState<LibraryCounterReply | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(LIBRARY_COUNTER_ENDPOINT, { headers: { Accept: "application/json" } })
      .then(async (res) => (res.ok ? parseLibraryCounter(await res.json().catch(() => null)) : null))
      .catch(() => null)
      .then((r) => {
        if (alive) setReply(r);
      });
    return () => {
      alive = false;
    };
  }, []);
  return reply;
}

function useLawyer30Live(enabled: boolean): { live: boolean; code: string | null } {
  const [state, setState] = useState<{ live: boolean; code: string | null }>({ live: false, code: null });
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    fetch(LIBRARY_TRIAL_ENDPOINT, { headers: { Accept: "application/json" } })
      .then(async (res) => (res.ok ? libraryTrialFromApi(await res.json().catch(() => null)) : null))
      .catch(() => null)
      .then((r) => {
        if (!alive || !r?.campaign) return;
        setState({ live: r.campaign.state === "live", code: r.campaign.couponCode });
      });
    return () => {
      alive = false;
    };
  }, [enabled]);
  return state;
}

function Band({ tone, className, children }: { tone: "auto" | "onDark"; className?: string; children: ReactNode }) {
  const look =
    tone === "onDark"
      ? "border-white/15 bg-white/[0.06] text-[#E6CD8E]"
      : "border-[#0B3D2E]/15 bg-[#0B3D2E]/[0.04] text-[#0B3D2E] dark:border-[#C8A762]/20 dark:bg-[#0B3D2E]/30 dark:text-[#E6CD8E]";
  return (
    <div
      dir="rtl"
      data-library-counter=""
      className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border px-4 py-2.5 text-sm ${look} ${className ?? ""}`}
    >
      <UsersThree size={18} weight="duotone" aria-hidden className="shrink-0" />
      {children}
    </div>
  );
}

function LawsBand({ reply, tone, className }: { reply: LibraryCounterReply | null; tone: "auto" | "onDark"; className?: string }) {
  const access = useLibraryFullAccess();
  const show = !access.loading && !access.hasFullAccess;
  const lawyer30 = useLawyer30Live(show);
  const user = useUser();
  if (!show || !reply?.library) return null;
  const sentence = libraryCounterSentenceAr(reply.library.count);
  if (!sentence) return null;
  // l21 fixer (review L9): the LAWYER30 call to a visitor or a lawyer only
  const cta = lawsCounterCta(lawyer30.live, lawyer30.code, user.loading ? null : { signedIn: user.isLoggedIn, userType: user.userType ?? null });
  return (
    <Band tone={tone} className={className}>
      <span className="font-semibold">{sentence}</span>
      <Link href={cta.href} className="font-bold underline decoration-[#C8A762] underline-offset-4 hover:opacity-80">
        {cta.text}
      </Link>
    </Band>
  );
}

export default function LibraryCounter({ variant, tone = "auto", className }: Props) {
  const reply = useCounter();
  if (variant === "laws") return <LawsBand reply={reply} tone={tone} className={className} />;
  if (variant === "founder") {
    if (!reply?.founder) return null;
    const sentence = founderCounterSentenceAr(reply.founder.count, reply.founder.cap);
    if (!sentence) return null;
    return (
      <Band tone={tone} className={className}>
        <span className="font-semibold">{sentence}</span>
      </Band>
    );
  }
  if (!reply?.library) return null;
  const sentence = libraryCounterSentenceAr(reply.library.count);
  if (!sentence) return null;
  return (
    <Band tone={tone} className={className}>
      <span className="font-semibold">{sentence}</span>
    </Band>
  );
}
