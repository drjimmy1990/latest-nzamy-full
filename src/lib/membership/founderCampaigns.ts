/**
 * founderCampaigns.ts — release 30 track A (owner v9, 16 Dec 2026, file 10
 * §2–3): the CLIENT and the COMPANY founder campaigns beside the lawyer's
 * (founderPlan.ts, campaign `founder-2026`, unchanged).
 *
 * Each is one price-book plan (priceBook.isFounderPlan) sold for a year with
 * one seat of its own campaign. The seat count, the window and the pause are
 * per campaign, in platform_settings, and enforced by the database
 * (20270119_10: founder_reserve_seat / founder_activate). Nothing here decides
 * a sale or a grant: it names the campaigns and reads founder_plan_seats().
 *
 * Pure: no server import, so `node --test` and the browser load it.
 */

export type FounderPlanCampaignId = "client-founder-2026" | "business-founder-2026";

export interface FounderPlanCampaign {
  /** founder_seats.campaign_id — and the price-book id of the plan it sells. */
  readonly id: FounderPlanCampaignId;
  /** platform_settings key: {starts_on, ends_on, capacity, sale_paused}. */
  readonly settingKey: string;
  /** The one profiles.user_type it is sold to. */
  readonly buyer: "individual" | "corporate";
  /** The badge while the membership runs. */
  readonly statusAr: string;
  readonly statusEn: string;
  /** Its landing page. */
  readonly path: string;
  /**
   * Does the 15 % on a point pack come together with the pack's bonus points?
   * Owner v10 (19 Dec 2026, R30 Q6): yes for the company founder. Otherwise
   * the platform's founder_bonus_rule decides, as for the advocate founder.
   */
  readonly topupDiscountKeepsBonus: boolean;
}

export const FOUNDER_PLAN_CAMPAIGNS: Readonly<Record<FounderPlanCampaignId, FounderPlanCampaign>> = Object.freeze({
  "client-founder-2026": Object.freeze({
    id: "client-founder-2026",
    settingKey: "founder_client_campaign",
    buyer: "individual",
    statusAr: "عميل مؤسس",
    statusEn: "Founding client",
    path: "/founder/client",
    topupDiscountKeepsBonus: false,
  }),
  "business-founder-2026": Object.freeze({
    id: "business-founder-2026",
    settingKey: "founder_business_campaign",
    buyer: "corporate",
    statusAr: "شركة مؤسسة",
    statusEn: "Founding company",
    path: "/founder/business",
    topupDiscountKeepsBonus: true,
  }),
});

export const FOUNDER_PLAN_CAMPAIGN_IDS: readonly FounderPlanCampaignId[] = Object.freeze([
  "client-founder-2026",
  "business-founder-2026",
]);

export function isFounderPlanCampaignId(value: unknown): value is FounderPlanCampaignId {
  return typeof value === "string" && Object.hasOwn(FOUNDER_PLAN_CAMPAIGNS, value);
}

/** «عميل مؤسس» / «شركة مؤسسة» for an order of one of the two plans; null for any other item. */
export function founderPlanStatusAr(itemId: unknown): string | null {
  return isFounderPlanCampaignId(itemId) ? FOUNDER_PLAN_CAMPAIGNS[itemId].statusAr : null;
}

/**
 * Days after the paid year in which a renewal keeps the status and the 15 %
 * (owner v9 file 10 §2: «خلال مهلة التجديد»). The platform had no grace period
 * for plans; 7 days is the same number founder_grace_days() returns in SQL
 * (founderPlansSql.test.ts holds the two equal).
 */
export const FOUNDER_PLAN_GRACE_DAYS = 7;

/**
 * Does this seat carry the founder status at `now`? An active seat of one of
 * the two campaigns, until its paid year ends plus the grace. A seat with no
 * readable end gives nothing: never a lifetime status.
 */
export function founderPlanSeatRuns(
  seat: { campaign_id?: unknown; status?: unknown; ends_at?: unknown } | null | undefined,
  now: Date,
): boolean {
  if (!seat || seat.status !== "active" || !isFounderPlanCampaignId(seat.campaign_id)) return false;
  const ends = typeof seat.ends_at === "string" ? Date.parse(seat.ends_at) : Number.NaN;
  return Number.isFinite(ends) && now.getTime() < ends + FOUNDER_PLAN_GRACE_DAYS * 86_400_000;
}

/** The sale state of one campaign, decided by the database on its own clock. */
export type FounderPlanState = "closed" | "pre" | "open" | "paused" | "full" | "ended";
const STATES: readonly string[] = ["closed", "pre", "open", "paused", "full", "ended"];

/** One row of founder_plan_seats(). */
export interface FounderPlanSeats {
  readonly campaignId: FounderPlanCampaignId;
  readonly state: FounderPlanState;
  readonly capacity: number;
  readonly active: number;
  readonly reserved: number;
  readonly seatsLeft: number;
  /** Demo accounts' seats: never counted in the capacity. */
  readonly testSeats: number;
  /** Seats whose yearly plan was not renewed: the status ended, the seat stays taken. */
  readonly lapsed: number;
  /** Seats given by the super admin without a payment. */
  readonly manual: number;
  readonly startsOn: string | null;
  readonly endsOn: string | null;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const count = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : 0);
const day = (v: unknown): string | null => (typeof v === "string" && DAY_RE.test(v) ? v : null);

/**
 * founder_plan_seats() → one entry per campaign. A campaign the answer does not
 * name, or names in a shape we do not know, is closed with no seat: a seat is
 * never shown or sold on a guess.
 */
export function founderPlanSeatsFromRpc(data: unknown): Record<FounderPlanCampaignId, FounderPlanSeats> {
  const rows = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
  const of = (id: FounderPlanCampaignId): FounderPlanSeats => {
    const r = rows.find((x) => x && typeof x === "object" && x.campaign_id === id) ?? {};
    const capacity = count(r.capacity);
    const left = Math.min(count(r.seats_left), capacity);
    const state = typeof r.state === "string" && STATES.includes(r.state) ? (r.state as FounderPlanState) : "closed";
    return Object.freeze({
      campaignId: id,
      state: state === "open" && left <= 0 ? "full" : state,
      capacity,
      active: count(r.active),
      reserved: count(r.reserved),
      seatsLeft: left,
      testSeats: count(r.test_seats),
      lapsed: count(r.lapsed),
      manual: count(r.manual),
      startsOn: day(r.starts_on),
      endsOn: day(r.ends_on),
    });
  };
  return { "client-founder-2026": of("client-founder-2026"), "business-founder-2026": of("business-founder-2026") };
}
