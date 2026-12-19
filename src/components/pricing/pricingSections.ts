/**
 * pricingSections.ts — the /pricing layout rules that are not prices
 * (release 30, track F; owner v9, 16 Dec 2026).
 *
 *   - OWN15-06, the lawyers' tab: a gold offers strip, right under it ONE
 *     duration switch (quarterly | half-yearly | yearly) that drives every
 *     price below, then three sections in the owner's order — «كل الخدمات /
 *     الباقات», «المكتبة القانونية», «الشحن بالنقاط» — with the top-ups apart
 *     from the subscriptions. The library passes are one payment each, so the
 *     switch picks the pass of its cycle: the lawyer bundle's own library half
 *     in that cycle (priceBook.ts libraryByCycle), never a typed id. The month
 *     (lib-m1, 1,199 — OWN16-25 keeps it) stays as the second library card.
 *   - File 10 §0 / §4: the client founder belongs to «أفراد», the company
 *     founder to «شركات». A plan's card shows while its sale is open, and
 *     while it is paused with the closed line instead of a button (review M2
 *     of track A: the company sale starts paused). The gold strip names a
 *     plan only while its sale is open, so it is gone by itself when the sale
 *     is full, ended or paused.
 *   - OWN16-15 / OWN16-08 / OWN16-28: the named library-seat card on the tabs
 *     whose account type buys `library-seats` (companies, government,
 *     associations, law firms); OWN16-15's notice on all but the firms.
 *   - The advocate offers (the founder lawyer, LAWYER30) are for a guest or an
 *     advocate: never a consultant (Article 18), never while the session loads.
 *     Owner v10 (19 Dec 2026, live note 1): an admin sees them too, to check what
 *     visitors see — display only, no buy action.
 *
 * Pure: relative imports only, so `node --test` loads it (pricingSections.test.ts).
 */
import type { AudienceTab } from "../../constants/pricing/pricing.types.ts";
import { BILLING_LABEL_AR, BILLING_LABEL_EN, bookEntry, bundleLibraryPart, formatSarAmount, offeredBillings, type BookEntry, type Cycle } from "../../lib/pricing/priceBook.ts";
import { audienceCycles, offeredCycles, shownCards, type CardPriceFields } from "../../lib/pricing/cardPrice.ts";
import { LIBRARY_TRIAL_PLAN } from "../../lib/campaigns/libraryTrialOffer.ts";
import { FOUNDER_PLAN_CARDS, founderPlanEndsLine, founderPlanSeatsLine, type FounderPlanOffer } from "../../lib/pricing/founderPlanCards.ts";
import { FOUNDER_PLAN_CAMPAIGN_IDS, type FounderPlanCampaignId } from "../../lib/membership/founderCampaigns.ts";
import {
  LIBRARY_SEATS_PAGE_BY_ENTITY,
  LIBRARY_SEAT_BUNDLE_FIRM_AR,
  LIBRARY_SEAT_BUNDLE_FIRM_EN,
  LIBRARY_SEAT_LADDER,
  LIBRARY_SEAT_LADDER_AR,
  LIBRARY_SEAT_ONLINE_MAX_POSITION,
} from "../../lib/pricing/librarySeats.ts";
import type { SeatSaleState } from "./memberPlans.ts";

// ── the lawyers' tab (OWN15-06) ─────────────────────────────────────────────

export type LawyerSection = "all" | "library" | "points";

export const LAWYER_SECTIONS: readonly { readonly id: LawyerSection; readonly ar: string; readonly en: string }[] = Object.freeze([
  Object.freeze({ id: "all" as const, ar: "كل الخدمات / الباقات", en: "All services / plans" }),
  Object.freeze({ id: "library" as const, ar: "المكتبة القانونية", en: "Legal library" }),
  Object.freeze({ id: "points" as const, ar: "الشحن بالنقاط", en: "Points top-ups" }),
]);

export function isLawyerSection(value: unknown): value is LawyerSection {
  return value === "all" || value === "library" || value === "points";
}

/** The library pass the switch shows for `cycle`: lawyer-bundle's library half in that cycle; null when it has none. */
export function libraryPassForCycle(cycle: Cycle): string | null {
  const bundle = bookEntry("lawyer-bundle");
  return bundle ? (bundleLibraryPart(bundle, cycle)?.planRef ?? null) : null;
}

/**
 * The cards a section of the lawyers' tab draws, from the family's list (the
 * lawyers' plans, with the consultant's own card when he has one) and the
 * library list:
 *   all     — the subscriptions (no top-up), then the cycle's library pass;
 *   library — the cycle's library pass, then the month;
 *   points  — the top-ups.
 */
export function lawyerSectionPlans<T extends { id: string }>(
  section: LawyerSection,
  cycle: Cycle,
  familyPlans: readonly T[],
  libraryPlans: readonly T[],
): T[] {
  const isTopup = (p: T) => p.id.startsWith("topup-");
  if (section === "points") return familyPlans.filter(isTopup);
  const passId = libraryPassForCycle(cycle);
  const pass = libraryPlans.filter((p) => p.id === passId);
  if (section === "library") return [...pass, ...libraryPlans.filter((p) => p.id === LIBRARY_TRIAL_PLAN)];
  return [...familyPlans.filter((p) => !isTopup(p)), ...pass];
}

/**
 * The switch's cycles on the lawyers' tab: the family's own cycles and, while
 * the library is open, the cycles the library passes follow (the bundle's) —
 * so an Article 18 consultant still picks a 3, 6 or 12-month pass.
 */
export function lawyerSwitchCycles(familyPlans: readonly { id: string }[], libraryOpen: boolean): Cycle[] {
  return offeredCycles("lawyers", libraryOpen ? [...familyPlans, { id: "lawyer-bundle" }] : familyPlans);
}

/**
 * The cycle the switch opens on before the visitor picks one: the first of
 * `cycles` that sells a subscription of the family (quarterly for an advocate;
 * yearly for the Article 18 consultant, whose plan is yearly only), else the
 * first cycle.
 */
export function lawyerDefaultCycle(familyPlans: readonly { id: string }[], cycles: readonly Cycle[]): Cycle {
  const own = familyPlans.filter((p) => !p.id.startsWith("topup-")).map((p) => bookEntry(p.id)).filter((e): e is BookEntry => e !== undefined);
  const sells = (c: Cycle) => own.some((e) => (offeredBillings(e) as readonly string[]).includes(c));
  return cycles.find(sells) ?? cycles[0] ?? "yearly";
}

/** Under the cards: «X» is not sold in this cycle — pick the one that sells it. null when the book does not know it. */
export function hiddenByCycleNote(card: { id: string; name: string }, lang: "ar" | "en"): string | null {
  const entry = bookEntry(card.id);
  if (!entry) return null;
  const sold = new Set<string>(offeredBillings(entry));
  const cycles = audienceCycles("lawyers").filter((c) => sold.has(c));
  if (cycles.length === 0) return null;
  if (lang === "en") return `«${card.name}» is not sold for this term: pick ${cycles.map((c) => `«${BILLING_LABEL_EN[c]}»`).join(" or ")} to see it.`;
  return `«${card.name}» لا يُباع بهذه المدة: اختر ${cycles.map((c) => `«${BILLING_LABEL_AR[c]}»`).join(" أو ")} لعرضه.`;
}

/** The cards `cycle` hides (sold in other cycles only): named under the cards, never silently dropped. */
export function plansHiddenByCycle<T extends CardPriceFields & { comingSoon?: boolean }>(
  cards: readonly T[],
  cycle: Cycle,
  lang: "ar" | "en",
): T[] {
  const shown = new Set(shownCards(cards, cycle, lang).map((c) => c.id));
  return cards.filter((c) => !shown.has(c.id));
}

// ── the client / company founder plans (file 10 §0, §4) ─────────────────────

/**
 * The first instant after the sale's last day (`endsOn`, included, a Riyadh
 * calendar day; Riyadh keeps +03:00 all year), or null. Review L4: a page left
 * open drops the card and the strip line at that instant, without a reload.
 */
export function founderSaleEndMs(endsOn: string | null | undefined): number | null {
  if (typeof endsOn !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(endsOn)) return null;
  const start = Date.parse(`${endsOn}T00:00:00+03:00`);
  return Number.isFinite(start) ? start + 86_400_000 : null;
}

const saleDayOver = (offer: FounderPlanOffer | null, nowMs: number | undefined): boolean => {
  const end = founderSaleEndMs(offer?.endsOn);
  return nowMs !== undefined && end !== null && nowMs >= end;
};

/** The card: open, or paused (its button is then the closed line). Nothing while loading or once the sale is over (also by the clock). */
export function founderPlanCardShown(offer: FounderPlanOffer | null, nowMs?: number): boolean {
  return (offer?.state === "open" || offer?.state === "paused") && !saleDayOver(offer, nowMs);
}

/** The gold strip names the plan only while its sale is open (and its last day has not passed). */
export function founderPlanInStrip(offer: FounderPlanOffer | null, nowMs?: number): boolean {
  return offer?.state === "open" && !saleDayOver(offer, nowMs);
}

/** The card's anchor on /pricing (the gold strip links to it). */
export function founderPlanAnchor(id: FounderPlanCampaignId): string {
  return `founder-${id}`;
}

/** Where checkout's «العودة» goes from the card: the plan's own /pricing tab. */
export function founderPlanReturnTo(id: FounderPlanCampaignId): string {
  return `/pricing?audience=${FOUNDER_PLAN_CARDS[id].audience}`;
}

/** The plan's line in the gold strip while its sale is open: its name, the server's seats left and last day, a link to its card. */
export function founderPlanStripLine(
  id: FounderPlanCampaignId,
  offer: FounderPlanOffer | null,
  nowMs?: number,
): { title: string; detail: string; href: string } | null {
  if (!founderPlanInStrip(offer, nowMs)) return null;
  const detail = [founderPlanSeatsLine(offer), founderPlanEndsLine(offer)].filter((l): l is string => l !== null).join(" · ");
  return { title: FOUNDER_PLAN_CARDS[id].titleAr, detail, href: `#${founderPlanAnchor(id)}` };
}

/** The founder plan a tab carries (FOUNDER_PLAN_CARDS[id].audience), or null. */
export function founderPlanForAudience(audience: AudienceTab): FounderPlanCampaignId | null {
  return FOUNDER_PLAN_CAMPAIGN_IDS.find((id) => FOUNDER_PLAN_CARDS[id].audience === audience) ?? null;
}

// ── the advocate offers: the founder lawyer and LAWYER30 ────────────────────

/**
 * A guest or an advocate (an unknown practice kind is a lawyer's account;
 * checkout decides again). Owner v10, 19 Dec 2026: an admin as well, for
 * display only — the lines are links, and the places they open refuse an
 * account that is not a lawyer (founderCta «lawyers_only», lawsOfferAudience
 * "ineligible").
 */
export function advocateOffersShown(s: {
  loading: boolean;
  isLoggedIn: boolean;
  userType: string | null | undefined;
  practiceKind: string | null | undefined;
}): boolean {
  if (s.loading) return false;
  if (!s.isLoggedIn || s.userType === "admin") return true;
  return s.userType === "lawyer" && s.practiceKind !== "consultant";
}

// ── the named library seats (OWN16-15, OWN16-08, OWN16-28) ──────────────────

/** Tab → the account type whose seat page it links (librarySeats.ts LIBRARY_SEATS_PAGE_BY_ENTITY keys). */
const SEAT_ENTITY_BY_AUDIENCE: Readonly<Partial<Record<AudienceTab, string>>> = Object.freeze({
  companies: "business",
  government: "government",
  ngo: "ngo",
  firms: "firm",
});

/**
 * Companies, government bodies, associations and law firms (on both firm
 * sections: the /plans firm library card links to this card's anchor).
 */
export function librarySeatCardShown(audience: AudienceTab): boolean {
  return Object.hasOwn(SEAT_ENTITY_BY_AUDIENCE, audience);
}

/** OWN16-15: «for a lawyer or a legal department» — the entities that are not law firms. */
export function librarySeatNoticeShown(audience: AudienceTab): boolean {
  return librarySeatCardShown(audience) && audience !== "firms";
}

/** The «مقاعد المكتبة» page of the tab's account type, or null. */
export function librarySeatsPageForAudience(audience: AudienceTab): string | null {
  const entity = SEAT_ENTITY_BY_AUDIENCE[audience];
  return entity && Object.hasOwn(LIBRARY_SEATS_PAGE_BY_ENTITY, entity) ? LIBRARY_SEATS_PAGE_BY_ENTITY[entity] : null;
}

const SEAT_LADDER_EN: readonly string[] = Object.freeze([
  ...LIBRARY_SEAT_LADDER.map(
    (s) => `${s.from === s.to ? `Seat ${s.from}` : `Seats ${s.from}–${s.to}`}: SAR ${formatSarAmount(s.sar, "en")} per seat a year`,
  ),
  `More than ${LIBRARY_SEAT_ONLINE_MAX_POSITION} seats: a quote from sales`,
]);

/**
 * The prices the seat card prints (owner v10, 19 Dec 2026 — rows 3.1 / 3.2).
 * The firms tab: a firm the server says is on a running bundle reads its own
 * price (1,990 a seat) and never the ladder; a guest or any other firm reads
 * both facts. The other tabs read the ladder, as before.
 */
export function librarySeatPriceBlock(
  audience: AudienceTab,
  bundleFirm: boolean,
  isAr: boolean,
): { bundleLine: string | null; ladderTitle: string | null; ladder: readonly string[] } {
  const ladder = isAr ? LIBRARY_SEAT_LADDER_AR : SEAT_LADDER_EN;
  if (audience !== "firms") return { bundleLine: null, ladderTitle: null, ladder };
  const bundleLine = isAr ? LIBRARY_SEAT_BUNDLE_FIRM_AR : LIBRARY_SEAT_BUNDLE_FIRM_EN;
  if (bundleFirm) return { bundleLine, ladderTitle: null, ladder: [] };
  return { bundleLine, ladderTitle: isAr ? "المكتب غير المشترك في هذه الباقة:" : "A law firm without this bundle:", ladder };
}

// ── review L2 / L3 (18 Dec 2026): requests while payment is paused; the seat sale ──

/**
 * What a signed-in click files while online payment is paused (owner ٢٤٦): a
 * library pass goes out as a LIBRARY request in any section (approved by
 * approveLibraryRequest, not as a tier); a firm bundle or extra named seats
 * file nothing — an approval could grant the office tier but no named seat —
 * and the page shows the paused line only.
 */
export function pausedRequestKind(planId: string, libraryMode: boolean): "plan" | "library" | "none" {
  const entry = bookEntry(planId);
  if (entry && ((entry.namedLibrarySeats ?? 0) > 0 || entry.kind === "seats")) return "none";
  return libraryMode || entry?.kind === "library" ? "library" : "plan";
}

/** GET /api/v1/library-seats (status, body) → true only when the server says the firm is on a running bundle. */
export function bundleFirmFromReply(status: number | null, body: unknown): boolean {
  return status === 200 && (body as { seatRate?: unknown } | null)?.seatRate === "firm_bundle";
}

/** GET /api/v1/library-seats (status, body) → the seat sale state; no answer → "unavailable". */
export function seatSaleFromReply(status: number | null, body: unknown): SeatSaleState {
  if (status === 200) return (body as { canBuy?: unknown } | null)?.canBuy === false ? "owner-only" : "open";
  if (status === 403) return "not-manager";
  if (status === 401) return "unknown";
  return "unavailable";
}
