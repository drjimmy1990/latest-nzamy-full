"use client";

import { useEffect, useState } from "react";
import type { LibraryTrialRead } from "@/components/marketing/useLibraryTrial";
import { LIBRARY_TRIAL_COUPON } from "@/lib/campaigns/libraryTrialOffer";
import { quote } from "@/lib/payments/catalog";
import { FOUNDER_PLAN_ID } from "@/lib/membership/founderPlan";
import { readFounderWindow } from "@/lib/founder/founderWindow";
import { FOUNDER_CARD_TITLE, founderEndsLine, founderOfferFromApi, founderPriceLine } from "@/lib/pricing/founderCard";
import { offerEndsLineAr } from "@/lib/offers/offerRules";

/** One advocate offer line: LAWYER30 or the founder lawyer membership, until `expires` (this browser's clock). */
export interface AdvocateOfferLine {
  key: "lawyer30" | "founder";
  title: string;
  detail: string;
  expires: number;
}

/**
 * The advocate offers the plans step (PlansOfferStrip) and /pricing's gold
 * strip both show (release 30, track F; owner v9, 16 Dec 2026, OWN15-06):
 *
 *   - LAWYER30 while its campaign is live (useLibraryTrial: the server's
 *     window and clock offset);
 *   - the founder lawyer membership while GET /api/v1/campaigns/active says
 *     open and its window runs on the SERVER clock (readFounderWindow).
 *
 * Each line goes by itself at its end (a timer on the server's remaining
 * time). A failed or late read shows nothing — never a guess. Whether the
 * viewer may buy is checkout's decision. `enabled` false: no read at all.
 */
export function useAdvocateOffers(trial: LibraryTrialRead, isAr: boolean, enabled = true): AdvocateOfferLine[] {
  const [founder, setFounder] = useState<{ end: string; expires: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    const ctrl = new AbortController();
    const timeout = window.setTimeout(() => ctrl.abort(), 8000);
    void fetch("/api/v1/campaigns/active", { signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) return;
        const body = await res.json();
        const offer = founderOfferFromApi(body);
        const w = readFounderWindow(body, { date: res.headers.get("date"), age: res.headers.get("age") });
        if (ctrl.signal.aborted || offer.state !== "open" || w.kind !== "window" || w.source !== "api" || w.state !== "live") return;
        const end = founderEndsLine(offer.endsOn);
        if (end && w.serverNowMs >= w.startsAtMs && w.serverNowMs < w.endsAtMs) {
          setFounder({ end: isAr ? end : `Last day: ${offer.endsOn}`, expires: Date.now() + (w.endsAtMs - w.serverNowMs) });
        }
      })
      .catch(() => undefined)
      .finally(() => window.clearTimeout(timeout));
    return () => { ctrl.abort(); window.clearTimeout(timeout); };
  }, [isAr, enabled]);

  const c = trial.campaign;
  const library = enabled && c && c !== "loading" && c.state === "live" && c.couponCode === LIBRARY_TRIAL_COUPON ? c : null;
  const trialEnd = library ? Date.parse(library.endsAt) - trial.offsetMs : 0;
  const founderEnd = enabled ? founder?.expires ?? 0 : 0;
  useEffect(() => {
    const next = Math.min(...[trialEnd, founderEnd].filter((t) => t > now));
    if (!Number.isFinite(next)) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(2_147_483_647, Math.max(1, next - Date.now())));
    return () => window.clearTimeout(timer);
  }, [trialEnd, founderEnd, now]);

  const lines: AdvocateOfferLine[] = [];
  if (library && trialEnd > now) {
    lines.push({
      key: "lawyer30",
      title: isAr ? `المكتبة مجاناً لمدة ${library.trialDays} يوماً بكود LAWYER30` : `Free library access for ${library.trialDays} days with LAWYER30`,
      detail: isAr ? ["بعد اعتماد الترخيص", offerEndsLineAr(library.endsAt)].filter(Boolean).join(" · ") : `After licence approval · Ends ${new Date(Date.parse(library.endsAt) - 1).toLocaleDateString("en-GB", { timeZone: "Asia/Riyadh" })}`,
      expires: trialEnd,
    });
  }
  const q = quote(FOUNDER_PLAN_ID, "once");
  const price = isAr ? founderPriceLine() : q.ok ? `SAR ${(q.totalHalalas / 100).toFixed(2)} total` : null;
  if (founder && founderEnd > now && price) {
    lines.push({
      key: "founder",
      title: isAr ? FOUNDER_CARD_TITLE : "Founding lawyer membership",
      detail: isAr ? `${price} · ${founder.end} · حتى نفاد المقاعد` : `${price} · ${founder.end} · Subject to seat availability`,
      expires: founderEnd,
    });
  }
  return lines;
}
