"use client";

import { FounderPlanButton } from "@/components/pricing/FounderPlanButton";
import { useFounderPlanOffers } from "@/hooks/useFounderPlanOffers";
import { useTopupOffers } from "@/hooks/useTopupOffers";
import type { FounderPlanCampaignId } from "@/lib/membership/founderCampaigns";
import { founderClientTopupLines } from "@/lib/pricing/founderPlanCards";

/** The landing pages' live parts (release 30): the button with the seats, and the point packs' offers as the settings hold them now. */
export function FounderPlanJoin({ id }: { id: FounderPlanCampaignId }) {
  const offers = useFounderPlanOffers();
  return <FounderPlanButton id={id} offer={offers ? offers[id] : null} />;
}

/** What the client founder's yearly plan brings on the two individual packs; nothing until the settings answer. */
export function FounderClientTopups({ className }: { className: string }) {
  const lines = founderClientTopupLines(useTopupOffers());
  return lines.map((line) => <li key={line} className={className}>{line}</li>);
}
