/**
 * lawyer30Admin.ts — the LAWYER30 card on /dashboard/admin/offers (owner
 * package 2026-12-07 §١ item 7): the activations and the offer's stage, read
 * from the campaign's own rows (library_trial_coupon_redemptions,
 * laws_offer_claims). It never creates a code: LAWYER30 lives in
 * public.verified_library_trial_campaign, and a coupon of the same name would
 * clash with it (campaignCodeClash refuses one anyway).
 *
 * Pure: relative imports only, so `node --test` and the browser load it
 * (lawyer30Admin.test.ts). GET /api/v1/admin/campaigns/lawyer30 feeds it.
 */
import { riyadhDateAr } from "../founder/founderWindow.ts";
import { LAWS_OFFER_STAGES, lastInstantMs, type LawsOfferStage, type LawsOfferStageInfo } from "./lawsOfferStage.ts";
import { lawsOfferPaidPrice } from "./lawsOfferStageCopy.ts";
import type { LibraryTrialCampaign } from "./libraryTrialOffer.ts";

const HOUR_MS = 3_600_000;

/** The columns the route reads from library_trial_coupon_redemptions. */
export interface Lawyer30RedemptionRow {
  user_id: string;
  grant_id: string | null;
  /** The end written at activation; the grant's current end wins (review m1). */
  granted_ends_at: string;
  redeemed_at: string;
  fallback_points: number | null;
}

/** One row of laws_offer_claims (one per lawyer: the stage he took the offer in). */
export interface Lawyer30ClaimRow {
  user_id: string;
  stage: string;
}

export interface Lawyer30Stats {
  /** Activations of the code, test accounts left out. */
  activated: number;
  /** Library pass still running (the grant's current end) and not revoked. */
  activeNow: number;
  /** Pass ran out (or its grant row is gone), not revoked. */
  ended: number;
  /** Pass revoked by an admin. */
  revoked: number;
  last24h: number;
  last7d: number;
  /** Got the 25 fallback points because fewer than 5 welcome questions were left. */
  withFallbackPoints: number;
  /** Activations by test accounts, counted apart. */
  testExcluded: number;
  /** Who took the welcome offer, by the stage they took it in (free = the code; paid = a purchase). */
  claimsByStage: Record<LawsOfferStage, number>;
  /**
   * Took it free with the code: «free» plus «legacy» (review I3 — the redeem
   * function and the backfill write laws_offer_stage(), which reads «legacy»
   * while the stage-1 start is unset; a paid claim is always paid150/paid300).
   */
  claimedFree: number;
}

/** The grant a redemption made, as library_access_grants holds it NOW (an admin may move its end or revoke it). */
export interface Lawyer30Grant {
  endsAt: string | null;
  revoked: boolean;
}

export interface Lawyer30StatsInput {
  redemptions: readonly Lawyer30RedemptionRow[];
  /** Every grant the redemptions name, by id; a missing id is a grant row that is gone. */
  grants: ReadonlyMap<string, Lawyer30Grant>;
  claims: readonly Lawyer30ClaimRow[];
  testIds: ReadonlySet<string>;
  now: Date;
}

const msOf = (iso: string | null | undefined): number => (typeof iso === "string" ? Date.parse(iso) : Number.NaN);

export function lawyer30Stats(input: Lawyer30StatsInput): Lawyer30Stats {
  const nowMs = input.now.getTime();
  const s: Lawyer30Stats = {
    activated: 0,
    activeNow: 0,
    ended: 0,
    revoked: 0,
    last24h: 0,
    last7d: 0,
    withFallbackPoints: 0,
    testExcluded: 0,
    claimsByStage: { legacy: 0, free: 0, paid150: 0, paid300: 0 },
    claimedFree: 0,
  };
  for (const r of input.redemptions) {
    if (input.testIds.has(r.user_id)) {
      s.testExcluded += 1;
      continue;
    }
    s.activated += 1;
    const grant = r.grant_id !== null ? input.grants.get(r.grant_id) : undefined;
    if (grant?.revoked) s.revoked += 1;
    else if (grant && msOf(grant.endsAt) > nowMs) s.activeNow += 1;
    else s.ended += 1;
    const age = nowMs - msOf(r.redeemed_at);
    if (age >= 0 && age < 24 * HOUR_MS) s.last24h += 1;
    if (age >= 0 && age < 7 * 24 * HOUR_MS) s.last7d += 1;
    if ((r.fallback_points ?? 0) > 0) s.withFallbackPoints += 1;
  }
  for (const c of input.claims) {
    if (input.testIds.has(c.user_id)) continue;
    if ((LAWS_OFFER_STAGES as readonly string[]).includes(c.stage)) s.claimsByStage[c.stage as LawsOfferStage] += 1;
  }
  s.claimedFree = s.claimsByStage.free + s.claimsByStage.legacy;
  return s;
}

export interface Lawyer30PhaseView {
  /** Whether the code is accepted now, and until when. */
  codeAr: string;
  codeOpen: boolean;
  /** The welcome offer's stage (free → 150 → 300), and when it moves on. */
  stageAr: string;
}

/** The last day inside an exclusive end («١٩ ديسمبر ٢٠٢٦» for 20 Dec 00:00 Riyadh). */
function lastDayAr(endsAt: string | null): string | null {
  return riyadhDateAr(lastInstantMs(endsAt));
}

/** «١٥٠ ر.س قبل الضريبة», from the book; null when the book has no price for the stage. */
function stagePriceAr(stage: LawsOfferStage): string | null {
  const p = lawsOfferPaidPrice(stage, 15);
  return p ? `${p.netAr} ر.س قبل الضريبة` : null;
}

export function lawyer30PhaseView(campaign: LibraryTrialCampaign | null, info: LawsOfferStageInfo): Lawyer30PhaseView {
  let codeAr: string;
  let codeOpen = false;
  if (!campaign) codeAr = "حملة LAWYER30 غير مُعدّة، أو تعذّرت قراءتها الآن";
  else if (campaign.state === "pre") codeAr = `الكود ${campaign.couponCode}: يبدأ في ${riyadhDateAr(Date.parse(campaign.startsAt)) ?? "موعد لم يُقرأ"}`;
  else if (campaign.state === "live") {
    codeOpen = true;
    const until = lastDayAr(campaign.endsAt);
    codeAr = `الكود ${campaign.couponCode}: متاح للتفعيل${until ? ` حتى ${until}` : ""}`;
  } else codeAr = `الكود ${campaign.couponCode}: لا يُقبل الآن`;

  const until = lastDayAr(info.endsAt);
  const p150 = stagePriceAr("paid150") ?? "المرحلة المدفوعة الأولى";
  const p300 = stagePriceAr("paid300") ?? "المرحلة المدفوعة الثانية";
  let stageAr: string;
  if (info.stage === "free") stageAr = `المرحلة الحالية: مجانية بالكود${until ? ` حتى ${until}` : ""}، ثم ${p150}`;
  // l30 (owner package v3 12-11): no automatic 300 — with no paid300 date set, say so instead of «ثم ٣٠٠»
  else if (info.stage === "paid150")
    stageAr = until ? `المرحلة الحالية: ${p150} حتى ${until}، ثم ${p300}` : `المرحلة الحالية: ${p150}، ولم يُحدَّد بعد موعد الانتقال إلى ${p300}`;
  else if (info.stage === "paid300") stageAr = `المرحلة الحالية: ${p300}`;
  else stageAr = "لم يُحدَّد موعد بدء مراحل العرض بعد";
  return { codeAr, codeOpen, stageAr };
}
