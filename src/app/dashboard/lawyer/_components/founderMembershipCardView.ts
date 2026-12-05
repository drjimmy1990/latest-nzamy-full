/**
 * founderMembershipCardView.ts — the pure half of «عضويتي المؤسسة» on the
 * lawyer dashboard (P3 Task 9): which of three things the card shows, and
 * every word of it.
 *
 *   member  — GET /api/v1/membership/founder answered `member: true`:
 *             «عضو مؤسس حتى …», the drafter works and the independent output
 *             left (the server's own totals), «المكتبة حتى …» when a library
 *             grant runs, and the office-management «قريبًا» line.
 *   invite  — a signed-in LAWYER whose membership read answered exactly
 *             `member: false`, whose licence is verified, while the sale is
 *             open and priced: one line linking to the founder card on
 *             /pricing (FOUNDER_CAMPAIGN_COPY.ctaHref). This is how a lawyer
 *             who signed up from the campaign link finds the offer again
 *             after verification, with nothing stored in the browser (R23).
 *   none    — everything else, including every loading and failed read. A
 *             founder whose membership read failed is never invited to buy
 *             again, and is never shown a half-built card.
 *
 * Dates are Riyadh calendar days in Arabic (libraryEndsAtAr); counts are
 * Arabic-Indic digits. No "now" is read here: the server already decided
 * `member` and sent `endsAt`, so the SSR cached-date trap cannot arise.
 *
 * Pure: relative imports only, so `node --test` loads it
 * (founderMembershipCardView.test.ts).
 */

import { libraryEndsAtAr } from "../../../../lib/libraryAccess.ts";
import { FOUNDER_CAMPAIGN_COPY } from "../../../../lib/pricing/campaigns.ts";
import {
  FOUNDER_BENEFITS,
  FOUNDER_CARD_TITLE,
  FOUNDER_CONSULTANT_NOTE,
  founderCardSeatsLine,
  type FounderOffer,
  type FounderVerification,
} from "../../../../lib/pricing/founderCard.ts";
import { toArabicDigits } from "../../../../lib/services/arabicCount.ts";
import { FOUNDER_LIBRARY_POINTS_LABEL } from "../../../../lib/membership/founderPlan.ts";
import type { FounderOfferCopy } from "../../../../lib/offers/offerRules.ts";

export const FOUNDER_DASHBOARD_TITLE = "عضويتي المؤسسة";

/**
 * The office-management line. The brief writes «إدارة المكتب: قريبًا»; the
 * global constraints allow ERP only as «قريبًا — ضمن مدة العضوية المحسوبة من
 * التفعيل». The /pricing card's benefit line is both, so it is reused.
 */
const OFFICE_LINE =
  FOUNDER_BENEFITS.find((line) => line.startsWith("إدارة المكتب")) ??
  "إدارة المكتب: قريبًا — ضمن مدة العضوية المحسوبة من التفعيل";

export interface FounderDashboardInput {
  /** useUser() still resolving. */
  userLoading: boolean;
  userType: string | null;
  practiceKind: string | null;
  /** GET /api/v1/membership/founder's body; `undefined` while loading, null when the fetch failed. */
  membership: unknown;
  /** founderVerificationFromProfile(GET /api/v1/profile), "loading" until it answers. */
  verification: FounderVerification;
  /** founderOfferFromApi(GET /api/v1/campaigns/active), null while loading. */
  offer: FounderOffer | null;
  /** founderPriceLine() !== null — without a price the /pricing card hides, so the invite would land nowhere. */
  priced: boolean;
  /**
   * l8 (owner item 5): the founder offer row (campaigns/active's founderOffer).
   * Stopped by the admin → no invite; else its button. Absent / null → built-in.
   */
  copy?: FounderOfferCopy | null;
  /**
   * l26 (owner س٣٥): the founder counter (GET /api/v1/public/library-counter) —
   * the seats the invite SAYS, as /founder and the /pricing card. Display
   * only: whether the invite shows is `offer` (the real seats). Absent / null
   * → the invite carries no seat line, never the real seats.
   */
  counter?: { count: number; cap: number } | null;
}

export type FounderDashboardCardView =
  | { kind: "none" }
  | { kind: "member"; title: string; lines: string[]; note: string | null }
  | { kind: "invite"; text: string; linkLabel: string; href: string };

const NONE: FounderDashboardCardView = Object.freeze({ kind: "none" }) as FounderDashboardCardView;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isCount = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0;

function credit(credits: Record<string, unknown>, kind: string): { total: number; remaining: number } | null {
  const c = credits[kind];
  if (!isObject(c) || !isCount(c.total) || !isCount(c.remaining)) return null;
  return { total: c.total, remaining: c.remaining };
}

function memberCard(reply: Record<string, unknown>, practiceKind: string | null): FounderDashboardCardView {
  const until = libraryEndsAtAr(reply.endsAt);
  if (!until || !isObject(reply.credits)) return NONE;
  const works = credit(reply.credits, "drafting_work");
  if (!works) return NONE;

  const lines = [
    `عضو مؤسس حتى ${until}`,
    `أعمال الصائغ: متبقٍ ${toArabicDigits(works.remaining)} من ${toArabicDigits(works.total)}`,
  ];
  // l20 (LAWYER30 spec v3.4 §7.2 item ١): a new activation no longer writes
  // the independent output, so its line shows only on a seat that holds one
  // (activated before l20 — what he bought stays his until he spends it).
  const output = credit(reply.credits, "independent_output");
  if (output && output.total > 0) {
    lines.push(`المخرج المستقل: ${toArabicDigits(output.remaining)} من ${toArabicDigits(output.total)}`);
  }
  // Owner ٨ / ١٥ / ١٨: the library assistant's founder points (questions × 5,
  // from the server). Hidden while the seat has none (before 20261124_10).
  const points = isObject(reply.libraryPoints) ? reply.libraryPoints : null;
  if (points && isCount(points.total) && isCount(points.remaining) && points.total > 0) {
    lines.push(
      `${FOUNDER_LIBRARY_POINTS_LABEL}: متبقٍ ${toArabicDigits(points.remaining)} من ${toArabicDigits(points.total)} نقطة`,
    );
  }
  const library = libraryEndsAtAr(reply.libraryUntil);
  if (library) lines.push(`المكتبة حتى ${library}`);
  lines.push(OFFICE_LINE);

  return {
    kind: "member",
    title: FOUNDER_DASHBOARD_TITLE,
    lines,
    note: practiceKind === "consultant" ? FOUNDER_CONSULTANT_NOTE : null,
  };
}

/** What «عضويتي المؤسسة» shows for this viewer (see the file header). */
export function founderDashboardCardView(input: FounderDashboardInput): FounderDashboardCardView {
  const reply = input.membership;
  if (!isObject(reply) || typeof reply.member !== "boolean") return NONE;
  if (reply.member) return memberCard(reply, input.practiceKind);

  if (input.userLoading || input.userType !== "lawyer") return NONE;
  if (input.verification !== "verified") return NONE;
  if (!input.priced || !input.offer || input.offer.state !== "open") return NONE;
  if (input.copy && !input.copy.promoted) return NONE;
  const seats = founderCardSeatsLine(input.counter ?? null, input.offer);
  return {
    kind: "invite",
    text: `${FOUNDER_CARD_TITLE} متاحة لحسابك الموثّق${seats ? ` — ${seats}` : ""}`,
    linkLabel: input.copy?.ctaLabel ?? FOUNDER_CAMPAIGN_COPY.ctaAr,
    href: input.copy?.ctaHref ?? FOUNDER_CAMPAIGN_COPY.ctaHref,
  };
}
