import { NextRequest, NextResponse } from "next/server";
import { dbErrorJson } from "@/lib/api/dbError";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { adminSettingVisible } from "@/lib/marketing/libraryCounter";
import { readLiveGatewayActor } from "@/lib/payments/liveGatewayActorServer";
import { logAdminAction } from "@/lib/auth/adminAudit";
import {
  founderCampaignSettingIssue,
  founderCapacityLiteralIssue,
  mergeFounderCampaignSetting,
} from "@/lib/pricing/campaigns";
import { aiToolsSettingIssue } from "@/lib/ai/aiToolsConfig";
import { AI_MODEL_SETTING, aiModelSettingIssue } from "@/lib/ai/aiModel";
import { annualTopupDiscountIssue } from "@/lib/payments/annualTopupDiscount";
import { founderDiscountExpiresIssue, isFounderDiscountBps } from "@/lib/payments/founderDiscount";
import { firmExtraSeatPriceIssue } from "@/lib/pricing/firmSeats";
import { founderRenewalIssue } from "@/lib/membership/founderRenewal";
import { freeQuestionsIssue, giftValidDaysIssue, libraryPlanPointsIssue, minTopupIssue } from "@/lib/points/pointsSettings";
import { founderBonusRuleIssue, topupBonusIssue } from "@/lib/payments/topupBonus";
import { draftPricesIssue } from "@/lib/ai/draftKinds";
import { AI_TOOLS } from "@/lib/ai/tools";
import { SIMPLE_CONTRACT_PRICE_KEY, simpleContractPriceIssue } from "@/lib/ai/simpleContract";
import { SECTION_EDITS_SETTING_KEY, sectionEditsIncludedIssue } from "@/lib/ai/sectionEdits";
import {
  SAMPLE_VAT_LIVE_SAVE_AR,
  billingCompanyHasSampleVat,
  billingCompanySettingIssue,
  isBillingCompanyComplete,
  paymentsGatewaySettingIssue,
  type LiveGatewayActor,
} from "@/lib/payments/moyasarConfig";
import { feqhFreePagesIssue, libraryPublicProtectionIssue, publicRulingsIssue } from "@/lib/library/publicGuard";
import { libraryMinPointsIssue } from "@/lib/library/pointsGate";
import { summariesReviewedOnlyIssue } from "@/lib/library/summaryReview";
import { freeQuestionToolSettingIssue } from "@/lib/ai/freeQuestion";
import { listenVoiceSettingIssue } from "@/lib/ai/listenVoice";
import { libraryReaderDisplayIssue } from "@/lib/library/readerDisplaySettings";
import { loginLockoutSettingIssue } from "@/lib/auth/loginLockout";
import { licenceSettingIssue } from "@/lib/publicSeo/platformRegistry";
import { OFFICIAL_PROFILES_KEY, officialProfilesSettingIssue } from "@/lib/publicSeo/officialProfiles";
import { revalidateOfficialProfiles } from "@/lib/publicSeo/officialProfilesServer";
// Batch l11-misc (O22): server-side feature flags.
import { FEATURE_FLAGS_SETTING, featureFlagsIssue } from "@/lib/featureFlags/featureFlags";
import { clearFeatureFlagsCache } from "@/lib/featureFlags/featureFlagsServer";
import { draftLimitsIssue } from "@/lib/library/draftExport";
import { retentionSettingIssue } from "@/lib/ai/aiHistory";
// Batch l12 firm (20261202_80): firm role scope (Q112) and founder storage fair use (N21).
import { firmCaseScopeIssue } from "@/lib/firm/firmCaseScope";
import { founderStorageIssue } from "@/lib/membership/founderStorage";
// Batch l13 founder (20261203_20, owner Q144 أ): the founder monthly invites.
import { FOUNDER_INVITES_KEY, founderInvitesIssue } from "@/lib/founder/founderInvites";
// Batch l15 (20261205_10): the WhatsApp sign-up code switch.
import { SIGNUP_PHONE_OTP_KEY, signupPhoneOtpIssue } from "@/lib/phoneOtp/phoneOtpRules";

/** Allowlisted setting keys that admins can modify */
const ALLOWED_SETTINGS_KEYS = [
  "library_free_article_limit",
  "library_whitelisted_laws",
  "library_free_law_overrides",
  "library_free_items",
  "tier_limits",
  "payments_gateway",
  "library_status",
  // Owner ٢١٨ / ٢٢٥ (20261021_50): {"starts_on","ends_on": "YYYY-MM-DD" | null,
  // "library_days": number}. Read by founder_campaign_active(); malformed
  // dates read as "off" — so the write is validated below. Since 20261026_01
  // (owner, 25 Oct) no signup trigger reads it: nothing is granted on signup,
  // and library_days is unused until the paid founder membership (P3).
  // P3 (20261101_10, ruling R1) adds "capacity" (int 1..100000) and
  // "sale_paused" (boolean); a PATCH MERGES into the stored value, so the
  // settings page's dates-only post never wipes them.
  "founder_campaign",
  // Moyasar B1 (20261022_10): the receipt's issuer —
  // {"legal_name_ar","cr_number","vat_number","address_ar": string | null}.
  // payments_gateway cannot go live until all four are filled.
  "billing_company",
  // Moyasar B1: boolean switch for points enforcement.
  "points_enforcement",
  // AI wave 0 (20261027_10): per-tool runtime switches —
  // {"<tool>": {"mode": "off"|"staff"|"live", "daily_limit": int}}.
  // "review" is refused (aiToolsSettingIssue) until Wave 3's money-safe gate.
  // A tool not named keeps its default in src/lib/ai/tools.ts ("off").
  "ai_tools",
  // Batch l16 (owner س٢١٩; src/lib/ai/aiModel.ts): {"model": "models/…"} — the
  // model every AI run sends to n8n; only a model with a price row may be chosen.
  AI_MODEL_SETTING,
  // l7 (decision 4, 20261127_10): the founder top-up discount in basis points
  // (1500 = 15 %), a whole number 0–10000; read by founderDiscountBps().
  "founder_topup_discount_bps",
  // Batch l7 (owner 18 Nov 2026, 20261127_40; src/lib/points/pointsSettings.ts):
  // {"lib-q1"|"lib-q2"|"lib-annual": points} — the library plans' assistant points;
  "library_plan_points",
  // days (1..3650) an admin gift / grant of points lasts (90);
  "gift_valid_days",
  // {"<user_type>": SAR} — the lowest top-up per account type (500; individual 100 since l8);
  "min_topup_by_account_type",
  // Batch l12 (owner Q88a / ١٥٢ / N6, 20261202_10): {"topup-500": percent} the
  // top-up bonus (0 = none); {"mode": "higher_only"|"both"} founder discount vs
  // bonus; {"<draft kind>": points} the legal drafter's prices.
  "topup_bonus_pct",
  "founder_bonus_rule",
  // Owner v9 (16 Dec 2026, decision 12; 20270117_10): {"<plan id>": {"<pack id>":
  // percent}} — a yearly subscriber's discount on a point pack (ind-ai: 5 / 15;
  // owner v10, 20270121_20: the lawyer, firm, library and founder holders too);
  // read by src/lib/payments/annualTopupDiscount.ts.
  "annual_topup_discount_pct",
  "ai_draft_prices",
  // {"<user_type>": n} — the library assistant's free questions, once per account (10 / 5).
  "free_questions_by_account_type",
  // Batch l8 payref (20261128_10): how long the founder top-up discount runs —
  // {"months_after_activation": 0..120} (12 = the membership year) or
  // {"until": "YYYY-MM-DD"}; read by founderDiscountWindow(). Never lifetime.
  "founder_topup_discount_expires",
  // l8 payref (٥٣): {"sar": an extra firm seat's price before VAT | null} —
  // stored only; not sold online, never shown publicly.
  "firm_extra_seat_price_sar",
  // Batch l11 pay (register 55, founder terms clause ٤; 20261201_20):
  // {"enabled": bool, "price_sar": SAR before VAT | null} — the founder
  // renewal; OFF and no price by default; the 60-day notice needs both.
  "founder_renewal",
  // Batch l8-libguard (owner message 18 Nov, item 2; 20261128_30;
  // src/lib/library/publicGuard.ts): the public library's protection numbers
  // (per-session / per-address budgets, Turnstile threshold, consecutive
  // pages, browsing depth, pass minutes);
  "library_public_protection",
  // {"full": n} — items per collection a non-subscriber reads in full (owner register 14 item 13: 2, at most 3; no excerpt);
  "public_full_rulings_per_collection",
  // {"pages": n} — fiqh free pages (owner: 0, subscribers only).
  "library_feqh_free_pages",
  // Batch l9 read (register 14 item 48, 20261129_40; src/lib/library/pointsGate.ts):
  // {"points": n} — a library subscriber opens full text only with a balance ≥ n (50; 0 = off).
  "library_min_points_to_browse",
  // Batch l12-access (file 10 ب23, 20261202_20; src/lib/auth/loginLockout.ts):
  // {"max_failures": 5, "window_minutes": 15, "lock_minutes": 15} — the sign-in lockout.
  "auth_login_lockout",
  // Batch l11-misc (O22, 20261201_60; src/lib/featureFlags/featureFlags.ts):
  // {"<flag>": boolean} for the closed list FEATURE_FLAGS (today
  // site_assistant — the «مساعد نظامي» widget). Read on the server, cached
  // one minute; the page posts the whole object.
  "feature_flags",
  // Batch l12 rules (20261202_50): Q96 {"on": boolean} — only reviewed
  // summaries are shown in the library (OFF by default; src/lib/library/summaryReview.ts);
  "library_summaries_reviewed_only",
  // Q121 {"individual": "quick-answer" | "assistant"} — the tool that carries
  // an individual's free questions (src/lib/ai/freeQuestion.ts); Q181 (batch
  // l13, 20261203_50) adds "floating", «مساعد نظامي», the default.
  "free_question_tool_by_account_type",
  // Q182 (batch l13): {"voice": "<name>"} — the voice «استمع للإجابة» reads
  // with ("" = the browser's first ar-SA voice; src/lib/ai/listenVoice.ts).
  "listen_voice",
  // Batch l12 lib-a (src/lib/library/readerDisplaySettings.ts):
  // {"decree_free_pages": 0..20 (Q101: 0), "child_names": "auto"|"full"|"short"
  // (owner Q172 (ب), batch l13: auto)} — the reader's display choices.
  "library_reader_display",
  // Batch l12 lib-draft (20261202_40): the library draft's caps (owner file 03
  // ل2 answer ج) and the months an AI run keeps its question and answer (ل11).
  "library_draft_limits",
  "ai_runs_retention",
  // Batch l12 firm (20261202_80): {"assigned_only_roles": [office roles],
  // "finance_manager_no_cases": bool} — which firm roles see only their
  // assigned cases (Q112; src/lib/firm/firmCaseScope.ts, read by the RLS);
  "firm_case_scope",
  // {"gb": n, "alert_pct": n} — the founder's internal storage fair use (N21;
  // src/lib/membership/founderStorage.ts). Never shown on a marketing page.
  "founder_storage_fair_use",
  // Batch l13 founder (20261203_20, owner Q144 أ): {"monthly", "trial_days",
  // "points", "points_scope": "library_agent"|"general", "valid_days"} — the
  // founder's monthly invites (src/lib/founder/founderInvites.ts).
  FOUNDER_INVITES_KEY,
  // Batch l9 public (owner file 20 row 4, file 15 rows 11 / 45;
  // src/lib/publicSeo/platformRegistry.ts): the platform's licence number and
  // its issuer, as plain strings. Empty → the licence line is hidden on /faq,
  // the footer, the Organization JSON-LD and /llms.txt.
  // Batch l12 simpledraft (owner ١٢٣; src/lib/ai/simpleContract.ts):
  // {"points": n} — the simplified contract drafter's price (100 until set).
  SIMPLE_CONTRACT_PRICE_KEY,
  // Batch l13 aiadmin (owner ١٦٦): {"included": 0..30} — the legal drafter's
  // section edits included in a memo's price (5 until saved; src/lib/ai/sectionEdits.ts).
  SECTION_EDITS_SETTING_KEY,
  // Batch l15 (20261205_10; src/lib/phoneOtp/phoneOtpRules.ts): {"enabled": bool} —
  // «رمز التحقق عبر واتساب عند التسجيل». The database stamps enabled_at the first
  // time it is stored on and never moves it (trg_signup_phone_otp_setting).
  SIGNUP_PHONE_OTP_KEY,
  "license_number",
  "license_issuer",
  // Batch seo3 (owner ٢٥٨; src/lib/publicSeo/officialProfiles.ts):
  // {"<platform>": {"url", "active"}} — the official accounts; only the active
  // ones reach the home page's Organization sameAs and the /contact icons.
  OFFICIAL_PROFILES_KEY,
] as const;

/**
 * Per-key value validators for settings whose value is safety-critical.
 *
 * library_status is read as "closed only when it is exactly 'closed'", so an
 * unvalidated typo (e.g. "closd") would read back as OPEN — a failed closure
 * that looks like a success. Rejecting the write is the only place this can be
 * caught, so it is enforced here rather than trusted to the caller.
 *
 * Returns an error string when invalid, or null when the value is acceptable.
 * A validator that needs another stored setting reads it through `ctx`.
 */
interface SettingValidatorContext {
  /** isBillingCompanyComplete() of the stored billing_company (false on a read error). */
  billingCompanyComplete: () => Promise<boolean>;
  /** l16 (A-22): the writer's role, verified factor and aal2 session — read only when "live" is asked for. */
  liveActor: () => Promise<LiveGatewayActor>;
  /** L-00: the stored billing_company carries the sample VAT number (true on a read error). */
  billingVatIsSample: () => Promise<boolean>;
  /** L-00: the stored payments_gateway status is "live" (true on a read error). */
  gatewayLive: () => Promise<boolean>;
}

type SettingValidator = (
  value: unknown,
  ctx: SettingValidatorContext,
) => string | null | Promise<string | null>;

const SETTINGS_VALUE_VALIDATORS: Record<string, SettingValidator> = {
  library_status: (value) => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return 'قيمة library_status يجب أن تكون كائناً بالشكل: {"status":"open"|"closed","message":string|null}';
    }
    const { status, message } = value as { status?: unknown; message?: unknown };
    if (status !== "open" && status !== "closed") {
      return `قيمة status غير صالحة${typeof status === "string" ? ` ("${status}")` : ""} — المسموح: "open" أو "closed" فقط`;
    }
    if (message !== undefined && message !== null && typeof message !== "string") {
      return "قيمة message يجب أن تكون نصاً أو null";
    }
    return null;
  },
  // {status: "disabled"|"test"|"live", provider: "moyasar"}; the stub keeps its
  // local/staging gate; live is refused while billing_company is incomplete.
  // The keys are checked at runtime (resolveMoyasarConfig), not here.
  // Pure rules in src/lib/payments/moyasarConfig.ts (and its test).
  payments_gateway: async (value, ctx) => {
    const deploymentEnvironment = process.env.NZAMY_DEPLOYMENT_ENV?.trim().toLowerCase();
    const stubAllowed =
      process.env.NZAMY_ALLOW_STUB_PAYMENTS === "true" &&
      (deploymentEnvironment === "local" || deploymentEnvironment === "staging");
    const wantsLive =
      typeof value === "object" &&
      value !== null &&
      (value as { status?: unknown }).status === "live";
    return paymentsGatewaySettingIssue(value, {
      stubAllowed,
      billingCompanyComplete: wantsLive ? await ctx.billingCompanyComplete() : false,
      // L-00: live is refused while the saved VAT number is the sample one.
      billingVatIsSample: wantsLive ? await ctx.billingVatIsSample() : false,
      liveActor: wantsLive ? await ctx.liveActor() : undefined,
    });
  },
  // The shape check, then (L-00) the sample VAT number is refused while the
  // SAVED gateway is live — test mode keeps accepting it. The gateway is read
  // only when the value carries the sample.
  billing_company: async (value, ctx) => {
    const shapeIssue = billingCompanySettingIssue(value);
    if (shapeIssue) return shapeIssue;
    return billingCompanyHasSampleVat(value) && (await ctx.gatewayLive()) ? SAMPLE_VAT_LIVE_SAVE_AR : null;
  },
  points_enforcement: (value) =>
    typeof value === "boolean" ? null : "قيمة points_enforcement يجب أن تكون true أو false",
  // A malformed date reads as "campaign off" in founder_campaign_active(), so a
  // typo would silently stop the campaign — refuse it here instead.
  // Pure, so src/lib/pricing/campaigns.test.ts covers it. Runs on the MERGED
  // value (stored keys + posted keys), see PATCH.
  founder_campaign: founderCampaignSettingIssue,
  // Pure, so src/lib/ai/runCore.test.ts covers it.
  ai_tools: (value) => aiToolsSettingIssue(value, Object.keys(AI_TOOLS)),
  // Batch l16: pure, covered by src/lib/ai/aiModel.test.ts.
  [AI_MODEL_SETTING]: aiModelSettingIssue,
  // A malformed rate would read back as the default 1500 — refuse it here.
  founder_topup_discount_bps: (value) =>
    isFounderDiscountBps(value) ? null : "قيمة founder_topup_discount_bps يجب أن تكون عدداً صحيحاً من 0 إلى 10000 (1500 = ١٥٪)",
  // Batch l7: pure, covered by src/lib/points/pointsSettings.test.ts.
  library_plan_points: libraryPlanPointsIssue,
  gift_valid_days: giftValidDaysIssue,
  min_topup_by_account_type: minTopupIssue,
  // Batch l12: pure, covered by topupBonus.test.ts / draftKinds.test.ts.
  topup_bonus_pct: topupBonusIssue,
  founder_bonus_rule: founderBonusRuleIssue,
  // Owner v9: pure, covered by annualTopupDiscount.test.ts.
  annual_topup_discount_pct: annualTopupDiscountIssue,
  ai_draft_prices: draftPricesIssue,
  free_questions_by_account_type: freeQuestionsIssue,
  // Batch l8 payref: pure, covered by founderDiscount.test.ts / firmSeats.test.ts.
  founder_topup_discount_expires: founderDiscountExpiresIssue,
  firm_extra_seat_price_sar: firmExtraSeatPriceIssue,
  // Batch l11 pay: pure, covered by src/lib/membership/founderRenewal.test.ts.
  founder_renewal: founderRenewalIssue,
  // Batch l8-libguard: pure, covered by src/lib/library/publicGuard.test.ts.
  library_public_protection: libraryPublicProtectionIssue,
  public_full_rulings_per_collection: publicRulingsIssue,
  library_feqh_free_pages: feqhFreePagesIssue,
  // Batch l9 read: pure, covered by src/lib/library/pointsGate.test.ts.
  library_min_points_to_browse: libraryMinPointsIssue,
  // Batch l12-access: pure, covered by src/lib/auth/loginLockout.test.ts.
  auth_login_lockout: loginLockoutSettingIssue,
  // Batch l9 public: pure, covered by src/lib/publicSeo/platformRegistry.test.ts.
  license_number: (value) => licenceSettingIssue("license_number", value),
  license_issuer: (value) => licenceSettingIssue("license_issuer", value),
  // Batch seo3: pure, covered by src/lib/publicSeo/officialProfiles.test.ts.
  [OFFICIAL_PROFILES_KEY]: officialProfilesSettingIssue,
  // Batch l11-misc (O22): pure, covered by src/lib/featureFlags/featureFlags.test.ts.
  feature_flags: featureFlagsIssue,
  // Batch l12 rules: pure, covered by summaryReview.test.ts / freeQuestionTool.test.ts.
  library_summaries_reviewed_only: summariesReviewedOnlyIssue,
  free_question_tool_by_account_type: freeQuestionToolSettingIssue,
  // Batch l13 assistant: pure, covered by src/lib/ai/listenVoice.test.ts.
  listen_voice: listenVoiceSettingIssue,
  // Batch l12 lib-a: pure, covered by src/lib/library/readerDisplaySettings.test.ts.
  library_reader_display: libraryReaderDisplayIssue,
  library_draft_limits: draftLimitsIssue,
  ai_runs_retention: retentionSettingIssue,
  // Batch l12 firm: pure, covered by firmCaseScope.test.ts / founderStorage.test.ts.
  firm_case_scope: firmCaseScopeIssue,
  founder_storage_fair_use: founderStorageIssue,
  // Batch l13 founder: pure, covered by src/lib/founder/founderInvites.test.ts.
  [FOUNDER_INVITES_KEY]: founderInvitesIssue,
  // Batch l12 simpledraft: pure, covered by src/lib/ai/simpleContract.test.ts.
  [SIMPLE_CONTRACT_PRICE_KEY]: simpleContractPriceIssue,
  // Batch l13 aiadmin: pure, covered by src/lib/ai/sectionEdits.test.ts.
  [SECTION_EDITS_SETTING_KEY]: sectionEditsIncludedIssue,
  // Batch l15: pure, covered by src/lib/phoneOtp/phoneOtp.test.ts.
  [SIGNUP_PHONE_OTP_KEY]: signupPhoneOtpIssue,
};

/** A read error or a missing row counts as incomplete, so live stays refused. */
async function readBillingCompanyComplete(): Promise<boolean> {
  try {
    const adminClient = await createServiceClient();
    const { data, error } = await adminClient
      .from("platform_settings")
      .select("value")
      .eq("key", "billing_company")
      .maybeSingle();
    if (error) {
      console.error("[admin/settings] billing_company read failed; live stays refused", error.message);
      return false;
    }
    return isBillingCompanyComplete(data?.value);
  } catch (err) {
    console.error("[admin/settings] billing_company read failed; live stays refused", err);
    return false;
  }
}

/** L-00: does the stored billing_company carry the sample VAT number? A read error counts as yes, so live stays refused. */
async function readBillingVatIsSample(): Promise<boolean> {
  try {
    const adminClient = await createServiceClient();
    const { data, error } = await adminClient
      .from("platform_settings")
      .select("value")
      .eq("key", "billing_company")
      .maybeSingle();
    if (error) {
      console.error("[admin/settings] billing_company read failed; live stays refused", error.message);
      return true;
    }
    return billingCompanyHasSampleVat(data?.value);
  } catch (err) {
    console.error("[admin/settings] billing_company read failed; live stays refused", err);
    return true;
  }
}

/** L-00: is the stored payments_gateway live? A read error counts as live, so the sample VAT number stays refused. */
async function readGatewayLive(): Promise<boolean> {
  try {
    const adminClient = await createServiceClient();
    const { data, error } = await adminClient
      .from("platform_settings")
      .select("value")
      .eq("key", "payments_gateway")
      .maybeSingle();
    if (error) {
      console.error("[admin/settings] payments_gateway read failed; the sample VAT number stays refused", error.message);
      return true;
    }
    const value = data?.value;
    return typeof value === "object" && value !== null && (value as { status?: unknown }).status === "live";
  } catch (err) {
    console.error("[admin/settings] payments_gateway read failed; the sample VAT number stays refused", err);
    return true;
  }
}

/**
 * GET /api/v1/admin/settings — Fetch all platform settings
 *
 * Returns: { data: { [key]: value } } as a flat object
 *
 * Requires: a staff role that may read (requireStaff("read"), l16 C34)
 */
export async function GET() {
  // ── Staff gate (l16 C34): every staff role may read; writes keep their own action ──
  const gate = await requireStaff("read");
  if (!gate.ok) return gate.response;

  const adminClient = await createServiceClient();

  try {
    const { data, error } = await adminClient
      .from("platform_settings")
      .select("key, value");

    if (error) {
      return dbErrorJson("admin/settings GET", error);
    }

    // Transform array of { key, value } into flat object
    const settings: Record<string, unknown> = {};
    for (const row of data ?? []) {
      // l21 fixer (correctness L4): the counter's settings, only for who may edit them
      if (!adminSettingVisible(row.key as string, gate.access)) continue;
      settings[row.key as string] = row.value;
    }

    return NextResponse.json({ data: settings });
  } catch (err) {
    console.error("[admin/settings] GET error:", err);
    return NextResponse.json(
      { error: "حدث خطأ أثناء جلب الإعدادات" },
      { status: 500 },
    );
  }
}

/**
 * PATCH /api/v1/admin/settings — Update a platform setting
 *
 * Body: { key: string, value: unknown }
 *
 * Allowed keys: 'library_free_article_limit', 'library_whitelisted_laws',
 *               'library_free_law_overrides'
 *
 * Upserts into platform_settings table. `founder_campaign` is merged into
 * the stored value first (posted keys win, the others are kept — R1), and its
 * raw `capacity` literal must be digits only (50.0 is refused: JSON.parse
 * would hide it, and the SQL reads a non-integer as 1096).
 *
 * Requires: a staff role with settings.write (owner ٢١٠); each change is
 * audited with the value before and after.
 */
export async function PATCH(request: NextRequest) {
  // ── Staff gate (owner ٢١٠) ─────────────────────────────────────────────────
  const gate = await requireStaff("settings.write");
  if (!gate.ok) return gate.response;

  // ── Parse body ─────────────────────────────────────────────────────────────
  // Read as text first: the founder_campaign capacity check needs the literal.
  let raw: string;
  let body: { key: string; value: unknown };
  try {
    raw = await request.text();
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json(
      { error: "بيانات غير صالحة" },
      { status: 400 },
    );
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return NextResponse.json(
      { error: "بيانات غير صالحة" },
      { status: 400 },
    );
  }

  const { key, value } = body;

  if (!key || value === undefined) {
    return NextResponse.json(
      { error: "الحقول مطلوبة: key, value" },
      { status: 400 },
    );
  }

  // ── Validate key is allowed ────────────────────────────────────────────────
  if (!ALLOWED_SETTINGS_KEYS.includes(key as (typeof ALLOWED_SETTINGS_KEYS)[number])) {
    return NextResponse.json(
      {
        error: `مفتاح الإعداد غير مسموح. المفاتيح المسموحة: ${ALLOWED_SETTINGS_KEYS.join(", ")}`,
      },
      { status: 400 },
    );
  }

  const adminClient = await createServiceClient();

  // ── founder_campaign: the raw capacity literal, then merge (R1) ────────────
  // What is stored: the posted value, or for founder_campaign the posted keys
  // over the stored ones. A failed read of the stored value refuses the write
  // — merging into nothing would wipe capacity / sale_paused.
  let toStore: unknown = value;
  let storedBefore: { value: unknown } | null | undefined;
  if (key === "founder_campaign") {
    const literal = founderCapacityLiteralIssue(raw);
    if (literal) {
      return NextResponse.json({ error: literal }, { status: 400 });
    }
    try {
      const { data: stored, error: storedError } = await adminClient
        .from("platform_settings")
        .select("value")
        .eq("key", key)
        .maybeSingle();
      if (storedError) throw storedError;
      storedBefore = stored ?? null;
    } catch (err) {
      console.error("[admin/settings] founder_campaign read before merge failed:", err);
      return NextResponse.json(
        { error: "تعذّر قراءة إعداد الحملة الحالي — لم يُحفظ شيء، حاول مجدداً" },
        { status: 503 },
      );
    }
    toStore = mergeFounderCampaignSetting(storedBefore?.value ?? null, value);
  }

  // ── Validate the value shape for safety-critical keys ──────────────────────
  const validate = SETTINGS_VALUE_VALIDATORS[key];
  if (validate) {
    const invalid = await validate(toStore, {
      billingCompanyComplete: readBillingCompanyComplete,
      // l16 (A-22): role + verified factor + aal2 (liveGatewayActorServer.ts)
      liveActor: () => readLiveGatewayActor(gate.role),
      // L-00: the sample VAT number in live mode (both doors)
      billingVatIsSample: readBillingVatIsSample,
      gatewayLive: readGatewayLive,
    });
    if (invalid) {
      return NextResponse.json({ error: invalid }, { status: 400 });
    }
  }

  try {
    // ── The value before, for the audit row (a failed read only loses that) ──
    const previous =
      storedBefore !== undefined
        ? storedBefore
        : (
            await adminClient
              .from("platform_settings")
              .select("value")
              .eq("key", key)
              .maybeSingle()
          ).data;

    // ── Upsert setting ─────────────────────────────────────────────────────
    const { data, error } = await adminClient
      .from("platform_settings")
      .upsert(
        {
          key,
          value: toStore,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "key" },
      )
      .select("key, value")
      .single();

    if (error) {
      return dbErrorJson("admin/settings PATCH", error);
    }

    // Batch l11-misc (O22): this process reads the new flags at once.
    if (key === FEATURE_FLAGS_SETTING) clearFeatureFlagsCache();
    // Batch seo3 (owner ٢٥٨): the home page and /contact show the saved accounts at once.
    if (key === OFFICIAL_PROFILES_KEY) revalidateOfficialProfiles();

    await logAdminAction({
      actorId: gate.userId,
      action: "platform_setting_updated",
      targetType: "platform_setting",
      targetId: key,
      before: { value: previous?.value ?? null },
      after: { value: toStore },
    });

    return NextResponse.json({
      success: true,
      message: "تم تحديث الإعداد بنجاح",
      data,
    });
  } catch (err) {
    console.error("[admin/settings] PATCH error:", err);
    return NextResponse.json(
      { error: "حدث خطأ أثناء تحديث الإعداد" },
      { status: 500 },
    );
  }
}
