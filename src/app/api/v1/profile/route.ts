import { NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { currentPlanRow, type ActivePlanRow } from "@/lib/entitlementGrantRules";
import { TIER_RANK } from "@/lib/access-control";
import {
  slugIssue,
  educationIssue,
  isCourtCode,
  isLanguageCode,
  type EducationEntry,
} from "@/lib/services/lawyerProfileFields";
import { offPlatformContactIssue } from "@/lib/services/contactSanitizer";
import { entityProfileTableFor } from "@/lib/services/profileSettingsFields";
import { acceptsUnifiedNumber } from "@/lib/services/saudiMobile";
import {
  nationalityIssue,
  nationalAddressIssue,
  officeAddressIssue,
  licenseIssuedOnIssue,
  isPlainObject,
  validateEntitySettingsPatch,
  mergeEntitySettings,
  readEntitySettings,
  validateBusinessProfilePatch,
  type EntitySettingsValue,
  type BusinessProfilePatch,
} from "@/lib/services/profileEntityFields";
// The registration form's own contract file (src/app/register/client/…) —
// reused rather than re-implemented so the CR normalization and the capacity
// allowlist stay in exactly one place. See its own header: renaming a value
// here without updating 20260826_corporate_identity_persisted.sql breaks the
// signup trigger silently.
import { normalizeCrNumber, isLegalRepCapacity } from "@/app/register/client/components/_corporateIdentity";
import { isAuthUnavailable, authUnavailableResponse, frozenAccountResponse } from "@/lib/auth/apiAuth";
import { profilePhoneDecision } from "./_phone";
import { isVerifiedPhoneDbError, VERIFIED_PHONE_PROFILE_REFUSAL_AR } from "@/lib/lawyerSignup/verifiedPhone";
import { isHeldLicenceDbError, LICENCE_HELD_AR } from "@/lib/auth/accountBan";
import { confirmedPhoneTakenElsewhere, isConfirmedPhoneDbError, PHONE_TAKEN_AR, PHONE_TAKEN_CODE, PROFILE_PHONE_CHANGE_LIMIT } from "@/lib/phoneOtp/confirmedPhone";
import { rateLimit } from "@/lib/rateLimit";
import { revalidateLawyerCityPages } from "@/lib/lawyers/cityPagesCache";
import { licenceFormatIssue } from "@/lib/lawyerSignup/licenceFormat";
import { licenceChanged, licenceSavePlan, type LicenceRow } from "@/lib/licence/licenceChange";
import {
  resolveBusinessProfileScope,
  applyDelegation,
  canWriteBusinessProfile,
  type BusinessProfileScope,
} from "@/lib/auth/businessProfileScope";
import { lookupProfileDelegation } from "@/lib/auth/businessDelegationLookup";
import { founderBadgeFrom } from "@/lib/lawyers/founderBadge";

// ─── Arabic error copy ────────────────────────────────────────────────────────
// Every message this route can return reaches a user: the lawyer profile
// editor renders `err.message` straight into its save banner (`handleSave`'s
// catch in LawyerProfileEditPage), and the onboarding wizard renders the
// `error` field of the body. So no English and no raw Postgres text leaves
// this file — those go to the server log instead.
const AR = {
  unauthorized: "يجب تسجيل الدخول للمتابعة.",
  profileNotFound: "لم نعثر على ملفك الشخصي.",
  // Distinct from `profileNotFound` ON PURPOSE. "We could not read it" and "it
  // does not exist" are different facts, and only one of them is the user's
  // problem. See the PGRST116 branch below.
  readFailed: "حدث خطأ أثناء قراءة بياناتك من الخادم.",
  noFields: "لا توجد حقول صالحة للتحديث.",
  consultantNotInDirectory: "المستشار المستقل لا يظهر في دليل المحامين، فلا يمكن تفعيل الظهور في الدليل أو استقبال العملاء منه.",
  // badPhone used to live here. The message is now per-reason and comes from
  // saudiMobileMessage() via ./_phone.ts — appendix 03 §(a).
  badOnboardingFlag: "قيمة حالة إكمال الإعداد غير صالحة.",
  badRateVisibility: "قيمة خيار إظهار السعر غير صالحة.",
  badSectionVisibility: "قيمة خيار إظهار القسم غير صالحة.",
  lawyerFieldsOnly: "هذه الحقول متاحة لحسابات المحامين فقط.",
  saveFailed: "تعذّر حفظ التعديلات. حاول مرة أخرى.",
  badSlug: "قيمة الرابط غير صالحة.",
  slugTaken: "هذا الرابط مستخدم من محامٍ آخر",
  unknownCourt: "محكمة غير معروفة",
  unknownLanguage: "لغة غير معروفة",
  badHeadline: "قيمة العنوان التعريفي غير صالحة.",
  // ─── task S1 additions ────────────────────────────────────────────────
  badEntitySettingsShape: "بيانات إعدادات الكيان يجب أن تكون كائناً.",
  noEntityForType: "لا توجد بيانات كيان مرتبطة بنوع حسابك.",
  entityRowMissing: "لم نعثر على بيانات الكيان الخاصة بحسابك.",
  businessFieldsOnly: "هذه الحقول متاحة للحسابات التجارية فقط.",
  // WP-6 B-2. A member's PATCH used to match zero rows and leave here as
  // AR.saveFailed/500 — «تعذّر حفظ التعديلات. حاول مرة أخرى.» over a request
  // that will never succeed no matter how many times they try.
  // Owner decision ٣٦ widened the writer from the owner alone to the owner or a
  // delegate registered in business_delegations (20261017_30).
  businessOwnerOnly: "تعديل بيانات الشركة متاح لمالك الحساب أو المفوَّض المسجَّل في سجل التفويضات فقط.",
} as const;

/** lawyer_profiles.headline_ar — checked in code, not just at the column (item 130). */
const MAX_HEADLINE_LENGTH = 160;

/**
 * The column `<entityProfileTableFor(userType)>` keys its own row by.
 *
 * firm_profiles / business_profiles / government_profiles / ngo_profiles
 * (supabase/migrations/20260603_phase1_002_entities.sql) use
 * `owner_user_id`; micro_profiles / provider_profiles
 * (20260603_phase1_001_profiles.sql) use `user_id` — the SAME column GET
 * already reads them by above as `roleProfile`. Every one of the six carries
 * an owner-scoped UPDATE policy ("<table>: owner can update" /
 * "<role> update own profile") using this exact column, which is what makes
 * the RLS-scoped writes below safe without a service-role client.
 */
function entityOwnerColumn(table: string): "owner_user_id" | "user_id" {
  return table === "micro_profiles" || table === "provider_profiles" ? "user_id" : "owner_user_id";
}

/**
 * The signed-in lawyer's OWN lawyer_profiles row, every column — the one read
 * in this route that uses the service role.
 *
 * Since 20261016_10 (plan item N2) anon and authenticated may SELECT only the
 * public columns of lawyer_profiles: a row-level policy cannot hide columns, and
 * "public read verified lawyers" used to hand license_number, hourly_rate (the
 * owner's Q168 "hide my rate" switch), credit_balance and metadata to anyone
 * through PostgREST. A column grant is per role, not per row, so the owner's
 * own session cannot read those columns either — the settings and profile
 * screens get them here, keyed by the id `auth.getUser()` has just verified,
 * never by anything the request sends. Writes stay on the session client so the
 * 20260922_03 column UPDATE list keeps applying.
 */
async function readOwnLawyerRow(userId: string) {
  const service = await createServiceClient();
  return service.from("lawyer_profiles").select("*").eq("user_id", userId).maybeSingle();
}

/**
 * «المحامي المؤسس» (owner ٢١٨ / ٢٢٥) — the caller's own
 * lawyer_profiles.founder_badge, read on its OWN with an explicit select,
 * never through the `select("*")` above. Before 20261021_50 runs the column
 * is absent; founderBadgeFrom turns that 42703 (or any error / throw) into
 * "no badge", logged once.
 */
async function readOwnFounderBadge(userId: string): Promise<boolean> {
  try {
    const service = await createServiceClient();
    return await founderBadgeFrom(
      service.from("lawyer_profiles").select("founder_badge").eq("user_id", userId).maybeSingle(),
      "api/v1/profile",
    );
  } catch {
    return false;
  }
}

/**
 * The caller's relationship to a company row: owner, active member, or
 * neither — WP-6 B-2/B-3.
 *
 * Both reads go through the RLS-scoped client. RLS is the authority for what
 * may be READ (20260921_03's `business_members` SELECT policy admits the
 * caller's own row, a co-member's, the owner's and an admin's); the
 * `owner_user_id` comparison here is what decides who may WRITE, and it is
 * what lets this route answer a member with a specific Arabic 403 instead of
 * the generic save failure a zero-row UPDATE used to produce.
 *
 * Shaped after `resolveActiveEntityIds`
 * (src/app/api/v1/service-requests/route.ts:14-92): two independent reads,
 * each error logged and carried as a flag rather than collapsing the pair.
 * The decision itself lives in the pure `resolveBusinessProfileScope` so it
 * can be tested without a database.
 */
async function resolveBusinessScope(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
): Promise<{ scope: BusinessProfileScope; businessId: string | null; readFailed: boolean }> {
  const [owned, membership] = await Promise.all([
    supabase
      .from("business_profiles")
      .select("id")
      .eq("owner_user_id", userId)
      .limit(1)
      .maybeSingle(),
    supabase
      .from("business_members")
      .select("business_id")
      .eq("user_id", userId)
      .eq("status", "active")
      .limit(1)
      .maybeSingle(),
  ]);

  if (owned.error) {
    console.error("[api/v1/profile] owned business lookup failed:", owned.error.message, owned.error.code);
  }
  if (membership.error) {
    console.error(
      "[api/v1/profile] business membership lookup failed:",
      membership.error.message,
      membership.error.code,
    );
  }

  const decision = resolveBusinessProfileScope({
    ownedId: (owned.data?.id as string | undefined) ?? null,
    ownedFailed: Boolean(owned.error),
    memberId: (membership.data?.business_id as string | undefined) ?? null,
    memberFailed: Boolean(membership.error),
  });
  // Owner decision ٣٦: a member the owner registered as a delegate may edit
  // too. Asked only for a member, after the owner reads above — an owner's
  // save never touches business_delegations (see lookupProfileDelegation).
  if (decision.scope !== "member" || !decision.businessId) return decision;
  return applyDelegation(
    decision,
    await lookupProfileDelegation(supabase, decision.businessId, "api/v1/profile"),
  );
}

/**
 * GET /api/v1/profile — Get current user's profile
 *
 * 200 body: `{ profile, roleProfile, roleProfileReadFailed, subscription,
 * entitySettings }`, plus `{ businessProfile, businessProfileScope }` for a
 * corporate account only.
 *
 * ── `businessProfileScope` (WP-6 B-3) ──────────────────────────────────────
 * `"owner" | "member" | "none"`. The caller owns the company row, is an
 * ACTIVE member of one, or neither. Corporate accounts only — no other
 * account type has a business_profiles row to be scoped against, and the key
 * is omitted rather than sent as "none" so an existing reader that
 * destructures `{ profile, roleProfile }` is unaffected.
 *
 * It exists because a member's read used to be indistinguishable from an
 * empty company: the row was fetched `.eq("owner_user_id", user.id)`, which
 * returns zero rows (not an error) for anyone but the owner, so
 * `businessProfile` came back null with `roleProfileReadFailed` false and
 * EntitySettingsTab rendered a blank, editable form. `"member"` now means
 * «this is the company's real data and you may not change it»; `"none"` means
 * «there is no company on this account»; a FAILED read is reported through
 * the existing `roleProfileReadFailed` marker and never as `"none"`.
 * Members read through the RLS client — the `business_profiles` SELECT policy
 * (20260921_03) is what admits them, not a service-role bypass.
 *
 * `roleProfileReadFailed` exists because `roleProfile: null` used to mean two
 * incompatible things. supabase-js does NOT throw when a read fails — a
 * transport failure, a timeout or a Postgres error all come back as
 * `{ data: null, error }` — and this handler discarded that `error`, so "this
 * lawyer has no lawyer_profiles row" and "we could not read his
 * lawyer_profiles row" both left here as HTTP 200 + null. The profile page
 * then rendered «لم تُضَف نبذة مهنية بعد.» — a claim about what the LAWYER did
 * — over a bio it had simply failed to fetch.
 *
 * WHAT THE MARKER DOES NOT COVER: an RLS-filtered SELECT. A policy that
 * excludes the row does not raise — PostgREST returns zero rows — so it arrives
 * as `{ data: null, error: null }` and is reported here as "no row", with the
 * marker false. That is deliberate and not a gap being papered over: from this
 * caller's authorization view there is no row to see, and "absent" is the only
 * thing the client could honestly be told. Do not read this marker as a
 * guarantee that a null roleProfile means the row is truly absent from the
 * table.
 *
 * WHY A MARKER RATHER THAN A 500 for that sub-query. `profile` itself was read
 * successfully, and two of the three callers want only that:
 *   • src/app/onboarding/page.tsx:846 types the envelope as `{ profile }` and
 *     ignores roleProfile entirely; its catch leaves the wizard on step 1. A
 *     500 here would therefore re-ask an established lawyer «من أنت؟» and drop
 *     his phone/city prefill because a DIFFERENT table was unreadable.
 *   • `load()` in LawyerProfileEditPage (dashboard/lawyer/profile/edit) leaves
 *     the form unpopulated — and Save disabled — for ANY null `roleProfile`,
 *     which is what stops a blank form from overwriting a real licence number.
 *     The marker does not touch that gate; it only picks which banner shows.
 * Neither file is in this change's scope, so the fix had to be additive. A new
 * key is ignored by an old caller; a new status code is not.
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (isAuthUnavailable(user, authError)) return authUnavailableResponse();
  if (!user) {
    return NextResponse.json({ error: AR.unauthorized }, { status: 401 });
  }

  // Fetch profile
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();

  if (profileError) {
    // Every failure used to answer 404 «لم نعثر على ملفك الشخصي.», and the
    // profile page renders that string verbatim
    // (src/app/dashboard/lawyer/profile/page.tsx:253) — so an outage, a timeout
    // or any other Postgres error told a lawyer his account did not exist.
    // PGRST116 is `.single()`'s genuine zero-rows code and is the ONLY one for
    // which "not found" is true. (An RLS-excluded row is NOT a separate case: a
    // policy filters a SELECT rather than raising, so it also lands on PGRST116
    // and took — and still takes — the 404 path. That is the right answer for a
    // row this caller may not see.)
    // this repo already draws the line there at
    // src/app/api/v1/admin/library/route.ts:178 and
    // src/app/api/v1/lawyer/finance/route.ts:151.
    if (profileError.code === "PGRST116") {
      return NextResponse.json(
        { error: AR.profileNotFound },
        { status: 404 },
      );
    }
    console.error(
      "[api/v1/profile] profiles read failed:",
      profileError.message,
      profileError.code,
    );
    return NextResponse.json({ error: AR.readFailed }, { status: 500 });
  }

  // Fetch role-specific profile if applicable.
  //
  // `.maybeSingle()`, not `.single()`, and the error is now READ. Under
  // `.single()` an absent row raised PGRST116 into the very `error` this code
  // discarded, so a missing row and a failed read were the same value. Under
  // `.maybeSingle()` they separate cleanly and the output for the absent case
  // is unchanged (`data: null, error: null` → `roleProfile = null`):
  //   error != null           → the read FAILED  → roleProfileReadFailed
  //   data  == null, no error → no row, honestly → roleProfile stays null
  // The three branches stay written out rather than collapsed into one
  // `from(table)` call: only one ever runs, and a union table name changes what
  // supabase-js infers for the row type.
  let roleProfile = null;
  let roleProfileReadFailed = false;
  let founderBadge = false;
  const roleReadFailed = (table: string, message: string, code: string) => {
    console.error(`[api/v1/profile] ${table} read failed:`, message, code);
    roleProfileReadFailed = true;
  };

  if (profile.user_type === "lawyer") {
    // Started first so the two reads overlap; it never rejects.
    const founderBadgeRead = readOwnFounderBadge(user.id);
    const { data, error } = await readOwnLawyerRow(user.id);
    founderBadge = await founderBadgeRead;
    if (error) roleReadFailed("lawyer_profiles", error.message, error.code);
    else roleProfile = data;
  } else if (profile.user_type === "provider") {
    const { data, error } = await supabase
      .from("provider_profiles")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle();
    if (error) roleReadFailed("provider_profiles", error.message, error.code);
    else roleProfile = data;
  } else if (profile.user_type === "micro") {
    const { data, error } = await supabase
      .from("micro_profiles")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle();
    if (error) roleReadFailed("micro_profiles", error.message, error.code);
    else roleProfile = data;
  }

  // ─── entitySettings (+ businessProfile for corporate) — task S1 ─────────
  //
  // entityProfileTableFor(user_type) names the ONE table whose
  // metadata.settings holds this account's entitySettings. For "provider"
  // and "micro" that table is the SAME one just read above as roleProfile —
  // its `metadata` is already in hand, so no second round trip. Every other
  // mapped type (firm/corporate/government/ngo) has no roleProfile fetch
  // above and needs its own read, scoped by entityOwnerColumn() (always
  // `owner_user_id` for those four).
  let entitySettings: Record<string, unknown> = {};
  let businessProfile: Record<string, unknown> | null = null;
  // "owner" | "member" | "none" — emitted for corporate only (WP-6 B-3). It
  // is what lets EntitySettingsTab tell «you may not edit this» apart from
  // «nothing is saved yet»; before it, both were a null businessProfile.
  let businessProfileScope: BusinessProfileScope = "none";
  const entityTable = entityProfileTableFor(profile.user_type);
  if (entityTable === "provider_profiles" || entityTable === "micro_profiles") {
    entitySettings = readEntitySettings((roleProfile as { metadata?: unknown } | null)?.metadata);
  } else if (entityTable === "business_profiles") {
    // Corporate is the one entity type with a members table the product now
    // writes, so the row is resolved by SCOPE (owner first, then an active
    // membership) rather than by owner_user_id alone — a member used to read
    // zero rows and be shown a blank form with Save enabled (appendix 05 §3).
    const resolved = await resolveBusinessScope(supabase, user.id);
    businessProfileScope = resolved.scope;
    if (resolved.readFailed) {
      // Reuses the envelope's existing marker, which the tab already honours
      // by disabling Save: an unreadable row must never look like an empty one.
      roleProfileReadFailed = true;
    }
    if (resolved.businessId) {
      const { data, error } = await supabase
        .from("business_profiles")
        .select(
          "metadata, company_name_ar, cr_number, legal_rep_name, legal_rep_capacity, service_model, has_legal_dept",
        )
        .eq("id", resolved.businessId)
        .maybeSingle();
      if (error) {
        roleReadFailed("business_profiles", error.message, error.code);
      } else if (data) {
        entitySettings = readEntitySettings((data as { metadata?: unknown }).metadata);
        const row = data as {
          company_name_ar?: unknown;
          cr_number?: unknown;
          legal_rep_name?: unknown;
          legal_rep_capacity?: unknown;
          service_model?: unknown;
          has_legal_dept?: unknown;
        };
        businessProfile = {
          company_name_ar: row.company_name_ar ?? null,
          cr_number: row.cr_number ?? null,
          legal_rep_name: row.legal_rep_name ?? null,
          legal_rep_capacity: row.legal_rep_capacity ?? null,
          // WP-6 B-4 — both are NOT NULL with a default ('internal' / false)
          // since 20260603 and nothing has ever read them. `?? null` stays so
          // a row read before the columns existed does not emit `undefined`.
          service_model: row.service_model ?? null,
          has_legal_dept: row.has_legal_dept ?? null,
        };
      }
    }
  } else if (entityTable) {
    const ownerCol = entityOwnerColumn(entityTable);
    const { data, error } = await supabase
      .from(entityTable)
      .select("metadata")
      .eq(ownerCol, user.id)
      .maybeSingle();
    if (error) {
      roleReadFailed(entityTable, error.message, error.code);
    } else if (data) {
      entitySettings = readEntitySettings((data as { metadata?: unknown }).metadata);
    }
  }

  // Fetch subscription — the one getUserTier() grants: an active row whose
  // period has ended is not "the current plan" (nothing flips it to expired).
  const { data: activeSubs } = await supabase
    .from("subscriptions")
    .select("*, subscription_plans(*)")
    .eq("user_id", user.id)
    .eq("status", "active");
  const subscription = currentPlanRow((activeSubs as ActivePlanRow[] | null) ?? [], Date.now(), TIER_RANK);

  // Always emitted, including `false`. An absent key would be
  // indistinguishable from an older deploy, and a client that reads
  // `res.roleProfileReadFailed === true` must not have to guess which it got.
  //
  // `entitySettings` is always present ({} when the account type has no
  // entity table). `businessProfile` is present ONLY for corporate — every
  // other type's business_profiles reference stays null, which is what
  // keeps this addition backward-compatible for the three existing readers
  // (onboarding wizard, LawyerProfileEditPage, LawyerProfileForms) that
  // destructure only `{ profile, roleProfile }`.
  return NextResponse.json({
    profile,
    roleProfile,
    roleProfileReadFailed,
    subscription,
    entitySettings,
    ...(profile.user_type === "corporate" ? { businessProfile, businessProfileScope } : {}),
    // Sent only when true (deploy-order rule: a new column reaches the client
    // only when set); the dashboard profile page reads this, not roleProfile.
    ...(founderBadge ? { founderBadge: true } : {}),
  });
}

/**
 * PATCH /api/v1/profile — Update current user's profile
 */
export async function PATCH(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (isAuthUnavailable(user, authError)) return authUnavailableResponse();
  if (!user) {
    return NextResponse.json({ error: AR.unauthorized }, { status: 401 });
  }
  // D6 (owner ٢٩٨): a frozen account (a pending deletion) changes nothing.
  const frozen = frozenAccountResponse(user);
  if (frozen) return frozen;

  // A body that is not a JSON object would throw on the `in` checks below and
  // surface as an English Next.js error page.
  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("not an object");
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: AR.noFields }, { status: 400 });
  }

  // profiles allowlist (+ city).
  // NOTE: onboarding_completed is self-settable, unlike user_type and
  // verification_status below. It is a progress flag, not a privilege: it
  // authorizes nothing on its own, and the onboarding gate independently
  // requires a phone number (src/lib/auth/onboardingGate.ts), so setting it
  // true without one still lands the user back in the wizard. user_type is a
  // different animal — the database itself refuses a self-change
  // (trg_lock_user_type, supabase/migrations/20260716_security_hardening.sql:123-157),
  // so it is claimed once through POST /api/v1/onboarding/account-type instead.
  const profileFields = [
    "display_name",
    "display_name_en",
    "phone",
    "avatar_url",
    "language",
    "calendar_type",
    "theme",
    "country_code",
    "city",
    "onboarding_completed",
    // Task S1 — supabase/migrations/20260906_phase6_settings_out_of_browser.sql.
    "nationality",
    // Owner decisions ٥٦/٥٧ — optional, for invoices. Column and its UPDATE
    // grant: supabase/migrations/20261017_10_profiles_national_address.sql.
    "national_address",
  ];
  // lawyer_profiles allowlist (real column names from the 20260603 schema).
  // NOTE: verification_status is intentionally NOT self-editable (admin-only) —
  // self-verification would be a trust-badge bypass.
  const lawyerFields = [
    "bio_ar",
    "bio_en",
    "specialties",
    "years_experience",
    "hourly_rate",
    "license_number",
    "bar_association",
    "city",
    "marketplace_visible",
    "is_accepting_clients",
    "show_contact",
    // Owner decision ١٦٨ — migration 20261016_05_lawyer_show_hourly_rate.sql.
    // The public lawyer APIs show hourly_rate only when this is true.
    "show_hourly_rate",
    // N3.8 — migration 20261025_50_profile_visibility.sql. The public profile
    // (GET /api/v1/lawyers/[id]) hides the section when one is false.
    "show_services",
    "show_education",
    "show_courts",
    // Phase 7 (item 128 · 130 · 133) — contracts in lawyerProfileFields.ts /
    // contactSanitizer.ts; columns added by
    // supabase/migrations/20260907_phase7_profile_services_reviews.sql.
    "slug",
    "education",
    "courts",
    "languages",
    "headline_ar",
    // Task S1 — supabase/migrations/20260906_phase6_settings_out_of_browser.sql.
    // NOT license_expiry: that column exists but is outside this task's
    // authorized field list — ProfileTab renders it read-only rather than
    // silently dropping a value the caller thinks it sent.
    "license_issued_on",
    "office_address",
  ];
  // `city` is the one name on both lists — profiles.city and
  // lawyer_profiles.city are separate columns
  // (supabase/migrations/20260616_production_readiness_fixes.sql:15-21). What
  // decides whether this request touches lawyer_profiles at all is therefore a
  // lawyer-ONLY key, never a shared one. Before this distinction existed, a
  // body of { phone, city } from the onboarding wizard produced a non-empty
  // lawyer update and answered every non-lawyer with 403 — after the profiles
  // write had already run.
  const lawyerOnlyFields = lawyerFields.filter((f) => !profileFields.includes(f));

  // The decision itself is pure and lives in ./_phone.ts so it can be tested
  // without a Request or a session; see ./route.test.ts. The 400 now carries
  // the specific reason (empty / letters / length / prefix) instead of one
  // catch-all string — appendix 03 §(a).
  const phoneDecision = profilePhoneDecision(body);
  if (phoneDecision.action === "reject") {
    return NextResponse.json({ error: phoneDecision.message }, { status: 400 });
  }
  if (phoneDecision.action === "store") {
    body.phone = phoneDecision.e164;
    // Owner ٢٣٥ (batch l18): a mobile confirmed on another account is not
    // taken by this one. Only a CHANGE of number is checked (a form that
    // re-sends the stored number with other fields saves as before). Service
    // client: a session cannot see other accounts. An unreadable answer goes
    // on — the database refuses a second confirmation anyway (20261208_50).
    const svc = await createServiceClient();
    const { data: own } = await svc.from("profiles").select("phone").eq("id", user.id).maybeSingle();
    const ownPhone = (own as { phone?: unknown } | null)?.phone;
    if (ownPhone !== phoneDecision.e164) {
      // l18 review: a per-account bound on number changes, before the
      // question is asked (the same bound as phone-otp/start).
      const tries = rateLimit(`profile-phone:u:${user.id}`, PROFILE_PHONE_CHANGE_LIMIT);
      if (!tries.ok) {
        return NextResponse.json(
          { error: "محاولات كثيرة لتغيير الرقم — حاول بعد قليل.", field: "phone", retryAfterSec: tries.retryAfterSec },
          { status: 429, headers: { "Retry-After": String(tries.retryAfterSec) } },
        );
      }
    }
    if (ownPhone !== phoneDecision.e164 && (await confirmedPhoneTakenElsewhere(svc, user.id, phoneDecision.e164)) === true) {
      return NextResponse.json({ error: PHONE_TAKEN_AR, field: "phone", code: PHONE_TAKEN_CODE }, { status: 409 });
    }
  }

  if ("show_hourly_rate" in body && typeof body.show_hourly_rate !== "boolean") {
    // lawyer_profiles.show_hourly_rate is `boolean not null default false`.
    return NextResponse.json({ error: AR.badRateVisibility }, { status: 400 });
  }
  for (const key of ["show_services", "show_education", "show_courts"] as const) {
    // boolean not null default true (20261025_50).
    if (key in body && typeof body[key] !== "boolean") {
      return NextResponse.json({ error: AR.badSectionVisibility }, { status: 400 });
    }
  }

  if ("onboarding_completed" in body && typeof body.onboarding_completed !== "boolean") {
    // The column is `boolean not null`
    // (supabase/migrations/20260603_phase1_001_profiles.sql:50); anything else
    // would come back as a Postgres error in English.
    return NextResponse.json({ error: AR.badOnboardingFlag }, { status: 400 });
  }

  // ─── Phase 7 profile fields (item 128 · 130 · 133) ───────────────────────
  // Format-validated here regardless of account type, same as phone/
  // onboarding_completed above — the lawyer-only 403 (below, once user_type is
  // known) is a separate gate from "is this value even well-formed".
  if ("slug" in body) {
    const raw = body.slug;
    if (raw === null || raw === undefined) {
      body.slug = null; // clears it
    } else if (typeof raw !== "string") {
      return NextResponse.json({ error: AR.badSlug }, { status: 400 });
    } else {
      const trimmed = raw.trim();
      if (trimmed === "") {
        body.slug = null; // clears it
      } else {
        const issue = slugIssue(trimmed);
        if (issue) return NextResponse.json({ error: issue }, { status: 400 });
        // slugIssue already refused anything not equal to its own lowercase
        // form; .toLowerCase() here is belt-and-suspenders, not a bypass.
        body.slug = trimmed.toLowerCase();
      }
    }
  }

  if ("education" in body) {
    const issue = educationIssue(body.education as EducationEntry[]);
    if (issue) return NextResponse.json({ error: issue }, { status: 400 });
  }

  if ("courts" in body) {
    const val = body.courts;
    if (!Array.isArray(val) || !val.every(isCourtCode)) {
      return NextResponse.json({ error: AR.unknownCourt }, { status: 400 });
    }
  }

  if ("languages" in body) {
    const val = body.languages;
    if (!Array.isArray(val) || !val.every(isLanguageCode)) {
      return NextResponse.json({ error: AR.unknownLanguage }, { status: 400 });
    }
  }

  if ("headline_ar" in body) {
    const raw = body.headline_ar;
    if (typeof raw !== "string") {
      return NextResponse.json({ error: AR.badHeadline }, { status: 400 });
    }
    if (raw.length > MAX_HEADLINE_LENGTH) {
      return NextResponse.json(
        { error: `العنوان التعريفي يجب ألا يتجاوز ${MAX_HEADLINE_LENGTH} حرفًا.` },
        { status: 400 },
      );
    }
    const contactIssue = offPlatformContactIssue(raw);
    if (contactIssue) return NextResponse.json({ error: contactIssue }, { status: 400 });
  }

  // bio_ar is an existing field (not new in this phase); off-platform-contact
  // checking it is the new part (item 179).
  if (typeof body.bio_ar === "string") {
    const contactIssue = offPlatformContactIssue(body.bio_ar);
    if (contactIssue) return NextResponse.json({ error: contactIssue }, { status: 400 });
  }

  // ─── Task S1 fields ───────────────────────────────────────────────────
  // Format-validated here regardless of account type, same as everything
  // above — the account-type gates (lawyer-only, entity-table-only,
  // corporate-only) run once user_type is known, further down.
  if ("nationality" in body) {
    const issue = nationalityIssue(body.nationality);
    if (issue) return NextResponse.json({ error: issue }, { status: 400 });
  }

  if ("national_address" in body) {
    const issue = nationalAddressIssue(body.national_address);
    if (issue) return NextResponse.json({ error: issue }, { status: 400 });
    // Stored trimmed; a blank clears it (the column's CHECK refuses blanks).
    if (typeof body.national_address === "string") {
      body.national_address = body.national_address.trim() || null;
    }
  }

  if ("license_issued_on" in body) {
    const issue = licenseIssuedOnIssue(body.license_issued_on);
    if (issue) return NextResponse.json({ error: issue }, { status: 400 });
  }

  if ("office_address" in body) {
    const issue = officeAddressIssue(body.office_address);
    if (issue) return NextResponse.json({ error: issue }, { status: 400 });
  }

  // `entitySettings` shallow-merges into <entity table>.metadata.settings.
  // `null` in the patch object clears (not deletes) a key — see
  // mergeEntitySettings — but the whole `entitySettings` body key itself
  // being `null`/absent/`{}` just means "nothing to merge this call", not an
  // error: ProfileTab always includes the key (possibly empty) for every
  // account type, since not every type has entitySettings-targeted fields.
  //
  // Only the SHAPE is checked here. The values are validated once user_type
  // is known (below, still before any write): whether the bag's `phone` may
  // be a 920 unified number depends on the account type (owner decision ٥٥ —
  // firms and companies yes, everyone else a mobile).
  let entitySettingsRaw: Record<string, unknown> | null = null;
  let entitySettingsPatch: Record<string, EntitySettingsValue> | null = null;
  if ("entitySettings" in body) {
    const raw = body.entitySettings;
    if (raw !== null && raw !== undefined) {
      if (!isPlainObject(raw)) {
        return NextResponse.json({ error: AR.badEntitySettingsShape }, { status: 400 });
      }
      if (Object.keys(raw).length > 0) entitySettingsRaw = raw;
    }
  }

  // `businessProfile` writes the four real business_profiles columns
  // (corporate accounts only — gated below once user_type is known).
  let businessProfilePatch: BusinessProfilePatch | null = null;
  if ("businessProfile" in body) {
    const raw = body.businessProfile;
    if (raw !== null && raw !== undefined) {
      const validation = validateBusinessProfilePatch(
        raw,
        normalizeCrNumber,
        // isLegalRepCapacity's own parameter type (string | null | undefined)
        // is narrower than the (v: unknown) => boolean the pure module
        // declares — a deliberate wrapper, not a cast that hides anything:
        // isLegalRepCapacity itself starts with `typeof value === "string"`.
        (v: unknown) => isLegalRepCapacity(v as string | null | undefined),
      );
      if (!validation.ok) return NextResponse.json({ error: validation.error }, { status: 400 });
      if (Object.keys(validation.patch).length > 0) businessProfilePatch = validation.patch;
    }
  }

  const profileUpdates: Record<string, unknown> = {};
  for (const key of profileFields) if (key in body) profileUpdates[key] = body[key];

  const wantsLawyerUpdate = lawyerOnlyFields.some((key) => key in body);
  const lawyerUpdates: Record<string, unknown> = {};
  if (wantsLawyerUpdate) {
    for (const key of lawyerFields) if (key in body) lawyerUpdates[key] = body[key];
  }

  // R9a (l11): a CHANGED advocate licence number must look like one (digits,
  // and the separators the lawyers' registry uses). Unchanged values pass, so
  // an older number on file never blocks saving the rest of the profile.
  // Owner v9 (16 Dec 2026), rule ح٥: a changed number on a VERIFIED account sends
  // it back to review (licenceChange.ts). After review (release 30): without his
  // row nothing is guessed and the number is left as it is, but the rest of the
  // save goes through; the review is written last, by itself (licenceSavePlan).
  let licenceReview: Record<string, unknown> | null = null;
  let licenceSkipped = false;
  if ("license_number" in lawyerUpdates) {
    // The caller's own row, by the verified id (readOwnLawyerRow, plan item N2).
    const { data: current, error: currentErr } = await readOwnLawyerRow(user.id);
    if (currentErr) {
      console.error("[api/v1/profile] licence read failed, the number is not saved:", currentErr.message, currentErr.code);
    }
    const row = currentErr ? null : (current as (LicenceRow & { practice_kind?: string | null }) | null);
    const next = typeof lawyerUpdates.license_number === "string" ? lawyerUpdates.license_number : null;
    const formatIssue = typeof lawyerUpdates.license_number === "string" ? licenceFormatIssue(lawyerUpdates.license_number) : null;
    if (!currentErr && formatIssue && licenceChanged(row?.license_number, next) && row?.practice_kind !== "consultant") {
      return NextResponse.json({ error: formatIssue, field: "license_number" }, { status: 422 });
    }
    const plan = licenceSavePlan(lawyerUpdates, row, !!currentErr, new Date().toISOString());
    licenceReview = plan.review;
    licenceSkipped = plan.licenceSkipped;
    for (const key of Object.keys(lawyerUpdates)) if (!(key in plan.sessionUpdates)) delete lawyerUpdates[key];
  }

  // l16 D-51: an independent consultant is never listed in the public lawyer
  // directory (GET /api/v1/lawyers filters him out), so he cannot switch ON
  // «الظهور في الدليل» or «يستقبل عملاء». Only a false → true change is
  // refused: the editor sends the whole form on every save, and a value that
  // is already on (is_accepting_clients defaults to true at sign-up) must not
  // block the rest of his profile. Switching off is always allowed. Fail
  // closed: if his row cannot be read, the switch is refused, not guessed.
  if (lawyerUpdates.marketplace_visible === true || lawyerUpdates.is_accepting_clients === true) {
    const { data: kindRow, error: kindErr } = await readOwnLawyerRow(user.id);
    if (kindErr) {
      console.error("[api/v1/profile] practice kind read failed:", kindErr.message, kindErr.code);
      return NextResponse.json({ error: AR.readFailed }, { status: 500 });
    }
    const kind = kindRow as { practice_kind?: string | null; marketplace_visible?: boolean | null; is_accepting_clients?: boolean | null } | null;
    const turningOn =
      (lawyerUpdates.marketplace_visible === true && kind?.marketplace_visible !== true) ||
      (lawyerUpdates.is_accepting_clients === true && kind?.is_accepting_clients !== true);
    if (kind?.practice_kind === "consultant" && turningOn) {
      return NextResponse.json(
        { error: AR.consultantNotInDirectory, field: "marketplace_visible" },
        { status: 422 },
      );
    }
  }

  if (
    Object.keys(profileUpdates).length === 0 &&
    Object.keys(lawyerUpdates).length === 0 &&
    entitySettingsRaw === null &&
    businessProfilePatch === null
  ) {
    return NextResponse.json(
      { error: AR.noFields },
      { status: 400 },
    );
  }

  // Determine user_type to route role-profile updates (mirrors GET).
  const { data: baseProfile, error: baseErr } = await supabase
    .from("profiles")
    .select("user_type")
    .eq("id", user.id)
    .single();
  // Same split as the GET above: a failed read is not a missing profile. This
  // message is rendered into the editor's save banner
  // (src/app/dashboard/lawyer/profile/edit/page.tsx handleSave catch), so
  // «لم نعثر على ملفك الشخصي.» over a transport error told a lawyer mid-save
  // that his account was gone.
  if (baseErr && baseErr.code !== "PGRST116") {
    console.error("[api/v1/profile] profiles read failed:", baseErr.message, baseErr.code);
    return NextResponse.json({ error: AR.readFailed }, { status: 500 });
  }
  if (baseErr || !baseProfile) {
    return NextResponse.json({ error: AR.profileNotFound }, { status: 404 });
  }

  if (entitySettingsRaw !== null) {
    const validation = validateEntitySettingsPatch(entitySettingsRaw, {
      allowUnifiedPhone: acceptsUnifiedNumber(baseProfile.user_type),
    });
    if (!validation.ok) return NextResponse.json({ error: validation.error }, { status: 400 });
    entitySettingsPatch = validation.patch;
  }

  // Refuse BEFORE writing anything, so a rejected request leaves no half-write
  // behind.
  if (wantsLawyerUpdate && baseProfile.user_type !== "lawyer") {
    return NextResponse.json(
      { error: AR.lawyerFieldsOnly },
      { status: 403 },
    );
  }

  if (entitySettingsPatch !== null && !entityProfileTableFor(baseProfile.user_type)) {
    return NextResponse.json({ error: AR.noEntityForType }, { status: 400 });
  }

  if (businessProfilePatch !== null && baseProfile.user_type !== "corporate") {
    return NextResponse.json({ error: AR.businessFieldsOnly }, { status: 403 });
  }

  // ─── WP-6 B-2: writing a company's row is the OWNER's, once, up front ────
  //
  // Both write arms a corporate account can reach — the real columns
  // (`businessProfile`) and the jsonb bag (`entitySettings`, whose entity
  // table for this type IS business_profiles) — are owner-only per plan §5
  // Q2. Resolved before either write so a member's request leaves nothing
  // half-written, and answered with a specific 403 rather than the zero-row
  // UPDATE's generic 500 (AR.saveFailed) or the bag arm's 404
  // (AR.entityRowMissing), neither of which told the truth.
  //
  // RLS refuses a member's write regardless — this check exists so the REASON
  // reaches the user in Arabic, not so the database can be trusted less.
  const touchesBusinessRow =
    baseProfile.user_type === "corporate" &&
    (businessProfilePatch !== null || entitySettingsPatch !== null);
  // The company row both corporate arms write — by id, not by owner_user_id,
  // since a registered delegate (owner decision ٣٦) is not the owner.
  let businessRowId: string | null = null;
  if (touchesBusinessRow) {
    const resolved = await resolveBusinessScope(supabase, user.id);
    if (resolved.readFailed) {
      // We could not establish who the caller is. Refusing the write is the
      // only safe answer; claiming they are not the owner would be a guess.
      return NextResponse.json({ error: AR.saveFailed }, { status: 500 });
    }
    if (!canWriteBusinessProfile(resolved.scope)) {
      return NextResponse.json(
        { error: resolved.scope === "member" ? AR.businessOwnerOnly : AR.entityRowMissing },
        { status: resolved.scope === "member" ? 403 : 404 },
      );
    }
    businessRowId = resolved.businessId;
  }

  let profile = null;
  if (Object.keys(profileUpdates).length > 0) {
    const { data, error } = await supabase
      .from("profiles")
      .update(profileUpdates)
      .eq("id", user.id)
      .select()
      .single();
    if (error) {
      // R6 (20261201_10): a verified lawyer/provider moving onto a mobile
      // another verified account holds.
      if (isVerifiedPhoneDbError(error)) {
        return NextResponse.json({ error: VERIFIED_PHONE_PROFILE_REFUSAL_AR, field: "phone", code: PHONE_TAKEN_CODE }, { status: 409 });
      }
      // Release 18 (20270113_10 trg_profiles_no_email_phone_change): an
      // e-mail-less account moving onto a number another account holds — or a
      // second confirmation (20261208_50). The same neutral answer, not a 500.
      if (isConfirmedPhoneDbError(error)) {
        return NextResponse.json({ error: PHONE_TAKEN_AR, field: "phone", code: PHONE_TAKEN_CODE }, { status: 409 });
      }
      console.error("[api/v1/profile] profiles update failed:", error.message);
      return NextResponse.json({ error: AR.saveFailed }, { status: 500 });
    }
    profile = data;
    // A lawyer's name or city is on the city pages (/lawyers/in).
    if (baseProfile.user_type === "lawyer") revalidateLawyerCityPages();
  }

  let roleProfile = null;
  const lawyerRowTouched = Object.keys(lawyerUpdates).length > 0 || licenceReview !== null;
  if (Object.keys(lawyerUpdates).length > 0) {
    // RETURNING user_id only: `.select()` would be RETURNING *, and since
    // 20261016_10 the session may not read the private columns (42501). The
    // full row comes back from readOwnLawyerRow below.
    const { error } = await supabase
      .from("lawyer_profiles")
      .update(lawyerUpdates)
      .eq("user_id", user.id)
      .select("user_id")
      .single();
    if (error) {
      // release 29 E5: the licence number is under a permanent ban (also a 23505).
      if (isHeldLicenceDbError(error)) {
        return NextResponse.json({ error: LICENCE_HELD_AR, field: "license_number" }, { status: 409 });
      }
      // uq_lawyer_profiles_slug (20260907_phase7_profile_services_reviews.sql)
      // — another lawyer claimed this slug between our format check and the
      // write. Gated on "slug" actually being in THIS update (not just
      // `error.code === "23505"`) so a 23505 from some other unique index on
      // lawyer_profiles doesn't get mislabeled as a slug collision. `in`, not
      // `!== undefined`: clearing the slug (null) still counts as "in play".
      if (error.code === "23505" && "slug" in lawyerUpdates) {
        return NextResponse.json({ error: AR.slugTaken }, { status: 409 });
      }
      console.error("[api/v1/profile] lawyer_profiles update failed:", error.message);
      return NextResponse.json({ error: AR.saveFailed }, { status: 500 });
    }
    // «الظهور في الدليل», specialties, years and the link are on the city pages.
    revalidateLawyerCityPages();
  }

  // Rule ح٥: the new number, «قيد التحقق» and the number kept in the history, in one
  // update, LAST: after review (release 30) the account goes to review only once the
  // rest of the save went through. The service client: the session may not write
  // the status. Only a row that is still verified is touched; one that stopped
  // being verified meanwhile takes the number as an ordinary write.
  if (licenceReview) {
    const service = await createServiceClient();
    const { data: reviewed, error } = await service
      .from("lawyer_profiles")
      .update(licenceReview)
      .eq("user_id", user.id)
      .eq("verification_status", "verified")
      .select("user_id");
    if (error) {
      if (isHeldLicenceDbError(error)) {
        return NextResponse.json({ error: LICENCE_HELD_AR, field: "license_number" }, { status: 409 });
      }
      console.error("[api/v1/profile] licence review update failed:", error.message, error.code);
      return NextResponse.json({ error: AR.saveFailed }, { status: 500 });
    }
    if ((reviewed ?? []).length === 0) {
      const { error: plainError } = await supabase
        .from("lawyer_profiles")
        .update({ license_number: licenceReview.license_number })
        .eq("user_id", user.id)
        .select("user_id")
        .single();
      if (plainError) {
        if (isHeldLicenceDbError(plainError)) {
          return NextResponse.json({ error: LICENCE_HELD_AR, field: "license_number" }, { status: 409 });
        }
        console.error("[api/v1/profile] licence number update failed:", plainError.message, plainError.code);
        return NextResponse.json({ error: AR.saveFailed }, { status: 500 });
      }
      licenceReview = null;
    } else {
      const { error: noticeError } = await service.rpc("library_monitor_notify_admins", {
        p_title: "محامٍ موثَّق غيّر رقم ترخيصه",
        p_body: "عاد حسابه إلى «قيد التحقق» حتى تراجع الرقم الجديد. الرقم المعتمد سابقًا محفوظ في بطاقته.",
        p_href: `/dashboard/admin/provider-verification?user=${user.id}`,
      });
      if (noticeError) console.warn("[api/v1/profile] licence review notice failed:", noticeError.code);
      // He is no longer verified, so he leaves the city pages (/lawyers/in).
      revalidateLawyerCityPages();
    }
  }

  if (lawyerRowTouched) {
    // The write succeeded, so a failed read-back is logged, not a 500.
    const { data: saved, error: readBackError } = await readOwnLawyerRow(user.id);
    if (readBackError) {
      console.error("[api/v1/profile] lawyer_profiles read-back failed:", readBackError.message, readBackError.code);
    }
    roleProfile = saved ?? null;
  }

  // ─── entitySettings — read-merge-write, same pattern as
  // PATCH /api/v1/settings/preferences (mergePreferences there,
  // mergeEntitySettings here). Not atomic with the writes above, same as
  // profiles/lawyer_profiles are not atomic with each other already.
  let entitySettings: Record<string, unknown> | null = null;
  if (entitySettingsPatch !== null) {
    const entityTable = entityProfileTableFor(baseProfile.user_type)!; // guarded above
    const ownerCol = entityOwnerColumn(entityTable);
    // Corporate is keyed by the id the gate above resolved — the owner's row or,
    // for a registered delegate (owner decision ٣٦), the company they were
    // delegated by. Every other type is still keyed by its owner column. A
    // plain member never gets here at all.
    const [entityKeyCol, entityKey] =
      entityTable === "business_profiles" && businessRowId
        ? (["id", businessRowId] as const)
        : ([ownerCol, user.id] as const);
    const { data: entityRow, error: entityReadErr } = await supabase
      .from(entityTable)
      .select("metadata")
      .eq(entityKeyCol, entityKey)
      .maybeSingle();
    if (entityReadErr) {
      console.error(`[api/v1/profile] ${entityTable} read failed:`, entityReadErr.message, entityReadErr.code);
      return NextResponse.json({ error: AR.saveFailed }, { status: 500 });
    }
    if (!entityRow) {
      // The signup trigger (handle_new_user) creates this row for every
      // mapped type; a missing row here means that trigger did not run for
      // this account, not that the caller did anything wrong.
      console.error(`[api/v1/profile] ${entityTable} row missing for user`, user.id);
      return NextResponse.json({ error: AR.entityRowMissing }, { status: 404 });
    }
    const mergedMetadata = mergeEntitySettings(
      (entityRow as { metadata?: unknown }).metadata,
      entitySettingsPatch,
    );
    const { data: updatedEntity, error: entityWriteErr } = await supabase
      .from(entityTable)
      .update({ metadata: mergedMetadata })
      .eq(entityKeyCol, entityKey)
      .select("metadata")
      .single();
    if (entityWriteErr) {
      console.error(`[api/v1/profile] ${entityTable} update failed:`, entityWriteErr.message);
      return NextResponse.json({ error: AR.saveFailed }, { status: 500 });
    }
    entitySettings = readEntitySettings((updatedEntity as { metadata?: unknown } | null)?.metadata);
  }

  // ─── businessProfile — direct column update, corporate only ─────────────
  let businessProfile: Record<string, unknown> | null = null;
  if (businessProfilePatch !== null) {
    const { data, error } = await supabase
      .from("business_profiles")
      .update(businessProfilePatch)
      .eq("id", businessRowId ?? "")
      .select(
        "company_name_ar, cr_number, legal_rep_name, legal_rep_capacity, service_model, has_legal_dept",
      )
      .single();
    if (error) {
      console.error("[api/v1/profile] business_profiles update failed:", error.message);
      return NextResponse.json({ error: AR.saveFailed }, { status: 500 });
    }
    businessProfile = data;
  }

  return NextResponse.json({ profile, roleProfile, entitySettings, businessProfile, ...(licenceReview ? { licenceReview: true } : {}), ...(licenceSkipped ? { licenceSkipped: true } : {}) });
}
