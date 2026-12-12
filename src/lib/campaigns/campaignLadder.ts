/**
 * campaignLadder.ts — the staged offers on the lawyer dashboard (owner
 * package v3, N-07 / priority #19; «08_قرارات_الأولوية_الحاكمة» item 6, row ١٩).
 *
 * A ladder of campaign STEPS, in order. Each step answers one of six states
 * for this viewer:
 *   not_eligible   the offer is not for him (skipped)
 *   step_required  one step stands between him and it (the licence, a wait)
 *   eligible       he may take it now (one clear action)
 *   active         his benefit runs now («مفعّل حتى <date>»)
 *   ended          closed / not running for him, never used (nothing shown)
 *   used           his one grant is spent and over (one past-tense line, never an invite)
 *
 * The view (ladderView) shows the first LEADING step that is step_required
 * or eligible as the current card (a step leads unless it says otherwise:
 * the welcome offer at a paid price yields to an open founder offer); every
 * other step that is eligible right now stays visible as a secondary line
 * with its link («never hide a purchase right»); active and used steps are
 * compact lines; with nothing current, nothing active and no library open,
 * the plain paid library link.
 *
 * ── adding a campaign ─────────────────────────────────────────────────────
 * One adapter (server facts → LadderStep: state + Arabic copy + CTA href)
 * plus ONE line in LAWYER_LADDER, at its place in the order; its facts are
 * read in campaignLadderServer.ts (readLadderFacts) next to the others. The
 * campaign's data stays where it lives (its own table / settings / offers
 * row) — the ladder stores nothing.
 *
 * The steps today:
 *   1. welcome-library — the /laws-offer welcome offer: LAWYER30's free month
 *      in the free stage, then the paid month at the stage price (release 5:
 *      free until 31 Dec 2026, 150 from 1 Jan 2027, no 300 date). The stage
 *      is the stage reader's (lawsOfferStage.ts), never the LAWYER30 row's
 *      window; the gates are checkout's (laws_offer_paid_check).
 *   2. founder-2026 — the founder offer row, judged by offerRules exactly
 *      (offerMatchesViewer, offerAvailability, the founder counter's seats).
 *
 * Every date is formatted from `nowMs` / the server's instants passed in: no
 * clock is read here. Pure: relative imports only, so `node --test` loads it
 * and the browser bundles it (parseLadderReply, ladderView).
 */
import {
  LAWS_OFFER_ALREADY_AR,
  LAWS_OFFER_FREE_NOW_AR,
  LAWS_OFFER_PENDING_AR,
  LAWS_OFFER_VERIFY_AR,
  LAWS_OFFER_VERIFY_PENDING_AR,
  lawsOfferGateForDisplay,
  type LawsOfferGate,
} from "./lawsOfferCheckout.ts";
import { isPaidStage, lastInstantMs, type LawsOfferStageInfo } from "./lawsOfferStage.ts";
import { lawsOfferFreeStageCopy, lawsOfferPaidCopy } from "./lawsOfferStageCopy.ts";
import { ARTICLE_18_REFUSAL_AR } from "./libraryTrialOffer.ts";
import { FREE_ACTIVATE_CTA_AR, FREE_ACTIVATE_CTA_FOUNDER_AR } from "./lawsOfferV4.ts";
import {
  LIBRARY_TRIAL_VERIFY_AR,
  LIBRARY_TRIAL_VERIFY_HREF,
  LIBRARY_TRIAL_VERIFY_PENDING_AR,
  libraryTrialCheckoutHref,
  libraryTrialRowForStage,
  pickShownCampaign,
  type LibraryTrialCampaignRow,
} from "../library/libraryTrialCore.ts";
import {
  FOUNDER_OFFER_SLUG,
  isSameSitePath,
  offerAvailability,
  offerCardDto,
  offerMatchesViewer,
  offerSeatsLineAr,
  withFounderCounterSeats,
  type CampaignState,
  type OfferRow,
  type OfferViewer,
} from "../offers/offerRules.ts";
import { riyadhDateAr } from "../founder/founderWindow.ts";

// ── names ───────────────────────────────────────────────────────────────────

/** GET — the signed-in viewer's ladder (src/app/api/v1/campaigns/ladder/route.ts). */
export const LADDER_ENDPOINT = "/api/v1/campaigns/ladder";

export const WELCOME_STEP_KEY = "welcome-library";
export const FOUNDER_STEP_KEY = FOUNDER_OFFER_SLUG;

/** Step 1's name — the words the once-per-lawyer refusal already uses («عرض المكتبة الترحيبي»). */
export const WELCOME_STEP_TITLE_AR = "عرض المكتبة الترحيبي";
/** /laws-offer's licence button («ارفع صورة الرخصة الآن ←»), without the arrow. */
export const VERIFY_CTA_AR = "ارفع صورة الرخصة الآن";
/** The site's paid library link and its words (laws/[slug]/_ai-reply.ts, the journal). */
export const LIBRARY_SUBSCRIBE_HREF = "/laws/subscribe";
export const LIBRARY_SUBSCRIBE_AR = "اشترك في المكتبة";

export function welcomeActiveLineAr(untilAr: string): string {
  return `${WELCOME_STEP_TITLE_AR} مفعّل حتى ${untilAr}`;
}

/** F2: the founder offer to an advocate whose licence is not verified (the card's line, under its title). */
export const FOUNDER_AFTER_LICENCE_AR = "تُتاح بعد اعتماد توثيق رخصتك.";
export function founderAfterLicenceLineAr(title: string): string {
  return `${title} — تُتاح بعد اعتماد رخصتك`;
}

/** A later step open to him right now, while an earlier one is the current card. */
export function secondaryLineAr(title: string): string {
  return `متاح لحسابك أيضاً: ${title}`;
}

// ── the vocabulary ──────────────────────────────────────────────────────────

export const LADDER_STATES = ["not_eligible", "step_required", "eligible", "active", "ended", "used"] as const;
export type LadderState = (typeof LADDER_STATES)[number];

export interface LadderCta {
  label: string;
  /** A same-site path. */
  href: string;
}

export interface LadderStep {
  key: string;
  state: LadderState;
  /** Why (article18, library_open, licence, review, order_pending, closed, not_started, member, …). */
  reason: string;
  title: string;
  /** The card's line. */
  text: string | null;
  /** The card's small print (the price-rise line, the VAT total, the seats). */
  note: string | null;
  /** eligible / step_required only; never on used or ended. */
  cta: LadderCta | null;
  /** The compact line: active / used, or the secondary line of an eligible step. */
  line: string | null;
  /** The offers row this step IS (the popup and «العروض» list it too); null for a step of its own. */
  offerId: string | null;
  /**
   * May take the current slot ahead of a LATER open step (fix pass F1, R19). The welcome offer
   * leads while it is free (or still needs a step); eligible in a PAID stage it does not — then
   * an open founder offer is the current card and the welcome offer its secondary line.
   */
  lead: boolean;
}

export type LadderReply =
  | { applies: false }
  | { applies: true; steps: LadderStep[]; libraryOpen: boolean; serverNow: string };

// ── the facts (read on the server, campaignLadderServer.ts) ─────────────────

export interface WelcomeOfferFacts {
  /** A laws_offer_claims row, or any LAWYER30 redemption (laws_offer_paid_check's own «claimed»). */
  claimed: boolean;
  /** The running library grant the welcome offer gave him (the redemption's grant, or the claim's paid order): its end. */
  welcomeGrantEndsAt: string | null;
  /** Any running library grant (paid, founder, the welcome month). */
  libraryOpen: boolean;
}

export interface WelcomeStepFacts extends WelcomeOfferFacts {
  /** laws_offer_paid_check, photo-adjusted (readLawsOfferGate). */
  gate: LawsOfferGate;
  /** The stage on the server clock (lawsOfferStageFromSetting). */
  stage: LawsOfferStageInfo;
  /** verified_library_trial_campaign's active rows (the trial route's read). */
  campaignRows: readonly LibraryTrialCampaignRow[];
  /** A founder seat reserved / pending / active: no free memo credit (20261220_20). */
  founderSeat: boolean;
  /** 15 or 0 (readLawsOfferVatPercent). */
  vatPercent: number;
}

export interface FounderStepFacts {
  /** The founder-2026 offers row; null when there is none. */
  offer: OfferRow | null;
  viewer: OfferViewer;
  /** readFounderCampaignState; null = not configured or unreadable (closed). */
  campaign: CampaignState | null;
  /** The founder counter (display only). */
  counter: { count: number; cap: number } | null;
}

export interface LadderFacts {
  /** The server's clock for this answer. */
  nowMs: number;
  welcome: WelcomeStepFacts;
  founder: FounderStepFacts;
}

interface GrantRow {
  id: string;
  order_id: string | null;
  ends_at: string;
}

/**
 * The welcome offer's claim facts from the rows: his laws_offer_claims row,
 * his LAWYER30 redemptions and his library grants that have not ended
 * (revoked ones already left out by the read). Shared with /checkout.
 */
export function welcomeOfferFactsFromRows(
  rows: {
    claim: { redemption_id: string | null; order_id: string | null } | null;
    redemptions: ReadonlyArray<{ grant_id: string | null; granted_ends_at: string | null }>;
    grants: readonly GrantRow[];
  },
  nowMs: number,
): WelcomeOfferFacts {
  const running = rows.grants.filter((g) => {
    const end = Date.parse(g.ends_at);
    return Number.isFinite(end) && end > nowMs;
  });
  const redemptionGrants = new Set(rows.redemptions.map((r) => r.grant_id).filter((id): id is string => typeof id === "string"));
  const order = rows.claim?.order_id ?? null;
  const own = running.filter((g) => redemptionGrants.has(g.id) || (order !== null && g.order_id === order));
  const ends = own.map((g) => Date.parse(g.ends_at)).sort((a, b) => b - a)[0];
  return {
    claimed: rows.claim !== null || rows.redemptions.length > 0,
    welcomeGrantEndsAt: ends === undefined ? null : new Date(ends).toISOString(),
    libraryOpen: running.length > 0,
  };
}

// ── the adapters ────────────────────────────────────────────────────────────

function mk(key: string, title: string, state: LadderState, reason: string, extra: Partial<LadderStep> = {}): LadderStep {
  return { key, state, reason, title, text: null, note: null, cta: null, line: null, offerId: null, lead: true, ...extra };
}

const welcome = (state: LadderState, reason: string, extra: Partial<LadderStep> = {}) => mk(WELCOME_STEP_KEY, WELCOME_STEP_TITLE_AR, state, reason, extra);

/**
 * Step 1 — the welcome library offer. Order: Article 18 (the gate's rule,
 * /laws-offer's refusal) → claimed (active / used, whatever the licence says
 * now) → another library open (skipped: the offer is for lawyers with none,
 * and «الشهر المجاني» is never said to a subscriber) → not running (ended) →
 * the licence → a paid order waiting for its grant → the stage's offer.
 * null: a gate answer the code does not know (never a guess).
 */
export function welcomeStep(facts: LadderFacts): LadderStep | null {
  const f = facts.welcome;
  const gate = lawsOfferGateForDisplay(f.gate);
  const refused = gate.ok ? null : gate;
  if (refused?.error === "not_advocate_lawyer") return welcome("not_eligible", "article18", { text: ARTICLE_18_REFUSAL_AR });

  if (f.claimed || refused?.error === "already_claimed") {
    const end = f.welcomeGrantEndsAt ? Date.parse(f.welcomeGrantEndsAt) : Number.NaN;
    const until = Number.isFinite(end) && end > facts.nowMs ? riyadhDateAr(end) : null;
    return until ? welcome("active", "running", { line: welcomeActiveLineAr(until) }) : welcome("used", "claimed", { line: LAWS_OFFER_ALREADY_AR });
  }
  if (f.libraryOpen || refused?.error === "library_active") return welcome("not_eligible", "library_open");

  const paid = isPaidStage(f.stage.stage);
  const paidCopy = paid ? lawsOfferPaidCopy({ stage: f.stage.stage, vatPercent: f.vatPercent, saving: null, stageLastDayAr: null }) : null;
  const row = paid ? null : pickShownCampaign(f.campaignRows.map((r) => libraryTrialRowForStage(r, f.stage.stage)), new Date(facts.nowMs));
  if (paid ? !paidCopy : !row) return welcome("ended", paid ? "unpriced" : "closed");

  if (refused?.error === "license_verification_required") {
    return refused.verificationStatus === "pending"
      ? welcome("step_required", "review", { text: paid ? LAWS_OFFER_VERIFY_PENDING_AR : LIBRARY_TRIAL_VERIFY_PENDING_AR })
      : welcome("step_required", "licence", {
          text: paid ? LAWS_OFFER_VERIFY_AR : LIBRARY_TRIAL_VERIFY_AR,
          cta: { label: VERIFY_CTA_AR, href: LIBRARY_TRIAL_VERIFY_HREF },
        });
  }
  if (refused?.error === "order_pending") return welcome("step_required", "order_pending", { text: LAWS_OFFER_PENDING_AR });
  if (refused) return null;

  const line = secondaryLineAr(WELCOME_STEP_TITLE_AR);
  if (paidCopy) {
    // review: only these fields — the paid150 lead / FAQ / terms name an undated 300
    // fix pass F1 (R19): nothing is free any more — a later open offer takes the current slot
    return welcome("eligible", f.stage.stage, {
      lead: false,
      text: paidCopy.headlineAr,
      note: paidCopy.totalLineAr,
      cta: { label: paidCopy.ctaAr, href: paidCopy.ctaHref },
      line,
    });
  }
  if (!row) return null;
  const free = lawsOfferFreeStageCopy(f.stage, facts.nowMs, riyadhDateAr(lastInstantMs(f.stage.endsAt)), f.vatPercent);
  return welcome("eligible", f.stage.stage, {
    text: LAWS_OFFER_FREE_NOW_AR,
    note: free?.heroLineAr ?? null,
    cta: { label: f.founderSeat ? FREE_ACTIVATE_CTA_FOUNDER_AR : FREE_ACTIVATE_CTA_AR, href: libraryTrialCheckoutHref(row.coupon_code) },
    line,
  });
}

/**
 * Step 2 — the founder offer row. A seat (or the plan bought) is active with
 * no ladder line («عضويتي المؤسسة» shows the membership), whatever
 * exclude_buyers says; then offerMatchesViewer (audience, verification — a
 * pending advocate is admitted — buyers) and offerAvailability (status,
 * window, the campaign, its real seats). Before the opening: not eligible
 * (FounderCampaignNotice keeps its countdown).
 *
 * Fix pass F2 (R22): an advocate the offer would admit but for his licence
 * (none / unverified / rejected — founderAudienceAdmits lets only a PENDING
 * one in) gets a licence step while the sale is open: a line pointing to
 * /founder, never the join card. offerRules are not widened (nothing more
 * can be bought), and the step is not an offers row for him (offerId null:
 * «العروض» does not list it to him).
 */
export function founderStep(facts: LadderFacts): LadderStep | null {
  const f = facts.founder;
  const offer = f.offer;
  const title = offer?.title ?? "";
  const step = (state: LadderState, reason: string, extra: Partial<LadderStep> = {}) => mk(FOUNDER_STEP_KEY, title, state, reason, extra);
  if (!offer) return step("ended", "no_offer");
  if (f.viewer.founderSeat || (offer.plan_ref !== null && f.viewer.boughtPlanRefs.has(offer.plan_ref))) return step("active", "member");
  const admitted = offerMatchesViewer(offer, f.viewer);
  // R22: read as unverified (never an unread null), not the pending advocate offerRules already admit
  const licenceOnly =
    !admitted && f.viewer.verified === false && f.viewer.pendingVerification !== true && offerMatchesViewer(offer, { ...f.viewer, verified: true });
  if (!admitted && !licenceOnly) return step("not_eligible", "audience");
  const a = offerAvailability(offer, facts.nowMs, { purchases: 0, campaign: f.campaign });
  // before the opening (the row's own start, or the campaign still `pre`): not yet — never `ended`
  const notYet = !a.open && (a.reason === "not_started" || (a.reason === "campaign_closed" && f.campaign?.state === "pre"));
  if (!a.open) return notYet ? step("not_eligible", "not_started") : step("ended", a.reason);
  const card = offerCardDto(offer, offer.campaign_id ? withFounderCounterSeats(a, f.counter) : a);
  if (licenceOnly) {
    return step("step_required", "licence", {
      title: card.title,
      text: FOUNDER_AFTER_LICENCE_AR,
      cta: { label: card.ctaLabel, href: card.ctaHref },
      line: founderAfterLicenceLineAr(card.title),
    });
  }
  return step("eligible", "open", {
    title: card.title,
    text: card.body.trim() ? card.body : null,
    note: offerSeatsLineAr(card),
    cta: { label: card.ctaLabel, href: card.ctaHref },
    line: secondaryLineAr(card.title),
    offerId: card.id,
  });
}

export type LadderAdapter = (facts: LadderFacts) => LadderStep | null;

/** The lawyer's ladder, in order. A new campaign: its adapter, one line here. */
export const LAWYER_LADDER: readonly LadderAdapter[] = Object.freeze([welcomeStep, founderStep]);

/** The viewer's ladder on `facts.nowMs`; null when any step cannot be decided (the route answers 503). */
export function buildLadder(facts: LadderFacts, adapters: readonly LadderAdapter[] = LAWYER_LADDER): LadderReply | null {
  const steps: LadderStep[] = [];
  for (const adapt of adapters) {
    const s = adapt(facts);
    if (!s) return null;
    steps.push(s);
  }
  return { applies: true, steps, libraryOpen: facts.welcome.libraryOpen, serverNow: new Date(facts.nowMs).toISOString() };
}

// ── the view ────────────────────────────────────────────────────────────────

export interface LadderItem {
  kind: "current" | "secondary" | "line";
  step: LadderStep;
}

export interface LadderView {
  /** In ladder order. */
  items: LadderItem[];
  /** The plain paid library link: nothing current, nothing active (a founder seat includes the library) and no library open. */
  fallback: LadderCta | null;
}

const isCurrent = (s: LadderStep) => s.state === "step_required" || s.state === "eligible";

/** The current step: the first LEADING step_required / eligible one, else the first step_required / eligible one (R19). */
function currentStep(steps: readonly LadderStep[]): LadderStep | undefined {
  return steps.find((s) => isCurrent(s) && s.lead) ?? steps.find(isCurrent);
}

/**
 * What the card shows; null for no ladder (loading, failed, not a lawyer account) — the card renders nothing.
 * Items: the current step, then the other open steps as secondary lines, then the active / used
 * lines (ladder order within each group, R21).
 */
export function ladderView(reply: LadderReply | null | undefined): LadderView | null {
  if (!reply || !reply.applies) return null;
  const current = currentStep(reply.steps);
  const secondary = current ? reply.steps.filter((s) => s !== current && isCurrent(s) && s.cta && s.line) : [];
  const lines = reply.steps.filter((s) => (s.state === "active" || s.state === "used") && s.line);
  const items: LadderItem[] = [
    ...(current ? [{ kind: "current" as const, step: current }] : []),
    ...secondary.map((step) => ({ kind: "secondary" as const, step })),
    ...lines.map((step) => ({ kind: "line" as const, step })),
  ];
  return {
    items,
    fallback:
      !current && !reply.libraryOpen && !reply.steps.some((s) => s.state === "active")
        ? { label: LIBRARY_SUBSCRIBE_AR, href: LIBRARY_SUBSCRIBE_HREF }
        : null,
  };
}

/**
 * The items a surface renders. «العروض» (`offers`) lists the offers rows
 * itself (OffersList), so a step that IS an offers row is dropped there — at
 * render time: the current card, the secondary lines and the fallback were
 * already picked from the whole ladder (review), so founder being current
 * never makes «اشترك في المكتبة» appear above the founder card.
 */
export function visibleLadderItems(view: LadderView, variant: "dashboard" | "offers"): LadderItem[] {
  return variant === "offers" ? view.items.filter((i) => i.step.offerId === null) : view.items;
}

/**
 * The offers popup (one offer by priority) must not push a later ladder offer while the FREE
 * month is open to him (owner row ١٩: the free offer first): held only while the current step is
 * eligible AND leads (the free / legacy LAWYER30 month) and the popup's offer is another ladder
 * step. A step still required (licence, review, a paid order), any paid stage, an offer the
 * ladder does not cover, or no ladder: the popup as it is (fix pass F1, R20).
 */
export function ladderHoldsPopup(reply: LadderReply | null | undefined, popupOfferId: string): boolean {
  if (!reply || !reply.applies) return false;
  const current = currentStep(reply.steps);
  if (!current || current.state !== "eligible" || !current.lead) return false;
  const holder = reply.steps.find((s) => s.offerId !== null && s.offerId === popupOfferId);
  return holder !== undefined && holder !== current;
}

/**
 * The dashboard's founder cards step aside only when the ladder ANSWERED and
 * says the founder itself: FounderCampaignNotice when the founder step is
 * eligible (the ladder shows it), active (a seat — never «انضم») or
 * step_required (an unverified advocate: the ladder's licence line, F2);
 * FounderMembershipCard only when it is eligible (then he holds no seat, so
 * only its invite line is replaced). Anything else — before the opening (the
 * countdown), closed, not for him, no ladder — both as before.
 */
export function ladderOwnsFounder(reply: LadderReply | null | undefined): { notice: boolean; invite: boolean } {
  if (!reply || !reply.applies) return { notice: false, invite: false };
  const s = reply.steps.find((x) => x.key === FOUNDER_STEP_KEY);
  return { notice: s?.state === "eligible" || s?.state === "active" || s?.state === "step_required", invite: s?.state === "eligible" };
}

// ── the wire ────────────────────────────────────────────────────────────────

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const strOrNull = (v: unknown): v is string | null => v === null || typeof v === "string";

function stepFromApi(v: unknown): LadderStep | null {
  if (!isObject(v)) return null;
  const { key, state, reason, title, text, note, cta, line, offerId, lead } = v;
  if (typeof key !== "string" || !key || typeof state !== "string" || !(LADDER_STATES as readonly string[]).includes(state)) return null;
  if (typeof reason !== "string" || typeof title !== "string") return null;
  if (!strOrNull(text) || !strOrNull(note) || !strOrNull(line) || !strOrNull(offerId) || typeof lead !== "boolean") return null;
  let c: LadderCta | null = null;
  if (cta !== null) {
    if (!isObject(cta) || typeof cta.label !== "string" || !cta.label.trim() || !isSameSitePath(cta.href)) return null;
    c = { label: cta.label, href: cta.href };
  }
  if (c && (state === "used" || state === "ended" || state === "active" || state === "not_eligible")) return null;
  return { key, state: state as LadderState, reason, title, text, note, cta: c, line, offerId, lead };
}

/** GET /api/v1/campaigns/ladder, read defensively: anything unexpected → null (the card shows nothing). */
export function parseLadderReply(body: unknown): LadderReply | null {
  if (!isObject(body)) return null;
  if (body.applies === false) return { applies: false };
  if (body.applies !== true || !Array.isArray(body.steps) || typeof body.libraryOpen !== "boolean") return null;
  if (typeof body.serverNow !== "string" || !Number.isFinite(Date.parse(body.serverNow))) return null;
  const steps: LadderStep[] = [];
  for (const raw of body.steps) {
    const s = stepFromApi(raw);
    if (!s) return null;
    steps.push(s);
  }
  return { applies: true, steps, libraryOpen: body.libraryOpen, serverNow: body.serverNow };
}
