"use client";

import { PulseCard } from "@/components/marketing/PulseCard";
import { founderPulseText } from "@/lib/campaigns/lawsOfferV4";
import { countPhraseAr } from "@/lib/services/arabicCount";
import { useFounderWindow } from "./FounderWindowProvider";

/**
 * The /founder pulse popup (owner F4). The card and every timing rule are
 * shared with /laws-offer (PulseCard + pulseRules.ts: hidden at once while
 * the visitor scrolls, back after 2.5 s still, never over the join card,
 * never on a phone). This wrapper only says whether the offer is active and
 * what to say. l21 (owner v4.5, «07_استقاء…» §2–§3): no date and no «لمدة
 * شهر فقط» — «لفترة محدودة وحتى اكتمال ١٬٠٩٦ مقعداً».
 */

const SEATS = { zero: null, one: "مقعد واحد", two: "مقعدان", few: "مقاعد", many: "مقعدًا", hundreds: "مقعد" };

export function PulsePopup({ joinId }: { joinId: string }) {
  const { view, seats: shown } = useFounderWindow();
  const offerActive =
    (view.phase === "pre" || view.phase === "opening" || view.phase === "live") && view.seatsLeft !== 0;
  // l23 (owner س٢٥): the same «المقاعد المتبقية» as the hero meter (the founder counter); no number without it
  const seats = shown === null ? null : countPhraseAr(shown.left, SEATS);
  const text = founderPulseText(seats, view.phase === "pre" || view.phase === "opening");

  return (
    <PulseCard
      targetId={joinId}
      offerActive={offerActive}
      title="الحق قبل فوات الأوان"
      text={text}
      cta="احجز مقعدك الآن"
      analyticsEvent="reserve_seat_click"
    />
  );
}
