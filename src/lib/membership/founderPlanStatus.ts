/**
 * founderPlanStatus.ts — release 30 track A, item 6 (owner v9, 16 Dec 2026):
 * the status «عميل مؤسس» / «شركة مؤسسة» of one account, from its own
 * founder_seats rows. GET /api/v1/membership/founder/plan is the only source a
 * screen reads (useFounderPlanStatus); the label is this file's, by campaign.
 *
 * Pure: `node --test` and the browser load it.
 */
import { FOUNDER_PLAN_CAMPAIGNS, founderPlanSeatRuns, isFounderPlanCampaignId, type FounderPlanCampaignId } from "./founderCampaigns.ts";

export interface FounderPlanStatus {
  campaignId: FounderPlanCampaignId;
  labelAr: string;
  labelEn: string;
  /** The end of the paid year (the grace comes after it). */
  endsAt: string | null;
}
export interface FounderPlanStatusReply {
  status: FounderPlanStatus | null;
  /** The founder discount rate in force for him, in basis points; 0 without a status. */
  discountBps: number;
}
export const NO_FOUNDER_PLAN_STATUS: FounderPlanStatusReply = Object.freeze({ status: null, discountBps: 0 });

const statusFor = (campaignId: FounderPlanCampaignId, endsAt: unknown): FounderPlanStatus => ({
  campaignId,
  labelAr: FOUNDER_PLAN_CAMPAIGNS[campaignId].statusAr,
  labelEn: FOUNDER_PLAN_CAMPAIGNS[campaignId].statusEn,
  endsAt: typeof endsAt === "string" ? endsAt : null,
});

/** The running status among his seat rows ({campaign_id, status, ends_at}); null when none runs at `now`. */
export function founderPlanStatusOf(rows: unknown, now: Date): FounderPlanStatus | null {
  if (!Array.isArray(rows)) return null;
  const seat = (rows as Array<{ campaign_id?: unknown; status?: unknown; ends_at?: unknown } | null>).find((r) => founderPlanSeatRuns(r, now));
  return seat && isFounderPlanCampaignId(seat.campaign_id) ? statusFor(seat.campaign_id, seat.ends_at) : null;
}

/** The route's answer as the screens use it; anything unexpected is no status and no discount. */
export function founderPlanStatusFromApi(body: unknown): FounderPlanStatusReply {
  const b = (body && typeof body === "object" ? body : {}) as { status?: unknown; discountBps?: unknown };
  const s = (b.status && typeof b.status === "object" ? b.status : {}) as { campaignId?: unknown; endsAt?: unknown };
  if (!isFounderPlanCampaignId(s.campaignId)) return NO_FOUNDER_PLAN_STATUS;
  const bps = b.discountBps;
  return {
    status: statusFor(s.campaignId, s.endsAt),
    discountBps: typeof bps === "number" && Number.isInteger(bps) && bps > 0 && bps < 10000 ? bps : 0,
  };
}
