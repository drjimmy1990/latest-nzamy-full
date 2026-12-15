/**
 * campaignLadderView.ts — the client half of the staged offers (owner package
 * v3, N-07; fix pass F4): the reply's shape, its defensive parse, and what
 * the surfaces show — the card (ladderView), «العروض» (visibleLadderItems),
 * the offers popup (ladderHoldsPopup) and the dashboard's founder cards
 * (ladderOwnsFounder). The adapters and their Arabic copy graph stay in
 * campaignLadder.ts (server-side, via the route), so the dashboard bundle and
 * the popup every account loads carry none of it. No clock is read here.
 * Pure: relative imports only (offerRules for the founder key and the
 * same-site href check), so `node --test` loads it.
 */
import { FOUNDER_OFFER_SLUG, isSameSitePath } from "../offers/offerRules.ts";

// ── names ───────────────────────────────────────────────────────────────────

/** GET — the signed-in viewer's ladder (src/app/api/v1/campaigns/ladder/route.ts). */
export const LADDER_ENDPOINT = "/api/v1/campaigns/ladder";

export const WELCOME_STEP_KEY = "welcome-library";
export const FOUNDER_STEP_KEY = FOUNDER_OFFER_SLUG;

/** The site's paid library link and its words (laws/[slug]/_ai-reply.ts, the journal). */
export const LIBRARY_SUBSCRIBE_HREF = "/laws/subscribe";
export const LIBRARY_SUBSCRIBE_AR = "اشترك في المكتبة";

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
    ...secondary.map((step) => ({
      kind: "secondary" as const,
      step: !current?.cta && step.line?.startsWith("متاح لحسابك أيضاً:")
        ? { ...step, line: step.line.replace("متاح لحسابك أيضاً:", "متاح لحسابك:") }
        : step,
    })),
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
  // Defer the old cards only until the ladder answers. null still falls back.
  if (reply === undefined) return { notice: true, invite: true };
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
