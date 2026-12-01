"use client";

import { FOUNDER_WINDOW_LINE_AR } from "@/lib/campaigns/lawsOfferV4";
import { useFounderWindow } from "./FounderWindowProvider";

/**
 * Under the join button. l21 (owner v4.5, «07_استقاء…» §2 item ١ and «03_…»
 * §1 item ٢): no dates on /founder any more («17 ديسمبر» / «31 مارس 2027»
 * removed) — the line ties the offer to the seat cap instead. The live
 * countdown above (HeroMeter) still counts to the server's real end, so the
 * page never hides when the sale closes.
 */
export function WindowLine({ className }: { className?: string }) {
  const { read } = useFounderWindow();
  // No campaign configured: no window to describe (the button says so).
  if (read?.kind === "unconfigured") return null;
  return <p className={className}>{FOUNDER_WINDOW_LINE_AR}</p>;
}
