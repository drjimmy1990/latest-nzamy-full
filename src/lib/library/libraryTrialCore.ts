/**
 * libraryTrialCore.ts — the LAWYER30 free library month (owner package of
 * 28 Nov 2026, LAWYER30 spec v3.4 §1–§4, T-LIB30-02..06; batch l20 «campaign»).
 *
 * The rule in one place:
 *   - the code and its campaign live in public.verified_library_trial_campaign
 *     (20261215_10) — never in code (couponCodeLiterals.test.ts): an admin
 *     opens, closes or renames it there;
 *   - it applies to ONE item, the campaign's plan (lib-m1, billed once), and
 *     brings it to 0 SAR at /checkout with no card and no Moyasar call
 *     (spec §1.1); any other item → «كود الخصم لا ينطبق على هذا المنتج»
 *     (T-LIB30-04). The ordinary coupon rules (couponRules.ts, the row's
 *     max_discount_pct, 25 % by default) are not touched (spec §1.2);
 *   - a verified PRACTISING lawyer only (Article 18 of the Law of Practice):
 *     a consultant, an individual, a firm, a company, a government body, an
 *     NGO, a provider → the owner's Article 18 sentence and a link to his own
 *     /pricing tab (T-LIB30-03), server-side here and in the SQL;
 *   - once per lawyer per campaign; nothing paid; no auto-renewal;
 *   - the grant itself is ONE SQL call, public.redeem_verified_lawyer_trial_coupon
 *     (SECURITY DEFINER, service role only): window, cap, Article 18, licence,
 *     once, no running library, then the pass (library_grant_access 'lib-m1'
 *     'campaign_trial') and — only when fewer than 5 welcome questions are
 *     left — 25 library-assistant points (spec option 1: no double grant).
 *
 * Entry points (the coupons builder calls these by NAME only):
 *   redeemLibraryTrialWith(deps, input)  the redemption (checkout step 2t,
 *                                       and any code box that receives the code)
 *   findLibraryTrialCampaign(admin, code)  is this code a trial code?
 *   LIBRARY_TRIAL_CHECKOUT_HREF            the one-click checkout for it
 *
 * Pure: relative imports only (type-only for Supabase), so `node --test` loads it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { COUPON_INVALID_AR, COUPON_NOT_FOR_ITEM_AR } from "../payments/couponRules.ts";
import { USER_TYPE_TO_AUDIENCE } from "../pricing/audienceForUserType.ts";
import { LICENCE_VERIFY_HREF } from "../auth/verifiedProvider.ts";
import { isPaidStage, type LawsOfferStage } from "../campaigns/lawsOfferStage.ts";
import { readLicencePhotoOnFile, statusWithLicencePhoto } from "../lawyerSignup/licencePhoto.ts";

/** The campaign's plan — the only item the code applies to (spec §2.1). */
export const LIBRARY_TRIAL_PLAN_REF = "lib-m1";
export const LIBRARY_TRIAL_BILLING = "once";

/**
 * The owner's Article 18 sentence (spec §2.4), word for word.
 */
export const LIBRARY_TRIAL_ARTICLE18_AR =
  "هذا العرض مخصّص حصراً للمحامين المرخّصين الممارسين التزاماً بالمادة ١٨ من نظام المحاماة السعودي.";
export const LIBRARY_TRIAL_ARTICLE18_CODE = "trial_not_advocate";
export const LIBRARY_TRIAL_CLOSED_AR = "انتهت موجة الشهر المجاني، ولا يمكن تفعيل العرض الآن.";
export const LIBRARY_TRIAL_ALREADY_AR = "سبق أن فعّلت الشهر المجاني للمكتبة على حسابك؛ العرض مرة واحدة لكل محامٍ.";
export const LIBRARY_TRIAL_FULL_AR = "اكتمل عدد المستفيدين من الشهر المجاني في هذه الموجة.";
export const LIBRARY_TRIAL_ACTIVE_AR =
  "لديك اشتراك سارٍ في المكتبة القانونية، والشهر المجاني للمحامين الذين لا يملكون اشتراكاً في المكتبة.";
export const LIBRARY_TRIAL_VERIFY_AR =
  "يُفعَّل الشهر المجاني بعد اعتماد توثيق رخصتك: ارفع رخصتك من صفحة توثيق الترخيص، وبعد اعتمادها فعّل العرض بنقرة واحدة.";
export const LIBRARY_TRIAL_VERIFY_PENDING_AR =
  "رخصتك قيد المراجعة لدى فريق المنصة؛ يُفعَّل الشهر المجاني بنقرة واحدة فور اعتماد التوثيق.";
export const LIBRARY_TRIAL_VERIFY_CODE = "trial_licence_required";
export const LIBRARY_TRIAL_UNAVAILABLE_AR = "تفعيل الشهر المجاني غير متاح حالياً، حاول مرة أخرى بعد قليل.";
/** Under the figures at /checkout when the code is the free month (spec §1.1). */
export const LIBRARY_TRIAL_NOTE_AR =
  "الشهر المجاني للمحامين الموثّقين: يُفعَّل فوراً دون بطاقة ودون دفع، وينتهي بعد ٣٠ يوماً دون أي تجديد تلقائي.";
/** Where the licence is verified (the same page licenceGate.ts sends to). */
export const LIBRARY_TRIAL_VERIFY_HREF = LICENCE_VERIFY_HREF;

/** The one-click checkout of the free month, with the campaign's code. */
export function libraryTrialCheckoutHref(code: string): string {
  return `/checkout?item=${LIBRARY_TRIAL_PLAN_REF}&billing=${LIBRARY_TRIAL_BILLING}&coupon=${encodeURIComponent(code)}`;
}

/**
 * The /pricing tab of the refused account (spec: «/pricing?tab=<role>»). The
 * page's real query parameter is `audience` (src/app/pricing/page.tsx); a
 * consultant is a `lawyer` account and stays on the lawyers tab.
 */
export function libraryTrialPricingHref(userType: string | null | undefined): string {
  const tab = typeof userType === "string" && Object.hasOwn(USER_TYPE_TO_AUDIENCE, userType)
    ? USER_TYPE_TO_AUDIENCE[userType as keyof typeof USER_TYPE_TO_AUDIENCE]
    : null;
  return tab ? `/pricing?audience=${tab}` : "/pricing";
}

// ── the campaign row ────────────────────────────────────────────────────────

export interface LibraryTrialCampaignRow {
  id: string;
  slug: string;
  coupon_code: string;
  plan_ref: string;
  trial_days: number;
  fallback_ai_points: number;
  starts_at: string;
  ends_at: string;
  max_redemptions: number | null;
  is_active: boolean;
}

export const LIBRARY_TRIAL_CAMPAIGN_COLUMNS =
  "id, slug, coupon_code, plan_ref, trial_days, fallback_ai_points, starts_at, ends_at, max_redemptions, is_active";

/**
 * l28 fix round 1 (review I3): the /laws-offer STAGE is the single source of
 * truth — in paid150 / paid300 the LAWYER30 row reads as not active whatever
 * it says (a stray re-run of 20261220_11 / 20261224_10, a hand edit), as the
 * redeem function refuses it then (20261229_10). Free and legacy: the row as
 * it is. Never mutates the row.
 */
export function libraryTrialRowForStage<T>(row: T, stage: LawsOfferStage): T {
  if (!isPaidStage(stage) || !row || typeof row !== "object") return row;
  return { ...row, is_active: false };
}

/** The campaign runs at `now`: active, started, not ended (the SQL's own test). */
export function libraryTrialCampaignOpen(row: Pick<LibraryTrialCampaignRow, "is_active" | "starts_at" | "ends_at"> | null, now: Date): boolean {
  if (!row || row.is_active !== true) return false;
  const s = Date.parse(row.starts_at);
  const e = Date.parse(row.ends_at);
  const t = now.getTime();
  return Number.isFinite(s) && Number.isFinite(e) && s <= t && t < e;
}

const MISSING = new Set(["42P01", "PGRST205", "42883", "PGRST202"]);

/**
 * The campaign whose code is `code` (already normalised: upper-case,
 * couponRules.normalizeCouponCode), open or not — a closed campaign's code is
 * still answered as the free month («انتهت موجة الشهر المجاني»), never sent
 * on to the ordinary coupons. `missing`: 20261215_10 has not run.
 */
export async function findLibraryTrialCampaign(
  admin: SupabaseClient,
  code: string,
): Promise<{ row: LibraryTrialCampaignRow | null; missing?: true; failed?: true }> {
  try {
    const { data, error } = await admin
      .from("verified_library_trial_campaign")
      .select(LIBRARY_TRIAL_CAMPAIGN_COLUMNS)
      .eq("coupon_code", code)
      .limit(1);
    if (error) {
      if (MISSING.has(error.code ?? "")) return { row: null, missing: true };
      console.error("[library-trial] campaign read failed:", error.code);
      return { row: null, failed: true };
    }
    const row = Array.isArray(data) && data.length > 0 ? (data[0] as LibraryTrialCampaignRow) : null;
    return { row };
  } catch {
    return { row: null, failed: true };
  }
}

/** The campaign the countdown and the landing page show: the newest open one, else the newest. */
export function pickShownCampaign(rows: readonly LibraryTrialCampaignRow[], now: Date): LibraryTrialCampaignRow | null {
  const open = rows.filter((r) => libraryTrialCampaignOpen(r, now));
  const pool = open.length > 0 ? open : [];
  if (pool.length === 0) return null;
  return [...pool].sort((a, b) => Date.parse(b.starts_at) - Date.parse(a.starts_at))[0];
}

/**
 * The running campaign as a view (used by GET /api/v1/library/trial; the
 * public countdown route GET /api/v1/campaigns/library-trial is campaignui's):
 * what a visitor may know about the running campaign (the SERVER's clock,
 * spec §2.6) — the code (it is advertised), its end, the plan and the
 * server's now. Nothing per user.
 */
export interface ActiveLibraryTrialView {
  active: true;
  slug: string;
  couponCode: string;
  planRef: string;
  trialDays: number;
  endsAt: string;
  serverNow: string;
  checkoutHref: string;
}

export function activeLibraryTrialView(row: LibraryTrialCampaignRow | null, now: Date): ActiveLibraryTrialView | { active: false; serverNow: string } {
  if (!row || !libraryTrialCampaignOpen(row, now)) return { active: false, serverNow: now.toISOString() };
  return {
    active: true,
    slug: row.slug,
    couponCode: row.coupon_code,
    planRef: row.plan_ref,
    trialDays: row.trial_days,
    endsAt: new Date(Date.parse(row.ends_at)).toISOString(),
    serverNow: now.toISOString(),
    checkoutHref: libraryTrialCheckoutHref(row.coupon_code),
  };
}

// ── who may take it (the page's states, spec §3 «/laws-offer») ─────────────

export type LibraryTrialState =
  | "closed"          // no open campaign
  | "guest"           // state 1: a visitor — sign up / sign in
  | "ineligible"      // state 5: not a practising lawyer (Article 18)
  | "verify"          // state 2: a practising lawyer whose licence is not verified
  | "eligible"        // state 3: one click, no card
  | "trial_active"    // state 4: his free month runs
  | "redeemed"        // he took this campaign's month before (it ended)
  | "library_active"; // a paying / founder subscriber — no offer

export interface LibraryTrialFacts {
  signedIn: boolean;
  userType: string | null;
  /** lawyer_profiles.practice_kind; null when there is no lawyer row. */
  practiceKind: string | null;
  /** lawyer_profiles.verification_status; null when there is no lawyer row. */
  verificationStatus: string | null;
  /** His redemption of this campaign: its pass's end, or null. */
  redemptionEndsAt: string | null;
  /** Any running library grant (paid, founder, trial). */
  libraryActive: boolean;
}

/** The SQL's order: window → Article 18 → licence → once → running library. */
export function libraryTrialState(campaignOpen: boolean, facts: LibraryTrialFacts, now: Date): LibraryTrialState {
  if (facts.redemptionEndsAt !== null) {
    const end = Date.parse(facts.redemptionEndsAt);
    return Number.isFinite(end) && end > now.getTime() ? "trial_active" : "redeemed";
  }
  if (!campaignOpen) return "closed";
  if (!facts.signedIn) return "guest";
  if (facts.userType !== "lawyer" || (facts.practiceKind ?? "advocate") !== "advocate") return "ineligible";
  if (facts.verificationStatus !== "verified") return "verify";
  if (facts.libraryActive) return "library_active";
  return "eligible";
}

// ── the redemption ──────────────────────────────────────────────────────────

export interface LibraryTrialActivation {
  redemptionId: string;
  campaign: string;
  couponCode: string;
  planRef: string;
  labelAr: string;
  trialDays: number;
  startsAt: string;
  endsAt: string;
  /** The listed net the month is worth (lib-m1, halalas) — «وفّرت». */
  listNet: number;
  /** Welcome questions still free on the account. */
  freeQuestionsLeft: number;
  /** Library-assistant points this redemption added (0 or 25). */
  fallbackPoints: number;
  /**
   * l21 (owner v4.5 file 03 §2, SQL 20261220_20): the redemption also gave
   * the lawyer ONE free memo of any kind (not to a founder, never twice).
   */
  freeMemo: boolean;
}

export type LibraryTrialReply =
  | { status: 201; body: { trialActivation: LibraryTrialActivation } }
  | { status: 400 | 403 | 409 | 503; body: { error: string; code?: string; pricingHref?: string; verifyHref?: string } };

const fail = (status: 400 | 403 | 409 | 503, error: string, extra: { code?: string; pricingHref?: string; verifyHref?: string } = {}): LibraryTrialReply =>
  ({ status, body: { error, ...extra } });

/** The Article 18 refusal, with the account's own /pricing tab. */
export function libraryTrialArticle18Reply(userType: string | null | undefined): LibraryTrialReply {
  return fail(403, LIBRARY_TRIAL_ARTICLE18_AR, { code: LIBRARY_TRIAL_ARTICLE18_CODE, pricingHref: libraryTrialPricingHref(userType) });
}

/** The function's jsonb answer → the reply. Anything unexpected is a 503 (never a guess). */
export function libraryTrialReplyFromAnswer(
  data: unknown,
  ctx: { userType: string | null; labelAr: string; listNet: number },
): LibraryTrialReply {
  if (!data || typeof data !== "object" || Array.isArray(data)) return fail(503, LIBRARY_TRIAL_UNAVAILABLE_AR);
  const a = data as Record<string, unknown>;
  if (a.ok === true) {
    const str = (v: unknown) => (typeof v === "string" && v ? v : null);
    const int = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null);
    const id = str(a.redemption_id);
    const startsAt = str(a.starts_at);
    const endsAt = str(a.ends_at);
    const days = int(a.trial_days);
    if (!id || !/^[0-9a-f-]{36}$/i.test(id) || !startsAt || !endsAt || !days || !Number.isFinite(Date.parse(endsAt))) {
      return fail(503, LIBRARY_TRIAL_UNAVAILABLE_AR);
    }
    return {
      status: 201,
      body: {
        trialActivation: {
          redemptionId: id,
          campaign: str(a.campaign) ?? "",
          couponCode: str(a.coupon_code) ?? "",
          planRef: str(a.plan_ref) ?? LIBRARY_TRIAL_PLAN_REF,
          labelAr: ctx.labelAr,
          trialDays: days,
          startsAt,
          endsAt,
          listNet: ctx.listNet,
          freeQuestionsLeft: int(a.free_questions_left) ?? 0,
          fallbackPoints: int(a.fallback_points) ?? 0,
          freeMemo: a.free_memo === true,
        },
      },
    };
  }
  switch (a.error) {
    // spec v3.4 §4's name (the coupons builder's code box reads it): reason closed | invalid
    case "campaign_closed_or_invalid_coupon":
      return a.reason === "closed" ? fail(409, LIBRARY_TRIAL_CLOSED_AR, { code: "trial_closed" }) : fail(400, COUPON_INVALID_AR);
    case "invalid_coupon":
      return fail(400, COUPON_INVALID_AR);
    case "campaign_closed":
      return fail(409, LIBRARY_TRIAL_CLOSED_AR, { code: "trial_closed" });
    case "not_advocate_lawyer":
      return libraryTrialArticle18Reply(typeof a.user_type === "string" ? a.user_type : ctx.userType);
    case "license_verification_required":
      return fail(403, a.verification_status === "pending" ? LIBRARY_TRIAL_VERIFY_PENDING_AR : LIBRARY_TRIAL_VERIFY_AR, {
        code: LIBRARY_TRIAL_VERIFY_CODE,
        ...(a.verification_status === "pending" ? {} : { verifyHref: LIBRARY_TRIAL_VERIFY_HREF }),
      });
    case "already_redeemed":
      return fail(409, LIBRARY_TRIAL_ALREADY_AR, { code: "trial_already_redeemed" });
    case "campaign_full":
      return fail(409, LIBRARY_TRIAL_FULL_AR, { code: "trial_full" });
    case "library_active":
      return fail(409, LIBRARY_TRIAL_ACTIVE_AR, { code: "trial_library_active" });
    default:
      return fail(503, LIBRARY_TRIAL_UNAVAILABLE_AR);
  }
}

/** Attribution as typed in the landing link (utm_source / utm_campaign / ctwa_clid), trimmed and bounded. */
export interface LibraryTrialAttribution {
  utmSource?: string | null;
  utmCampaign?: string | null;
  ctwaClid?: string | null;
}

function cleanAttr(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (!t || t.length > max || !/^[\w.\-:~]+$/.test(t)) return null;
  return t;
}

export interface LibraryTrialDeps {
  admin: SupabaseClient;
  /**
   * The test-account rule (freeActivationCore.testAccountActivationRefusal):
   * null = go on. Passed in so this module stays free of the payments graph.
   */
  testAccountRefusal?: (userId: string) => Promise<{ status: 403 | 503; error: string } | null>;
}

export interface LibraryTrialInput {
  userId: string;
  userType: string | null;
  code: string;
  campaign: LibraryTrialCampaignRow;
  /** The plan's label and listed net (the price book's lib-m1). */
  labelAr: string;
  listNet: number;
  attribution?: LibraryTrialAttribution;
}

/**
 * The free month, end to end: Article 18 first (no read, no write for a
 * non-lawyer), the test-account rule, then the SQL. A missing function
 * (20261215_10 not run) → 503 «غير متاح حالياً», nothing granted.
 */
export async function redeemLibraryTrialWith(deps: LibraryTrialDeps, input: LibraryTrialInput): Promise<LibraryTrialReply> {
  if (input.userType !== "lawyer") return libraryTrialArticle18Reply(input.userType);
  if (deps.testAccountRefusal) {
    const refusal = await deps.testAccountRefusal(input.userId);
    if (refusal) return fail(refusal.status, refusal.error);
  }
  const attr = input.attribution ?? {};
  try {
    const { data, error } = await deps.admin.rpc("redeem_verified_lawyer_trial_coupon", {
      p_user_id: input.userId,
      p_coupon: input.code,
      p_utm_source: cleanAttr(attr.utmSource, 100),
      p_utm_campaign: cleanAttr(attr.utmCampaign, 100),
      p_ctwa_clid: cleanAttr(attr.ctwaClid, 200),
    });
    if (error) {
      if (!MISSING.has(error.code ?? "")) console.error("[library-trial] redeem failed:", error.code);
      return fail(503, LIBRARY_TRIAL_UNAVAILABLE_AR);
    }
    // Merge review I-3: «pending» with no licence photo on file asks for the
    // photo (with the verify link), not «قيد المراجعة» (statusWithLicencePhoto).
    const a = data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
    const answer =
      a && a.error === "license_verification_required" && a.verification_status === "pending"
        ? { ...a, verification_status: statusWithLicencePhoto("pending", await readLicencePhotoOnFile(deps.admin, input.userId).catch(() => null)) }
        : data;
    return libraryTrialReplyFromAnswer(answer, { userType: input.userType, labelAr: input.labelAr, listNet: input.listNet });
  } catch {
    return fail(503, LIBRARY_TRIAL_UNAVAILABLE_AR);
  }
}

/**
 * The /checkout preview of the code (POST /api/v1/coupons/validate): the
 * free month on its own item → listNet → 100 % → 0 (freeActivation: true,
 * trial: true); another item → not for this item; a non-lawyer → Article 18;
 * a closed campaign → closed. The licence and the once-only rule are the
 * redemption's to answer (the SQL), so the preview never claims more.
 */
export function libraryTrialPreview(
  campaign: LibraryTrialCampaignRow,
  ctx: {
    itemId: string;
    billing: string;
    userType: string | null;
    listNet: number | null;
    now: Date;
    /** L-23: the caller's refusal naming the campaign's plan (couponWrongPlace.trialWrongPlaceReply); else the generic sentence. */
    notForItem?: { error: string; code?: string; href?: string; hrefLabel?: string };
  },
):
  | { status: 200; body: { code: string; quote: { listNet: number; discount: number; net: number; vat: number; total: number }; freeActivation: true; trial: true } }
  | { status: 400 | 403 | 409 | 503; body: { error: string; code?: string; pricingHref?: string; href?: string; hrefLabel?: string } } {
  if (ctx.itemId !== campaign.plan_ref || ctx.billing !== LIBRARY_TRIAL_BILLING) return { status: 400, body: ctx.notForItem ?? { error: COUPON_NOT_FOR_ITEM_AR } };
  if (!libraryTrialCampaignOpen(campaign, ctx.now)) return { status: 409, body: { error: LIBRARY_TRIAL_CLOSED_AR, code: "trial_closed" } };
  if (ctx.userType !== "lawyer") {
    return { status: 403, body: { error: LIBRARY_TRIAL_ARTICLE18_AR, code: LIBRARY_TRIAL_ARTICLE18_CODE, pricingHref: libraryTrialPricingHref(ctx.userType) } };
  }
  if (typeof ctx.listNet !== "number" || !Number.isSafeInteger(ctx.listNet) || ctx.listNet <= 0) {
    return { status: 503, body: { error: LIBRARY_TRIAL_UNAVAILABLE_AR } };
  }
  return {
    status: 200,
    body: {
      code: campaign.coupon_code,
      quote: { listNet: ctx.listNet, discount: ctx.listNet, net: 0, vat: 0, total: 0 },
      freeActivation: true,
      trial: true,
    },
  };
}
