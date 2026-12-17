"use client";

import { FounderPlanButton } from "@/components/pricing/FounderPlanButton";
import { useFounderPlanOffers } from "@/hooks/useFounderPlanOffers";
import { useTopupOffers } from "@/hooks/useTopupOffers";
import { useVatRegistered } from "@/hooks/useVatRegistered";
import type { FounderPlanCampaignId } from "@/lib/membership/founderCampaigns";
import { founderClientTopupLines, founderPlanPriceRows } from "@/lib/pricing/founderPlanCards";

/** Review L5: the price card's VAT and total rows, from the same VAT setting checkout reads. */
export function FounderPlanPriceRows({ id }: { id: FounderPlanCampaignId }) {
  return (
    <>
      {founderPlanPriceRows(id, useVatRegistered()).map(([label, value]) => (
        <tr key={label} className="border-b border-dashed border-[#D9E1DB] last:border-0 dark:border-white/10">
          <td className="py-2">{label}</td>
          <td className="py-2 text-left font-bold">{value}</td>
        </tr>
      ))}
    </>
  );
}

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
