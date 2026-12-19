/**
 * consultantLibraryCard.ts — the library passes of the independent legal
 * consultant on /pricing's «مقدمو الخدمات» tab (owner v10, 19 Dec 2026, live
 * note 3). He buys the same passes as a lawyer, at the same prices (owner v9,
 * OWN16-26), but the tab that carries his own plan never said so.
 *
 *   - The passes are the consultant's library card of the plans step
 *     (PLANS_CONFIG), and each price is that step's own (optionPrice: the
 *     price book, and a launch price only from the server's map). No id, order
 *     or price is typed here.
 *   - Who sees it (consultantLibraryView): a guest, with links to the
 *     consultant's sign-up; an admin or an account with no type yet, the
 *     prices alone; a `provider` account (notary, arbitrator, government agent) never —
 *     the library's checkout refuses it (libraryPurchaseEligibility.ts).
 *     A signed-in consultant is a lawyer account: he is on «محامون», where
 *     the library section already sells him the passes.
 *
 * Pure: relative imports only, so `node --test` loads it.
 */
import type { AudienceTab } from "../../constants/pricing/pricing.types.ts";
import type { LaunchPriceMap } from "./cardPrice.ts";
import { optionLabel, optionPrice, plansCard } from "./plansStep.ts";

export interface ConsultantLibraryPass {
  readonly id: string;
  readonly label: string;
  readonly price: string;
  /** The listed price, struck through while the server runs a launch price. */
  readonly original: string | null;
}

/** The passes on sale to him now; a pass the book stops selling drops out by itself. */
export function consultantLibraryPasses(launch: LaunchPriceMap | null, lang: "ar" | "en"): ConsultantLibraryPass[] {
  return (plansCard("consultant", "library")?.options ?? []).flatMap((option) => {
    const price = optionPrice(option, launch, lang);
    return price ? [{ id: option.itemId, label: optionLabel(option, lang), ...price }] : [];
  });
}

/** The consultant's sign-up with that pass chosen on its plans step (choiceFromEntry). */
export function consultantLibraryRegisterHref(passId: string): string {
  return `/register/provider?type=consultant&plan=${encodeURIComponent(passId)}`;
}

export type ConsultantLibraryView = "hidden" | "guest" | "display";

export function consultantLibraryView(s: {
  audience: AudienceTab;
  loading: boolean;
  isLoggedIn: boolean;
  userType: string | null | undefined;
  libraryLocked: boolean;
}): ConsultantLibraryView {
  if (s.audience !== "providers" || s.loading) return "hidden";
  if (!s.isLoggedIn) return "guest";
  return (s.userType === "admin" || !s.userType) && !s.libraryLocked ? "display" : "hidden";
}
