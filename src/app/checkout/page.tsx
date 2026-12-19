import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ACCOUNT_FROZEN_PATH, freezeStateFromUser } from "@/lib/auth/accountFreeze";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import MoyasarCheckout from "@/components/payments/MoyasarCheckout";
import { CheckoutActivationProvider, HideWhenActivated } from "@/components/payments/CheckoutActivation";
import { OffersList } from "@/components/offers/OffersList";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { getPaymentGatewayStatus, TIER_RANK } from "@/lib/access-control";
import { viewerGatewayState } from "@/lib/payments/testModeAccess";
import { MOYASAR_DISABLED_MESSAGE_AR } from "@/lib/payments/moyasarConfig";
import {
  AUDIENCE_REFUSED_AR,
  CONSULTANT_CHECK_FAILED_AR,
  CONSULTANT_PLAN_REFUSED_AR,
  CONSULTANT_REFUSED_PLAN_IDS,
  FOUNDER_CLOSED_AR,
  NOT_FOR_SALE_AR,
  UNKNOWN_ITEM_AR,
} from "@/lib/payments/checkoutCore";
import {
  LICENCE_HELD_NOTE_AR,
  LICENCE_HELD_SUBMIT_FIRM_NOTE_AR,
  LICENCE_HELD_SUBMIT_NOTE_AR,
  licenceCheckoutDecision,
  licenceFreeCodeDecision,
  licenceGatedPurchase,
  readLicenceFacts,
} from "@/lib/payments/licenceGate";
import { freeCodeNoteFromDecision, libraryTrialNoteFor, type FreeActivationNote } from "@/lib/payments/freeActivationNote";
import { readWelcomeOfferFacts } from "@/lib/campaigns/campaignLadderServer";
import { readConsultantStanding } from "@/lib/auth/consultantScopeServer";
import { buyerAllowed, formatHalalas, quote, quoteLawsOffer, resolveItem, vatPercentFor } from "@/lib/payments/catalog";
import { LAWS_OFFER_ITEM_ID, isPaidStage, type LawsOfferPaidStage } from "@/lib/campaigns/lawsOfferStage";
import { LAWS_OFFER_FREE_NOW_AR, LAWS_OFFER_UNAVAILABLE_AR, lawsOfferGateForDisplay, lawsOfferGateRefusal } from "@/lib/campaigns/lawsOfferCheckout";
import { readLawsOfferGate } from "@/lib/campaigns/lawsOfferServer";
import { LIBRARY_TRIAL_ARTICLE18_AR } from "@/lib/library/libraryTrialCore";
import { LAWS_OFFER_PATH } from "@/lib/campaigns/libraryTrialOffer";
import { readVatRegistered } from "@/lib/payments/vatStatus";
import { couponsAvailable } from "@/lib/payments/couponServer";
import { normalizeCouponCode } from "@/lib/payments/couponRules";
import { annualTopupDiscountLabelAr, readTopupTerms, type TopupTerms } from "@/lib/payments/annualTopupDiscount";
import { bookEntry, isFounderPlan, topupLabelAr, topupPointsText } from "@/lib/pricing/priceBook";
import { creditAtPrice, readUpgrade, UPGRADE_CREDIT_TOO_BIG_AR, upgradeCreditLineAr, upgradeCreditSeatNoteAr, upgradeStartsTodayAr, upgradeWaitsLineAr, type UpgradeDecision } from "@/lib/payments/upgradeProration";
import {
  founderDiscountApplies,
  founderDiscountBps,
  founderDiscountHalalas,
  founderDiscountLabelAr,
  founderDiscountDue,
} from "@/lib/payments/founderDiscount";
import { FOUNDER_TERMS_VERSION } from "@/lib/founder/founderTerms";
import { isFounderPlanCampaignId } from "@/lib/membership/founderCampaigns";
import { founderPlanCheckoutOpen, readFounderPlanSeats } from "@/lib/membership/founderPlanSale";
import { checkoutCarry } from "@/lib/payments/checkoutCarry";
import {
  LIBRARY_SEATS_BAD_COUNT_AR,
  LIBRARY_SEATS_NO_ENTITY_AR,
  LIBRARY_SEATS_READ_FAILED_AR,
  LIBRARY_SEATS_UNAVAILABLE_AR,
  itemMakesSeats,
  librarySeatCheckoutNotes,
  parseSeatCountQuery,
  quoteLibrarySeatsOrder,
  readFirmOnRunningBundle,
  readSeatEntity,
  readSeatsHeld,
} from "@/lib/payments/librarySeatCheckout";
import { SEATS_PAGE_LABEL_AR, SEAT_RENEWAL_BAD_LINK_AR, SEAT_RENEWAL_UNAVAILABLE_AR, parseRenewSeatQuery, quoteSeatRenewal, readSeatRenewals } from "@/lib/payments/librarySeatRenewal";
import { librarySeatsPageFor } from "@/lib/pricing/librarySeats";
import { librarySeatAboveMaxAr } from "@/lib/pricing/librarySeats";
import { activeLibraryGrantPlanRefs, hasActiveFounderInviteTrial } from "@/lib/libraryAccessServer";
import { libraryStacksAfterAr, readFreeLibraryHolds } from "@/lib/payments/alreadyEntitled";
import { FOUNDER_INVITE_TRIAL_PLAN_REF, GATED_LIBRARY_PLAN_REFS } from "@/lib/library/pointsGate";
import { readLibraryMinPoints } from "@/lib/library/pointsGateServer";
import { aiToolPointRange } from "@/lib/ai/toolPointsDisplay";
import {
  billingLabelAr,
  checkoutItemNotes,
  couponFieldShown,
  gatewayAllowsCheckout,
  listedVatNotice,
  parseCheckoutQuery,
} from "@/lib/payments/checkoutView";

/**
 * /checkout?item=<id>&billing=<b> — pay for one item on sale (the price book) online
 * (Moyasar payments B1, Task 7). Arabic only. A server component, per request:
 *   - an unknown item, or a billing it does not offer → «هذا المنتج غير متاح
 *     للدفع الإلكتروني» and a link to /pricing;
 *   - signed out → /login?next=<this page>;
 *   - the gateway off (or not Moyasar), or in test mode for anyone but staff
 *     and test accounts → «الدفع الإلكتروني غير متاح حالياً»;
 *   - an account type the item is not sold to → «هذه الباقة غير متاحة لنوع
 *     حسابك» and a link to /pricing (the checkout POST refuses it too);
 *   - otherwise the item, its price and the VAT sentence — while a launch
 *     price runs (owner ٣٠٣) the listed price struck through beside it, from
 *     this request's clock (the page is force-dynamic) — the notes
 *     the catalog backs (top-up points and validity, library access length,
 *     the ind-litigation coverage — firm plans promise no seats), and
 *     MoyasarCheckout, which starts the payment and shows the server's quote;
 *   - the coupon field (P7) only once 20261026_20 has run (couponsAvailable,
 *     a service-role probe) and never for a point top-up;
 *   - the founder membership (owner ١٦): MoyasarCheckout gets the current
 *     FOUNDER_TERMS_VERSION and shows the mandatory terms checkbox above
 *     «متابعة الدفع» (the form, not this page, holds it: the consent rides
 *     on the checkout POST).
 *   - S6b: the founder membership also gets the Turnstile widget
 *     (captchaRequired); the checkout route verifies its token before the
 *     seat is reserved. Every other item: no widget, unchanged.
 *   - Owner v9 (16 Dec 2026): the client and company founder plans get the
 *     widget too, no coupon field, and — while their own campaign is closed,
 *     paused or over, or its SQL has not run — «باب الاشتراك مغلق حاليًا».
 */

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "إتمام الدفع | نظامي",
  robots: { index: false, follow: false },
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const PRIMARY =
  "inline-flex items-center justify-center rounded-xl bg-[#0B3D2E] px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#0E4D3A]";

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Navbar />
      <main dir="rtl" lang="ar" className="min-h-[70dvh] bg-zinc-50 px-4 pb-20 pt-32 dark:bg-[#0A0A0A]">
        <div className="mx-auto max-w-xl">{children}</div>
      </main>
      <Footer />
    </>
  );
}

function Notice({ title, verifyHref = null, action = null }: { title: string; verifyHref?: string | null; action?: { href: string; label: string } | null }) {
  return (
    <Shell>
      <section className="rounded-2xl border border-zinc-300 bg-white p-6 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 sm:p-8">
        <h1 className="text-xl font-bold sm:text-2xl">{title}</h1>
        <div className="mt-6 flex flex-wrap gap-3">
          {verifyHref ? (
            <Link href={verifyHref} className={PRIMARY}>
              إكمال توثيق الرخصة
            </Link>
          ) : null}
          {action ? (
            <Link href={action.href} className={PRIMARY}>
              {action.label}
            </Link>
          ) : null}
          <Link href="/pricing" className={PRIMARY}>
            العودة إلى الباقات
          </Link>
        </div>
      </section>
    </Shell>
  );
}

export default async function CheckoutPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const parsed = parseCheckoutQuery(sp.item, sp.billing);
  if (!parsed.ok) return <Notice title={parsed.notForSale ? NOT_FOR_SALE_AR : UNKNOWN_ITEM_AR} />;

  // parseCheckoutQuery accepted only an item on sale, the paid welcome month (gated below) or the extra library seats
  const isLawsOffer = parsed.itemId === LAWS_OFFER_ITEM_ID;
  const item = resolveItem(parsed.itemId)!;
  // l20 (LAWYER30 v3.4): `&coupon=` pre-fills the code box and applies it once
  // (the one-click link of the free month, libraryTrialCheckoutHref); kept
  // through the sign-in redirect. Only a well-formed code is read. v3 §8
  // (12-11): the form writes an accepted code here and takes a removed or
  // used one out (checkoutCouponUrl.ts), so a refresh keeps the box as it was.
  const initialCoupon = normalizeCouponCode(typeof sp.coupon === "string" ? sp.coupon : null);
  // Owner v9 (16 Dec 2026, file 10 §4): the campaign's name and the page he came from, kept through the sign-in redirect
  const carry = checkoutCarry(sp);
  // release 30 (track B): extra named library seats — the count from the link; the price is the server's (below)
  const seatCount = item.kind === "seats" ? parseSeatCountQuery(sp.seats) : null;
  if (item.kind === "seats" && seatCount === null) return <Notice title={LIBRARY_SEATS_BAD_COUNT_AR} />;
  // release 33 (owner v10, R30 Q9): the extra seat this checkout renews, one at a time
  const renewSeatId = item.kind === "seats" ? parseRenewSeatQuery(sp.renew) : null;
  if (renewSeatId === "bad" || (renewSeatId && seatCount !== 1)) return <Notice title={SEAT_RENEWAL_BAD_LINK_AR} />;
  const selfHref = `/checkout?item=${encodeURIComponent(parsed.itemId)}&billing=${parsed.billing}${seatCount ? `&seats=${seatCount}` : ""}${renewSeatId ? `&renew=${renewSeatId}` : ""}${initialCoupon ? `&coupon=${encodeURIComponent(initialCoupon)}` : ""}${carry.query}`;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(selfHref)}`);
  // D6 (owner ٢٩٨): a frozen account (a pending deletion) buys nothing; it
  // opens only /account-frozen. /checkout is not a PROTECTED proxy prefix.
  if (freezeStateFromUser(user).frozen) redirect(ACCOUNT_FROZEN_PATH);

  // Test mode is for platform staff and test accounts only (B1 final review):
  // anyone else sees the gateway as off, exactly as GET /api/v1/payments/status.
  let gatewayOn = false;
  let gatewayTest = false;
  try {
    const gateway = await viewerGatewayState(await getPaymentGatewayStatus(), {
      userId: async () => user.id,
      admin: () => createServiceClient(),
    });
    gatewayOn = gatewayAllowsCheckout(gateway);
    gatewayTest = gateway.status === "test";
  } catch {
    console.error("[checkout] reading the gateway status threw");
  }
  if (!gatewayOn) return <Notice title={MOYASAR_DISABLED_MESSAGE_AR} />;

  // The buyer's own row (RLS lets a user read it). A failed read decides
  // nothing here: the checkout POST reads it again and refuses or prices.
  let userType: string | null = null;
  const { data: profile, error: profileErr } = await supabase
    .from("profiles")
    .select("user_type")
    .eq("id", user.id)
    .maybeSingle();
  if (profileErr) console.warn("[checkout] reading the buyer's account type failed:", profileErr.code);
  const rawType = (profile as { user_type?: unknown } | null)?.user_type;
  if (typeof rawType === "string") userType = rawType;
  // l28 Track O: the paid welcome month — the POST's own gate and stage (checkoutCore 2L,
  // laws_offer_paid_check): Article 18, licence, once, no running library; free → LAWYER30
  let lawsOfferStage: LawsOfferPaidStage | null = null;
  if (isLawsOffer) {
    if (profile && userType !== "lawyer") return <Notice title={LIBRARY_TRIAL_ARTICLE18_AR} />;
    // fix round 1 (review I2a): this page never writes — the buyer's own OPEN earlier order (a reload,
    // a new try) is the POST's to supersede (checkoutCore 2L); a PAID one waiting for its grant is refused
    const rawGate = await readLawsOfferGate(await createServiceClient(), user.id).catch(() => null);
    const gate = rawGate ? lawsOfferGateForDisplay(rawGate) : null;
    if (!gate) return <Notice title={LAWS_OFFER_UNAVAILABLE_AR} />;
    if (!gate.ok) {
      const refusal = lawsOfferGateRefusal(gate, userType);
      return <Notice title={refusal.body.error} verifyHref={refusal.body.verifyHref ?? null} />;
    }
    if (gate.stage === "free") return <Notice title={LAWS_OFFER_FREE_NOW_AR} action={{ href: LAWS_OFFER_PATH, label: "تفعيل الشهر المجاني" }} />;
    if (!isPaidStage(gate.stage)) return <Notice title={NOT_FOR_SALE_AR} />;
    lawsOfferStage = gate.stage;
  }
  if (profile && !buyerAllowed(item, userType)) return <Notice title={AUDIENCE_REFUSED_AR} />;
  // release 30 (track B): seats and firm bundles need the buyer's entity, as the POST reads it (checkoutCore 2s);
  // extra seats are priced from the positions it holds, at 1,990 each for a firm on a running bundle
  // (owner v10, 19 Dec 2026). A failed read shows a notice, never a figure.
  let seatEntityKind: string | null = null;
  let seatPriced: Extract<ReturnType<typeof quoteLibrarySeatsOrder>, { ok: true }> | null = null;
  let seatRenewal: { endsAt: string; lowered: boolean } | null = null;
  if (itemMakesSeats(item)) {
    const seatSvc = await createServiceClient();
    const entity = await readSeatEntity(seatSvc, user.id);
    if (!entity.ok) return <Notice title={entity.missing ? LIBRARY_SEATS_UNAVAILABLE_AR : LIBRARY_SEATS_READ_FAILED_AR} />;
    if (!entity.entity || (item.kind !== "seats" && entity.entity.kind !== "firm")) return <Notice title={LIBRARY_SEATS_NO_ENTITY_AR} />;
    seatEntityKind = entity.entity.kind;
    if (item.kind === "seats" && renewSeatId) {
      // the price the POST will charge (checkoutCore 2s): what the seat was bought at; not due → why, and the way to its page
      const seatsPage = { href: librarySeatsPageFor(seatEntityKind), label: SEATS_PAGE_LABEL_AR };
      const renewals = await readSeatRenewals(seatSvc, entity.entity);
      if (!renewals.ok) return <Notice title={renewals.missing ? SEAT_RENEWAL_UNAVAILABLE_AR : LIBRARY_SEATS_READ_FAILED_AR} action={seatsPage} />;
      const onBundle = await readFirmOnRunningBundle(seatSvc, entity.entity, { testMode: gatewayTest });
      if (onBundle === null) return <Notice title={LIBRARY_SEATS_READ_FAILED_AR} action={seatsPage} />;
      const vatNow = await readVatRegistered(seatSvc).catch(() => null);
      const renewalQuote = quoteSeatRenewal(renewals.seats, renewSeatId, { onBundle, vatPercent: vatPercentFor(vatNow === true) });
      if (!renewalQuote.ok) return <Notice title={renewalQuote.error} action={seatsPage} />;
      seatPriced = renewalQuote;
      seatRenewal = renewalQuote;
    } else if (item.kind === "seats") {
      const held = await readSeatsHeld(seatSvc, entity.entity);
      const onBundle = await readFirmOnRunningBundle(seatSvc, entity.entity, { testMode: gatewayTest });
      if (held === null || onBundle === null) return <Notice title={LIBRARY_SEATS_READ_FAILED_AR} />;
      const vatNow = await readVatRegistered(seatSvc).catch(() => null);
      const seatQuote = quoteLibrarySeatsOrder(held, seatCount, undefined, vatPercentFor(vatNow === true), onBundle ? "firm_bundle" : "ladder");
      if (!seatQuote.ok) {
        return seatQuote.reason === "above_online_max"
          ? <Notice title={librarySeatAboveMaxAr(onBundle ? "firm_bundle" : "ladder")} action={{ href: "/contact", label: "تواصل معنا" }} />
          : <Notice title={LIBRARY_SEATS_BAD_COUNT_AR} />;
      }
      seatPriced = seatQuote;
    }
  }
  // Owner v9 (16 Dec 2026): a founder plan's own sale, as the POST reads it
  // (checkoutCore step 2f). A failed read shows the form: the POST refuses.
  if (isFounderPlan(item) && isFounderPlanCampaignId(item.founderCampaign)) {
    const sale = await readFounderPlanSeats(await createServiceClient());
    const closed = sale.ok ? !founderPlanCheckoutOpen(sale.seats[item.founderCampaign].state) : sale.missing;
    if (closed) return <Notice title={FOUNDER_CLOSED_AR} action={carry.returnTo ? { href: carry.returnTo, label: "العودة إلى صفحة العرض" } : null} />;
  }
  // l16 (A-16 / A-17): an independent consultant is refused the office plans
  // before the card form loads — the POST's rule (checkoutCore step 2c), and a
  // failed read refuses too (fail-closed), never a guess.
  if (userType === "lawyer" && CONSULTANT_REFUSED_PLAN_IDS.has(item.id)) {
    const standing = await readConsultantStanding(supabase, user.id);
    if (standing.readFailed) return <Notice title={CONSULTANT_CHECK_FAILED_AR} />;
    if (standing.scopeKind === "consultant") return <Notice title={CONSULTANT_PLAN_REFUSED_AR} />;
  }
  // l18 (owner ٢٣٩): the founder plan and the professional plans — a pending
  // licence may pay and is told plainly that the plan activates after the
  // approval; an unverified one is sent to verify first (the POST's rule,
  // checkoutCore step 2d); a failed read refuses too, never a guess.
  let licenceHeldNote: string | null = null;
  // v3 §8 row 7: what a 100 % code would get here (licenceFreeCodeDecision, the activation's rule)
  let freeCodeNote: FreeActivationNote | null = null;
  if (userType && licenceGatedPurchase(item, userType)) {
    let facts: Awaited<ReturnType<typeof readLicenceFacts>> = null;
    try {
      facts = await readLicenceFacts(await createServiceClient(), user.id, userType);
    } catch {
      facts = null;
    }
    const licence = licenceCheckoutDecision(userType, facts, { itemKind: item.kind });
    if (licence.ok === false) return <Notice title={licence.error} verifyHref={licence.verifyHref ?? null} />;
    // l18 review: a licence not submitted yet is held too, and asked for
    if (licence.held) {
      licenceHeldNote = licence.submitLicence
        ? userType === "firm" ? LICENCE_HELD_SUBMIT_FIRM_NOTE_AR : LICENCE_HELD_SUBMIT_NOTE_AR
        : LICENCE_HELD_NOTE_AR;
    }
    freeCodeNote = freeCodeNoteFromDecision(licenceFreeCodeDecision(userType, facts));
  }

  // The price the POST will charge now: the launch price while its campaign
  // runs today in Riyadh (owner ٣٠٣), else the listed one. Per request, never cached.
  // l16 (A-01): the VAT state the POST will charge by (a failed read: no VAT sentence; the POST refuses)
  const vatRegistered = await readVatRegistered(await createServiceClient()).catch(() => null);
  const priced = lawsOfferStage
    ? quoteLawsOffer(lawsOfferStage, undefined, vatPercentFor(vatRegistered === true))
    : seatPriced
      ? seatPriced.quote
      : quote(item.id, parsed.billing, undefined, new Date(), vatPercentFor(vatRegistered === true));
  let listed = priced.ok ? priced.netHalalas : item.prices[parsed.billing];
  let launchList = priced.ok && priced.launch ? priced.launch.listNetHalalas : null;
  // l11 O7 (register 49, founder terms ١٢): a top-up bought by a holder of a
  // gated library plan (paid library plan or the founder) says its expiry may
  // lock the library. A failed read shows no extra line.
  let libraryMinPoints: number | null = null;
  // Owner 06 ج6 + ٩٣ (batch l12): a library plan's checkout states the 50-point rule.
  // Batch l14: the ERP + library bundle brings a library grant, so the same rule.
  if (item.kind === "library" || (item.kind === "plan" && item.libraryByBilling)) {
    try {
      libraryMinPoints = await readLibraryMinPoints();
    } catch {
      console.warn("[checkout] reading the library minimum threw");
    }
  }
  if (item.kind === "topup") {
    try {
      const refs = await activeLibraryGrantPlanRefs(user.id);
      // Owner ٢٠١ (أ), batch l14: a running founder-invite trial is outside the gate — no lock line.
      if (refs?.some((r) => GATED_LIBRARY_PLAN_REFS.includes(r))) {
        const trial = refs.includes(FOUNDER_INVITE_TRIAL_PLAN_REF) && (await hasActiveFounderInviteTrial(user.id));
        if (!trial) libraryMinPoints = await readLibraryMinPoints();
      }
    } catch {
      console.warn("[checkout] reading the library grants threw");
    }
  }
  // L-08 (owner package 12-10): a library pass bought while a library grant
  // runs starts when the latest one ends (library_grant_access stacks it) —
  // said before paying. D2 (owner 12-11): for every length, a shorter pass
  // too, with its start AND end dates. Never the laws offer. A failed read
  // shows nothing extra.
  let libraryStacksAfter: string | null = null;
  if (item.kind === "library" && !isLawsOffer) {
    try {
      const stackNow = new Date();
      const lib = await readFreeLibraryHolds(await createServiceClient(), user.id, stackNow);
      if (lib.ok) libraryStacksAfter = libraryStacksAfterAr(lib.latestEndsAt, item.libraryDays ?? Number.NaN, stackNow);
    } catch {
      console.warn("[checkout] reading the library grants for the start date threw");
    }
  }
  const itemNotes = [
    ...checkoutItemNotes(item, {
      libraryMinPoints,
      libraryQuestionPoints: aiToolPointRange("library-assistant")[1],
      billing: parsed.billing,
    }),
    // release 30 (track B): positions and prices, the seat's period, OWN16-15's notice before paying
    ...librarySeatCheckoutNotes(item, { billing: parsed.billing, entityKind: seatEntityKind, lines: seatPriced?.lines, renewal: seatRenewal }),
  ];
  // l18 (٢٣٩): a pending licence — the plan activates after the approval
  const notes = licenceHeldNote ? [licenceHeldNote, ...itemNotes] : itemNotes;

  // l6-pay: before paying, what the POST will take off — the same server
  // functions checkout prices with (upgradeProration / founderDiscount). A
  // downgrade is refused here as it is there. A failed read shows nothing
  // extra: the POST decides (and refuses rather than guess). Never for the
  // founder membership.
  let creditHalalas = 0;
  // release 30 review M2: the credit of a firm bundle is its office part; its seat keeps running
  let creditSeatKept = false;
  // owner v10 (19 Dec 2026, R30 Q10): the firm's bundle on its own plain plan — it and its named seat start the day it is paid
  let creditStartsSeat = false;
  // 19 Dec 2026: that plain plan covers the whole price — nothing comes off and the bundle starts on this day
  let bundleWaitsUntil: string | null = null;
  let upgradeCredit: Extract<UpgradeDecision, { kind: "credit" }> | null = null;
  let founderHalalas = 0;
  let founderBps: number | undefined;
  // Review m1: the refusal is shown INSIDE the section, never as a whole-page
  // notice — a higher plan granted by a code on this page makes the refreshed
  // page answer «downgrade», and the notice used to unmount the form and its
  // success card. MoyasarCheckout shows the success card first, else this.
  let upgradeRefusal: string | null = null;
  if (priced.ok && item.kind === "plan" && item.tier) {
    try {
      const held = await readUpgrade(await createServiceClient(), { userId: user.id, tier: item.tier, itemId: item.id, now: new Date(), ranks: TIER_RANK });
      if (held?.kind === "refused") upgradeRefusal = held.error;
      if (held?.kind === "credit") upgradeCredit = held;
    } catch {
      console.warn("[checkout] reading the held plans threw");
    }
  }
  if (priced.ok && !lawsOfferStage && founderDiscountApplies(item.kind)) {
    try {
      const svc = await createServiceClient();
      if (!isFounderPlan(item) && (await founderDiscountDue(svc, user.id, item.kind, new Date())) === true) {
        // the founder_topup_discount_bps rate, within founder_topup_discount_expires (l8: the membership year).
        // l9 (register 14 items 29 / 32): top-ups AND plans / library; off the LISTED price, and only when it
        // saves more than a running launch price — never both (checkoutCore 3c does the same)
        founderBps = await founderDiscountBps(svc);
        const listNet = priced.launch ? priced.launch.listNetHalalas : priced.netHalalas;
        const fd = founderDiscountHalalas(listNet, founderBps);
        if (fd > listNet - priced.netHalalas) {
          founderHalalas = fd;
          listed = listNet;
          launchList = null;
        }
      }
    } catch {
      console.warn("[checkout] reading the founder seat threw");
    }
  }
  // the credit at the price the POST will charge, the founder discount taken off first (checkoutCore 3c, 3d)
  if (priced.ok && upgradeCredit) {
    const fit = creditAtPrice(upgradeCredit, founderHalalas > 0 && listed !== undefined ? listed - founderHalalas : priced.netHalalas);
    if (fit === "too_big") upgradeRefusal = UPGRADE_CREDIT_TOO_BIG_AR;
    if (fit === "waits") bundleWaitsUntil = upgradeCredit.waitsUntil ?? null;
    if (fit === "applies") {
      creditHalalas = upgradeCredit.creditHalalas;
      creditSeatKept = upgradeCredit.parts.some((p) => p.seatKept === true);
      creditStartsSeat = upgradeCredit.parts.some((p) => p.samePlan === true);
    }
  }
  // Owner v9 (16 Dec 2026, decision 12): a top-up's terms as the POST decides
  // them (readTopupTerms, checkoutCore 3e) — the yearly subscriber's percent,
  // whether the founder discount or the bonus stands, and the total points. A
  // failed read shows nothing extra: the POST refuses rather than guess.
  let annualDiscount: TopupTerms["annual"] = null;
  let topupPointsAr: string | null = null;
  let topupTitleAr: string | null = null;
  const pack = bookEntry(item.id);
  if (priced.ok && item.kind === "topup" && typeof item.points === "number" && pack) {
    try {
      const svc = await createServiceClient();
      const terms = await readTopupTerms(svc, {
        userId: user.id,
        packId: item.id,
        netHalalas: priced.netHalalas,
        points: item.points,
        founderHalalas,
        now: new Date(),
      });
      if (terms !== "failed") {
        founderHalalas = terms.founderHalalas;
        annualDiscount = terms.annual;
        const granted = { ...pack, points: terms.grant.points };
        topupPointsAr = topupPointsText(granted, "ar");
        topupTitleAr = topupLabelAr(granted);
        if (terms.annual) listed = priced.netHalalas - terms.annual.discountHalalas;
      }
    } catch {
      console.warn("[checkout] reading the top-up's terms threw");
    }
  }
  const listBefore = annualDiscount && priced.ok ? priced.netHalalas : launchList;

  let couponsReady = false;
  // no coupon ever applies to a point top-up or the founder membership (couponFieldShown)
  if (item.kind !== "topup" && item.kind !== "membership" && !isFounderPlan(item)) {
    try {
      couponsReady = await couponsAvailable(await createServiceClient());
    } catch {
      couponsReady = false;
    }
  }

  // v3 §8 row 7 (12-11): the free month's note in the code box is the redemption's own answer for
  // this account — verified: now; under review: after the approval; not submitted: the step and its
  // link; not a practising lawyer: Article 18. A failed read: the condition only (freeActivationNoteFor).
  // v3b (owner package v3, N-07): and once per lawyer — the welcome offer already taken, or a running
  // library, is told so (never «فوراً»); a failed read of those facts: the condition only.
  let trialNote: FreeActivationNote | null = null;
  if (userType && item.kind === "library" && couponFieldShown(item, couponsReady)) {
    if (userType !== "lawyer") {
      trialNote = libraryTrialNoteFor(userType, null);
    } else {
      try {
        const admin = await createServiceClient();
        const [{ data: lawyerRow, error: lawyerErr }, welcomeFacts] = await Promise.all([
          admin
            .from("lawyer_profiles")
            .select("practice_kind, verification_status")
            .eq("user_id", user.id)
            .maybeSingle(),
          readWelcomeOfferFacts(admin, user.id, new Date()),
        ]);
        if (lawyerErr) console.warn("[checkout] reading the licence for the free month's note failed:", lawyerErr.code);
        else trialNote = libraryTrialNoteFor(userType, lawyerRow as { practice_kind?: unknown; verification_status?: unknown } | null, welcomeFacts);
      } catch {
        trialNote = null;
      }
    }
  }

  return (
    <Shell>
      {/* l9 (owner register 14 item 20, file 16): the active offer at the top
          of the payment page, as on /pricing — only where checkout is open
          (never on the gateway-off or refusal notices above). */}
      {/* l11 O9: only this item's offers and the general ones. */}
      {/* review m1: not over a held-plan refusal either (the slot stays, so the form below keeps its state) */}
      {upgradeRefusal === null ? <OffersList variant="checkout" itemId={parsed.itemId} /> : null}
      <section className="rounded-2xl border border-zinc-200 bg-white p-6 text-zinc-900 shadow-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 sm:p-8">
        <CheckoutActivationProvider>
        <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">إتمام الدفع</p>
        <h1 className="mt-1 text-xl font-bold sm:text-2xl">{topupTitleAr ?? item.labelAr}</h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{billingLabelAr(parsed.billing)}</p>

        {/* D1 (2026-12-07): after a free activation the price, its notes and the consent line go — only the success card stays */}
        <HideWhenActivated hidden={upgradeRefusal !== null}>
        {listed !== undefined ? (
          <p className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            {listBefore !== null ? (
              <span className="text-base font-semibold text-zinc-500 line-through dark:text-zinc-400">{formatHalalas(listBefore)}</span>
            ) : null}
            <span className="text-2xl font-extrabold text-[#0B3D2E] dark:text-[#C8A762]">{formatHalalas(listed)}</span>
            {launchList !== null ? (
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">سعر التدشين</span>
            ) : null}
          </p>
        ) : null}
        {listedVatNotice(item, vatRegistered) ? (
          <p className="mt-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">{listedVatNotice(item, vatRegistered)}</p>
        ) : null}
        {creditHalalas > 0 ? (
          <p className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
            {upgradeCreditLineAr(creditHalalas)} — بحسب الأيام المتبقية منها، {upgradeStartsTodayAr(creditStartsSeat)}
            {creditSeatKept ? <span className="mt-1 block text-xs font-medium">{upgradeCreditSeatNoteAr}</span> : null}
          </p>
        ) : null}
        {bundleWaitsUntil ? (
          <p className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
            {upgradeWaitsLineAr(bundleWaitsUntil)}
          </p>
        ) : null}
        {founderHalalas > 0 ? (
          <p className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
            {founderDiscountLabelAr(founderBps)}: − {formatHalalas(founderHalalas)}
          </p>
        ) : null}
        {annualDiscount ? (
          <p className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
            {annualTopupDiscountLabelAr(annualDiscount.pct)}: − {formatHalalas(annualDiscount.discountHalalas)}
          </p>
        ) : null}
        {topupPointsAr ? (
          <p className="mt-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100">النقاط التي تُضاف إلى رصيدك: {topupPointsAr}</p>
        ) : null}
        {libraryStacksAfter ? (
          <p className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
            {libraryStacksAfter}
          </p>
        ) : null}

        {notes.length > 0 ? (
          <ul className="mt-5 space-y-2 text-sm text-zinc-700 dark:text-zinc-300">
            {notes.map((note) => (
              <li key={note} className="flex items-start gap-2">
                <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#C8A762]" />
                <span>{note}</span>
              </li>
            ))}
          </ul>
        ) : null}
        </HideWhenActivated>

        <div className="mt-7">
          {/* v3 §8 (12-11): keyed on the item and billing only — the form writes its own
              code to `coupon=`, and a new code from a link is a new prop it previews */}
          <MoyasarCheckout
            key={`${parsed.itemId}|${parsed.billing}|${seatCount ?? ""}|${renewSeatId ?? ""}`}
            itemId={parsed.itemId}
            billing={parsed.billing}
            couponsEnabled={couponFieldShown(item, couponsReady)}
            initialCoupon={couponFieldShown(item, couponsReady) ? initialCoupon : null}
            founderTermsVersion={item.kind === "membership" ? FOUNDER_TERMS_VERSION : null}
            captchaRequired={item.kind === "membership" || isFounderPlan(item)}
            refusedAr={upgradeRefusal}
            freeActivationNotes={{ trial: trialNote, code: freeCodeNote }}
            seatCount={seatCount}
            renewSeatId={renewSeatId}
          />
        </div>

        {/* Controller ruling (Task 7 fix round 1): one line, no checkbox. */}
        <HideWhenActivated hidden={upgradeRefusal !== null}>
        <p className="mt-5 text-xs leading-6 text-zinc-600 dark:text-zinc-400">
          بإتمام الدفع فإنك توافق على{" "}
          <Link href="/terms" className="font-semibold underline underline-offset-2">
            الشروط والأحكام
          </Link>{" "}
          و
          <Link href="/refund-policy" className="font-semibold underline underline-offset-2">
            سياسة الاسترداد
          </Link>
        </p>
        {carry.returnTo ? (
          <Link href={carry.returnTo} className="mt-4 inline-flex min-h-[44px] items-center text-sm font-bold text-[#0B3D2E] underline underline-offset-4 dark:text-[#C8A762]">
            العودة إلى الصفحة السابقة
          </Link>
        ) : null}
        </HideWhenActivated>
        </CheckoutActivationProvider>
      </section>
    </Shell>
  );
}
