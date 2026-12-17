"use client";

import { motion, AnimatePresence } from "framer-motion";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Gavel,
  Buildings,
  Stamp,
  Shield,
  Scales,
  ArrowLeft,
  ArrowRight,
  Check,
  EnvelopeSimple,
  Phone,
  Lock,
  Eye,
  EyeSlash,
  User,
  IdentificationCard,
  MapPin,
  UploadSimple,
  Star,
  Brain,
  CurrencyDollar,
} from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";

import { ProviderType, Step } from "./types";
import { trackEventOnce } from "@/lib/analytics/track";
import { StepIndicator, Step1, Step2, Step3, Step4, Step4Plans, Step5, needsLicenceProofFor, signupPlanName } from "./components/Steps";
// L-17 (owner package 12-10): step 2 names what it still lacks.
import { STEP2_MISSING_TITLE_AR, STEP2_MISSING_TITLE_EN, step2GapLabel, step2Missing } from "./step2Missing";
// S1-a (owner package 12-10): step 3 too.
import { step3GapLabel, step3Missing } from "./step3Missing";
// L-36 / QA13-01 (release 18): the lawyer's e-mail is optional while WhatsApp sign-up is on.
import {
  NO_EMAIL_NOTICE_AR,
  NO_EMAIL_NOTICE_EN,
  NO_EMAIL_SIGNUP_REFUSED_AR,
  NO_EMAIL_SIGNUP_REFUSED_EN,
  emailOptionalFor,
  signupEmailFor,
} from "./signupEmail";
import { SIGNUP_OPTIONS_API, lawyerEmailOptionalFrom } from "@/lib/auth/signupOptions";
import { LawyerVerificationPanel } from "@/components/lawyerSignup/LawyerVerificationPanel";
import { signupNextFrom, verifyHrefWithNext } from "@/lib/lawyerSignup/afterVerify";
// L-26 (owner package 12-10): what the link names, and the step it opens on.
import { providerQueryChoice, stepOnQueryRole } from "./queryStart";
import {
  CONSULTANT_COUNTRY,
  providerSignupMetadata,
  firmKindMetadata,
  type ProviderTypeId,
} from "./signupMetadata";
// L-36 (owner package 12-11): the name and profile part of the sign-up.
import { signupProfileMetadata } from "./signupProfile";
import { setDemoSession, getPermissions } from "@/hooks/useUser";
import type { UserSession, UserType } from "@/hooks/useUser";
import { createClient } from "@/lib/supabase/client";
import { normalizeSaudiMobile, saudiMobileMessage } from "@/lib/services/saudiMobile";

import { BACKEND_MODE } from "@/lib/runtimeMode";
import {
  canSubmitWithCaptcha,
  captchaSubmitError,
  withSignupCaptcha,
} from "@/lib/auth/captcha";
import { isAccountExistsMessage, translateAuthError } from "@/lib/auth/translateAuthError";
import { useTurnstile } from "@/components/auth/useTurnstile";
import { TurnstileWidget } from "@/components/auth/TurnstileWidget";
import { SignupPhoneCheckBox, useSignupPhoneCheck } from "@/components/auth/SignupPhoneCheck";
import { FrozenHeldNote } from "@/components/auth/FrozenHeldNote";
import { isDatabaseSignupError, signupFailureNext } from "@/lib/phoneOtp/signupPhoneCheck";
import TermsConsentCheckbox from "@/components/legal/TermsConsentCheckbox";
import { CURRENT_TERMS_VERSION } from "@/lib/legal/termsVersion";
import { recordTermsAcceptance } from "@/lib/legal/termsAcceptanceClient";
// Batch l15: a new account confirms its mobile by WhatsApp before anything else.
import { phoneOtpRequiredNow } from "@/lib/phoneOtp/phoneOtpClient";
import { PhoneOtpPanel } from "@/components/auth/PhoneOtpPanel";
// LIVE-03 / LIVE-04 (batch l18): the role's own plans, and the chosen one kept.
import {
  FREE_SIGNUP_PLAN,
  planCycleFor,
  providerPaidPlanIds,
} from "@/lib/pricing/signupPlan";
import { clearPendingPlan, savePendingPlanChoice, sessionStorageOrNull } from "@/lib/pricing/pendingPlan";
import type { Cycle } from "@/lib/pricing/priceBook";
import SignupPlanNextStep from "@/components/pricing/SignupPlanNextStep";
// Owner 11-Dec: the visitor's choice (`?next=`) survives the sign-up.
import { nextForPlan, signInHrefForNext, verifyPhoneHrefForNext, withNext } from "@/lib/auth/signupNext";
import { postLoginCookieAssignment, stashablePostLoginPath } from "@/lib/auth/postLoginCookie";
import { forgetKeptChoice, keepChoice, localStorageOrNull } from "@/lib/auth/keptChoice";
// L-31 (owner package 12-11): a lawyer's or a law firm's plans step, two levels.
import {
  NO_PLANS_CHOICE,
  choiceFromEntry,
  choiceName,
  choiceWaits,
  dropsKeptChoice,
  effectiveNext,
  isCodeOnly,
  licencePanelNext,
  nextForChoice,
  plansCategoryFor,
  plansChoiceReady,
  plansEntryFrom,
  waitingBilling,
  type PlansCategory,
  type PlansChoice,
} from "@/lib/pricing/plansStep";
import { PlansChoiceContinue } from "@/components/pricing/PlansStep";

// `?type=` from a /pricing CTA (e.g. /register/provider?type=consultant)
// preselects that card. A value that names no card (the other provider CTAs
// send `?type=service`) selects nothing. useSearchParams lives in this
// null-rendering child, inside its own <Suspense>, so `next build` can still
// prerender the rest of the page.
//
// LIVE-04 (batch l18): `?plan=` (and `?billing=`) from a /pricing card too —
// /register/provider?plan=lawyer-pro used to lose the plan. A plan the book
// sells to one of the cards preselects that card (when `?type=` names none)
// and the plan on step 4, in the cycle the visitor was looking at.
//
// L-26 (owner package 12-10): when the link names the card, the form opens on
// step 2 (selectProviderTypeFromQuery below); «السابق» goes back to step 1,
// where the choice can still be changed. The page's first render is still
// step 1, so the server's HTML and the client's first render agree.
function ProviderTypeFromQuery({
  onType,
  onPlan,
}: {
  onType: (t: ProviderTypeId) => void;
  onPlan: (planId: string, cycle: Cycle | null) => void;
}) {
  const params = useSearchParams();
  const { role: planType, planId, cycle } = providerQueryChoice(params);
  useEffect(() => {
    if (planType) onType(planType);
    if (planId) onPlan(planId, cycle);
  }, [planType, planId, cycle, onType, onPlan]);
  return null;
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function RegisterProviderPage() {
  const { lang, theme, toggleTheme, toggleLang } = useTheme();
  const isAr = lang === "ar";
  const dir = isAr ? "rtl" : "ltr";

  const [step, setStep] = useState<Step>(1);
  const [providerType, setProviderType] = useState<ProviderType>(null);
  // LIVE-03 (batch l18): the free card is the default — nothing paid is
  // preselected; a plan from /pricing (?plan=) preselects itself. The old
  // step 4's pick (the roles other than lawyer and firm); `selectedPlan`
  // below is what the sign-up records for every role.
  const [pickedPlan, setSelectedPlan] = useState<string>(FREE_SIGNUP_PLAN);
  const [planCycle, setPlanCycle] = useState<Cycle>("yearly");
  const [selectedSpecs, setSelectedSpecs] = useState<string[]>([]); // lifted state
  const [formData, setFormData] = useState<Record<string, string>>({});
  // Owner decisions ٢٠–٢١: the licence photo (kept in memory until the
  // account exists) and whether signUp gave a session (e-mail confirmation
  // off) — with one, the verification panel runs right on the last step.
  const [licenceFile, setLicenceFile] = useState<File | null>(null);
  // Merge review I-3: the licence panel says once a photo is on file; until
  // then step 5 keeps the plans-step choice but offers no way out to it.
  const [licenceOnFile, setLicenceOnFile] = useState(false);
  const [signupHasSession, setSignupHasSession] = useState(false);
  // L-36 (release 18): the account was created with the no-email placeholder —
  // step 5 and the no-session note then promise no e-mail.
  const [signupNoEmail, setSignupNoEmail] = useState(false);
  // A-10 / E-15 (batch l16): the WhatsApp step of a lawyer runs inline on the
  // last step, so the photo above survives it (a page change lost it before).
  const [phoneStepPending, setPhoneStepPending] = useState(false);
  // l16 review: stable callbacks — PhoneOtpPanel's effect keys on onDone, and
  // the licence panel hands a phone_unverified refusal back to this step.
  // The code is confirmed here: the plan is shown on this page, so the kept
  // choice (for a reload before the code) is no longer needed.
  const onPhoneDone = useCallback(() => {
    clearPendingPlan(sessionStorageOrNull());
    setPhoneStepPending(false);
  }, []);
  const onPhoneUnverified = useCallback(() => setPhoneStepPending(true), []);
  // l24 (owner ١٣): `?next=` (the library-trial register link sends
  // /laws-offer), kept for the verify page. Read once; it is only shown on
  // step 5, never in the server-rendered step 1.
  const [entryNext] = useState<string | null>(() => (typeof window === "undefined" ? null : signupNextFrom(window.location.search)));
  // L-31 (owner package 12-11): a lawyer or a law firm chooses on the plans
  // step (src/lib/pricing/plansStep.ts). The link's own choice (its next, or
  // /pricing's ?plan=) is preselected, and its next passes on unchanged until
  // the visitor changes the choice; a change becomes that choice's checkout
  // (with its code), and free drops it. Kept per card: another card starts
  // from the link again.
  const plansCategory = plansCategoryFor(providerType);
  const [plansEntry] = useState<{ plan: string | null; billing: string | null }>(() =>
    typeof window === "undefined" ? { plan: null, billing: null } : plansEntryFrom(window.location.search),
  );
  const plansEntryChoice = plansCategory ? choiceFromEntry(plansCategory, { next: entryNext, ...plansEntry }) : null;
  const [plansPicked, setPlansPicked] = useState<{ category: PlansCategory; choice: PlansChoice } | null>(null);
  const plansChoice = plansCategory ? (plansPicked?.category === plansCategory ? plansPicked.choice : plansEntryChoice ?? NO_PLANS_CHOICE) : null;
  const choosePlans = (choice: PlansChoice) => {
    if (plansCategory) setPlansPicked({ category: plansCategory, choice });
  };
  // The next this sign-up hands on: the code page, the licence page, the
  // kept choice and the links below all read it.
  const signupNext = plansCategory && plansChoice ? effectiveNext(entryNext, plansChoice, plansEntryChoice, plansCategory) : entryNext;
  // Owner 11-Dec: the links that leave this form (chooser, client form,
  // sign-in) carry the same next; the sign-in link, with no next, the
  // checkout of a /pricing plan (nextForPlan). Set after mount: step 1 is
  // server-rendered with the bare links.
  const [linkNext, setLinkNext] = useState<{ next: string | null; signIn: string | null }>({ next: null, signIn: null });
  const plansTouched = plansPicked !== null;
  useEffect(() => {
    // Kept too, for an interrupted sign-up (keptChoice.ts). L-31: a choice
    // changed to free on the plans step drops the one the link kept; merge
    // review I-2: so does a plan or a code picked here and then dropped.
    if (!keepChoice(localStorageOrNull(), signupNext) && dropsKeptChoice(signupNext, entryNext, plansTouched)) forgetKeptChoice(localStorageOrNull());
    const params = new URLSearchParams(window.location.search);
    setLinkNext({ next: signupNext, signIn: signupNext ?? nextForPlan(params.get("plan"), params.get("billing")) });
  }, [signupNext, entryNext, plansTouched]);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  // OWNER-SEC-01: GoTrue's captcha check covers /signup too, so signUp sends
  // a Turnstile token (src/lib/auth/captcha.ts). One token per attempt.
  const captcha = useTurnstile({ isAr, theme, action: "signup" });
  // LIVE-29-01: the mobile is checked on «التالي» from step 3, with its own
  // security check, before any account exists (src/components/auth/SignupPhoneCheck.tsx).
  const phoneCheck = useSignupPhoneCheck({ isAr, theme, enabled: BACKEND_MODE === "supabase" });
  // R7 (owner package 2026-11-17): the consent box, unticked by default;
  // «أرسل الطلب» stays disabled until it is ticked.
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [googleLoading, setGoogleLoading] = useState(false);
  const handleChange = (k: string, v: string) => setFormData(d => ({ ...d, [k]: v }));
  // LIVE-04: the plan (and cycle) a /pricing link named.
  const choosePlanFromQuery = useCallback((planId: string, cycle: Cycle | null) => {
    setSelectedPlan(planId);
    if (cycle) setPlanCycle(cycle);
  }, []);
  // L-31: a paid choice on the plans step that the URL's next does not carry
  // waits on this page (step 5's «أكمل اختيارك»); one the next carries goes on
  // through it, as before.
  const plansWaiting = plansCategory && plansChoice ? waitingBilling(entryNext, plansChoice, plansEntryChoice) : null;
  // The plan the sign-up records (selected_plan) and step 5 names: the waiting
  // choice on the plans step, else the old step 4's card.
  const selectedPlan = plansChoice ? (plansWaiting && plansChoice.option ? plansChoice.option.itemId : FREE_SIGNUP_PLAN) : pickedPlan;
  // The billing the chosen plan is bought in (null for the free card).
  const selectedBilling = plansChoice ? plansWaiting : selectedPlan === FREE_SIGNUP_PLAN ? null : planCycleFor(selectedPlan, planCycle);
  // Step 5's «أكمل اختيارك» on the plans step: the choice's checkout, with its
  // code — or, for a code with no plan (owner update, 11 Dec), the code's own
  // page. A code has no billing: it is never saved as a pending plan.
  const plansContinueHref = plansCategory && plansChoice ? nextForChoice(plansCategory, plansChoice) : null;
  const plansWaits = plansCategory && plansChoice ? choiceWaits(entryNext, plansChoice, plansEntryChoice) : false;
  // Merge review I-1: the licence panel's exit once verified follows the
  // step-4 choice (the same link as «أكمل اختيارك» while one waits), not the
  // link's own ?next= the visitor may have changed.
  const licenceNext = plansCategory && plansChoice ? licencePanelNext(entryNext, plansChoice, plansEntryChoice, plansCategory) : entryNext;

  // A consultant registers in Saudi Arabia only (owner answer ٢١٩). Someone
  // who chose another country on step 2 and came back for the consultant card
  // must not keep that country, or a city typed for it, in the form.
  const selectProviderType = useCallback((t: ProviderType) => {
    setProviderType(t);
    // A plan of another role is never carried over to this one.
    setSelectedPlan((p) => (t && p !== FREE_SIGNUP_PLAN && !providerPaidPlanIds(t).includes(p) ? FREE_SIGNUP_PLAN : p));
    if (t === "consultant") {
      setFormData(d => (d.country && d.country !== CONSULTANT_COUNTRY ? { ...d, country: CONSULTANT_COUNTRY, city: "" } : d));
    }
    // Merge review M-11: the lawyer's photo is asked on step 5; one picked on
    // the consultant card is not uploaded as his.
    if (t === "lawyer") setLicenceFile(null);
  }, []);

  // L-26 (owner package 12-10): the card a link named (the /laws-offer button
  // sends ?type=lawyer&next=/laws-offer) is selected AND the form moves on to
  // step 2 — no click on «التالي» over an already ticked card. Once only and
  // from step 1 only (stepOnQueryRole), so «السابق» keeps step 1 on screen.
  const startedFromQuery = useRef(false);
  const selectProviderTypeFromQuery = useCallback((t: ProviderTypeId) => {
    selectProviderType(t);
    if (startedFromQuery.current) return;
    startedFromQuery.current = true;
    setStep((s) => stepOnQueryRole(s, t));
  }, [selectProviderType]);

  // Google sign-up. Same provider and same `redirectTo` as /login and
  // /register/client — one OAuth entry point, one callback.
  //
  // Reachable from the button for all five roles now (see `googleSignUpWorks`
  // below). It does not read `providerType` at all: nothing about the selected
  // role travels to Google or into the callback. The role is chosen again,
  // after sign-in, on the authenticated onboarding page — which is also where
  // a موثّق / معقّب / محكّم names their specialty.
  //
  // Deliberately NO user_type in `redirectTo` and no type query parameter:
  // anything in a URL is user-editable, and `admin` is a real value of the
  // profiles.user_type CHECK constraint, so a type in the URL would be an
  // escalation surface. The account type is chosen after sign-in, on an
  // authenticated page. Do not "optimise" a type back into this URL.
  async function handleGoogleSignUp() {
    if (BACKEND_MODE !== "supabase") return;
    setGoogleError(null);
    setGoogleLoading(true);
    const failed = () => {
      setGoogleError(
        isAr
          ? "تعذّر بدء التسجيل عبر Google. حاول مرة أخرى أو أكمل التسجيل بالبريد الإلكتروني."
          : "Could not start Google sign-up. Try again, or continue with email registration."
      );
      setGoogleLoading(false);
    };
    // Owner 11-Dec: next rides the short-lived cookie /login's Google sign-in
    // uses (postLoginCookie.ts); /auth/callback lands an existing account on
    // it. redirectTo stays bare. Best-effort.
    const stash = stashablePostLoginPath(signupNext);
    if (stash) {
      try {
        document.cookie = postLoginCookieAssignment(stash, window.location.protocol === "https:");
      } catch {
        // Cookies blocked: sign up anyway.
      }
    }
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      // signInWithOAuth builds the authorize URL in the browser and calls
      // window.location.assign on it; it does not call Supabase first, and it
      // returns `error: null` on that path (@supabase/auth-js
      // _handleProviderSignIn). So "provider is not enabled" — the state this
      // ships in until Google is configured — cannot be reported here: the
      // browser has already left. It surfaces only after the redirect, on
      // Supabase's side. This check is therefore defensive only.
      //
      // What IS reachable here is a purely local failure: createClient() throws
      // when NEXT_PUBLIC_SUPABASE_URL / _ANON_KEY are missing from the build,
      // and storing the PKCE verifier throws when storage is unavailable. Those
      // throw rather than return, so the catch below is what renders the error.
      if (error) failed();
      // On success the browser leaves for Google; keep the button disabled.
    } catch {
      failed();
    }
  }

  /**
   * The two sign-up routes this page offers, as two predicates, because they
   * are in two different states. One predicate standing for both — which is
   * what this file used to have — can no longer say anything true about either.
   *
   * ── googleSignUpWorks: all five roles ────────────────────────────────────
   * This screen offers five roles and only two of them — `lawyer` and `firm` —
   * are `profiles.user_type` values in their own right (see the `userType`
   * line in the submit handler below). `notary`, `tracker` and `arbitrator`
   * are the single user_type `provider`, separated by a `sub_role` of
   * 'notary' / 'bailiff' / 'arbitrator' (:375).
   *
   * That used to be why Google could not produce them: the onboarding picker
   * had no provider option, and the claim route provisioned the sector row
   * from the resolved user_type alone, so no discriminant survived the trip
   * and three options could only have been filed as one specialty.
   *
   * Both halves of that are now closed, in application code:
   *   - the onboarding picker offers موثّق, معقّب and محكّم as three separate
   *     options, using these same three ids (src/app/onboarding/page.tsx);
   *   - `POST /api/v1/onboarding/account-type` takes a `subRole` beside the
   *     `pickerId`, validates it against the `provider_profiles.sub_role`
   *     CHECK list AND against the option chosen, refuses rather than
   *     defaulting, and writes the row itself
   *     (src/app/api/v1/onboarding/account-type/route.ts;
   *     `AccountTypeGrant` and `sectorRowValuesFor` in
   *     src/lib/auth/accountTypeClaim.ts).
   *
   * None of that depends on the migration below: the claim creates the
   * `provider_profiles` row in TypeScript, not through the signup trigger.
   *
   * (Whether Google itself answers is a separate, deployment-time question —
   * see `handleGoogleSignUp`, where the "provider is not enabled" case can
   * only surface after the redirect, on Supabase's side.)
   *
   * ── emailSignUpWorks: lawyer and firm only, and why it stays that way ────
   * The email submit at step 4 goes through the signup trigger, and the LIVE
   * trigger's provider branch is, in full:
   *
   *   INSERT INTO public.provider_profiles (user_id)
   *   VALUES (new.id) ON CONFLICT (user_id) DO NOTHING;
   *
   * (supabase/migrations/20260716_security_hardening.sql:53-56 — the latest
   * CREATE OR REPLACE of `handle_new_user`, bound AFTER INSERT ON auth.users
   * at supabase/migrations/20260630_handle_new_user_sectors.sql:111-114.)
   * This page sends `sub_role` in `options.data` (:395) and that branch never
   * reads it. `sub_role` is NOT NULL with no default
   * (supabase/migrations/20260603_phase1_001_profiles.sql:159-160), and ON
   * CONFLICT resolves unique/PK conflicts only — it does not suppress a 23502
   * not_null_violation. The function has no EXCEPTION block, so the error
   * aborts the `auth.users` insert and `signUp` returns a database error,
   * which this page renders verbatim at :420-425.
   * supabase/migrations/20260614_auto_create_role_profiles.sql:122-125 had the
   * `COALESCE(new.raw_user_meta_data->>'sub_role', 'notary')` clamp that makes
   * it work; supabase/migrations/20260616_production_readiness_fixes.sql:139-142
   * dropped it, and 20260630 and 20260716 carried the bare insert forward.
   *
   * supabase/migrations/20260821_fix_provider_signup_sub_role.sql restores that
   * clamp — WRITTEN, NOT APPLIED. A migration file does not apply itself, so
   * until the owner runs it against the live database the paragraph above
   * still describes production.
   *
   * The `lawyer` and `firm` branches were checked the same way and are sound:
   * `lawyer_profiles` has no NOT NULL column without a default beyond its
   * `user_id` PK (…20260603_phase1_001_profiles.sql:92-93, plus
   * `is_accepting_clients BOOLEAN NOT NULL DEFAULT true` at
   * …20260616_production_readiness_fixes.sql:13), and `firm_profiles`'s only
   * such column is `name_ar`, which the trigger supplies
   * (…20260603_phase1_002_entities.sql:36-39, trigger at …20260716:59-64).
   *
   * ── Why "التالي" stays gated, now that Google is not gated ───────────────
   * The choice was between leaving the gate and lifting it early, and the
   * balance moved in favour of leaving it. Lifting it is correct only AFTER
   * the migration runs; if the code is deployed first — which is the normal
   * order — every موثّق, معقّب and محكّم who pressed "التالي" would fill in a
   * licence number, upload documents, choose a plan and receive a raw English
   * Postgres error at the last step. This project's rule is that no control
   * may remain on screen whose action cannot succeed, and that is the rule
   * exactly.
   *
   * What the gate costs is now much smaller than it was. It no longer denies
   * these three an ACCOUNT — the Google button above does that, for all five
   * roles. What it withholds is the professional file: the licence number and
   * the documents, which only this form collects. The note below offers
   * /contact for that, which is a real page whose form POSTs to
   * /api/v1/contact.
   *
   * ── Reversal condition — MET, 21 August 2026 ─────────────────────────────
   * 20260821 was reported run against the live database, which was the single
   * stated condition above, so `emailSignUpWorks` is now `providerType !== null`
   * and the amber note stops rendering by itself.
   *
   * The paragraphs above are kept deliberately rather than deleted. They are
   * the record of why the gate existed and of what has to stay true for it to
   * stay lifted: if 20260821 is rolled back, or a later CREATE OR REPLACE of
   * handle_new_user drops the sub_role clamp again — which is exactly how this
   * broke in the first place, at 20260616 — this line goes back to
   * `providerType === "lawyer" || providerType === "firm"` and the note
   * returns with it.
   *
   * ── The consultant card: email only ──────────────────────────────────────
   * «مستشار قانوني» (owner answer ٢١٩) is registered through this form only
   * (ruling P11). Google carries no signup metadata and the onboarding picker
   * has no consultant option, so a Google sign-up from this card would come
   * back as an ordinary lawyer, an advocate with the court tools. The Google
   * button is therefore not offered for it; "التالي" is.
   */
  const googleSignUpWorks = providerType !== null && providerType !== "consultant";
  const emailSignUpWorks = providerType !== null;

  // L-36 / QA13-01 (release 18): the lawyer card may leave the e-mail empty
  // while the WhatsApp sign-up switch is on (GET /api/v1/auth/signup-options;
  // the database guard 20270113_10 reads the same switch). Read once; any
  // failure keeps the e-mail required. `emailOptional` is the ONE constant the
  // step-3 rule, the label and the placeholder at signUp all read.
  const [lawyerEmailOptional, setLawyerEmailOptional] = useState(false);
  useEffect(() => {
    if (BACKEND_MODE !== "supabase") return;
    let live = true;
    fetch(SIGNUP_OPTIONS_API, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (live) setLawyerEmailOptional(lawyerEmailOptionalFrom(body));
      })
      .catch(() => {
        // The e-mail stays required.
      });
    return () => {
      live = false;
    };
  }, []);
  const emailOptional = emailOptionalFor(providerType, lawyerEmailOptional);

  // L-17: what step 2 still lacks — the same rule canNext() applies below,
  // listed under «التالي» so the button is never disabled with no word.
  const step2Gaps = step2Missing({
    providerType,
    needsProof: needsLicenceProofFor(providerType),
    data: formData,
    hasLicenceFile: licenceFile !== null,
  });
  // S1-a: the same for step 3 (e-mail, mobile, password) — ./step3Missing.ts.
  // L-36: the e-mail may be empty for the lawyer card while the option is on.
  const step3Gaps = step3Missing(formData, { emailOptional });

  const canNext = () => {
    // Step 1 is gated on more than "a role is selected". For موثّق, معقّب and
    // محكّم the EMAIL submit at step 4 cannot succeed in Supabase mode (see
    // `emailSignUpWorks` above), so letting "التالي" through would walk the
    // user across a licence number, a password and a plan into a database
    // error in English. The project rule is that no control stays on screen
    // whose action cannot succeed; this is that rule applied to the Next
    // button. Their working route is the Google button, which is not gated.
    // Demo mode is exempt because it never calls Supabase — `setDemoSession`
    // completes locally for all five roles.
    if (step === 1) return providerType !== null && (BACKEND_MODE !== "supabase" || emailSignUpWorks);
    // A licence of spaces only is not a licence (BUG-09). R9a (l11): an
    // advocate's number must also look like one — digits with the registry's
    // separators (soft; the exact format still waits on owner question ١١٠).
    // L-17: the rule is step2Missing() (./step2Missing.ts), unchanged.
    if (step === 2) return step2Gaps.length === 0;
    // S1-a: a shaped, non-throwaway e-mail, a Saudi mobile and 8+ characters
    // of password — the rule is step3Missing() (./step3Missing.ts), unchanged
    // (L-36: the lawyer card may leave the e-mail empty while the option is on).
    if (step === 3) return step3Gaps.length === 0;
    // L-31: a card picked on the plans step waits for its duration (or team, or pack).
    if (step === 4) return !!selectedPlan && (!plansChoice || plansChoiceReady(plansChoice)) && termsAccepted;
    return true;
  };

  const stepLabels = isAr
    ? ["نوع الحساب", "بياناتك المهنية", "الحساب والوثائق", "الباقة", "مكتمل"]
    : ["Account Type", "Professional Info", "Account & Docs", "Plan", "Done"];

  const totalSteps = 4;

  return (
    <div dir={dir} className="min-h-screen bg-surface font-body dark:bg-dark-bg transition-colors duration-300">
      <Suspense fallback={null}>
        <ProviderTypeFromQuery onType={selectProviderTypeFromQuery} onPlan={choosePlanFromQuery} />
      </Suspense>
      <div className="flex min-h-screen">

        {/* ── Brand panel ── */}
        <div className="hidden md:flex md:w-[42%] lg:w-[46%] relative overflow-hidden bg-royal flex-col justify-between p-10 lg:p-14">
          <div className="absolute inset-0 pointer-events-none">
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_70%_80%,rgba(200,167,98,0.15),transparent_60%)]" />
            <svg className="absolute inset-0 w-full h-full opacity-[0.04]" xmlns="http://www.w3.org/2000/svg">
              <defs><pattern id="grid2" width="48" height="48" patternUnits="userSpaceOnUse"><path d="M 48 0 L 0 0 0 48" fill="none" stroke="white" strokeWidth="0.5" /></pattern></defs>
              <rect width="100%" height="100%" fill="url(#grid2)" />
            </svg>
          </div>

          {/* Logo */}
          <div className="relative z-10">
            <a href="/" className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/10 text-white border border-white/20">
                <Scales weight="bold" size={22} />
              </div>
              <span className="font-brand text-2xl font-bold text-white">{isAr ? "نظامي" : "Nezamy"}</span>
            </a>
          </div>

          {/* Center */}
          <div className="relative z-10">
            <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10 border border-white/15 text-gold">
              <Gavel size={32} weight="duotone" />
            </div>
            <h2 className="font-brand text-3xl font-bold text-white">
              {isAr ? "انضم كمقدم خدمة" : "Join as Service Provider"}
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-white/60">
              {isAr
                ? "انضم إلى المحامين المرخّصين في نظامي، وأدِر مكتبك بالمكتبة القانونية السعودية الأشمل وأدوات الذكاء الاصطناعي القانوني المتخصصة."
                : "Join the licensed lawyers on Nezamy and run your office with the most comprehensive Saudi legal library and specialized legal AI tools."}
            </p>

            {/* Benefits */}
            <div className="mt-8 space-y-4">
              {[
                { icon: Brain, labelAr: "AI قانوني متقدم لمكتبك", labelEn: "Advanced legal AI for your firm" },
                { icon: CurrencyDollar, labelAr: "طلباتك وموكلوك في مكان واحد", labelEn: "Your requests and clients in one place" },
                { icon: Star, labelAr: "طلبات العملاء تصلك عبر المنصة", labelEn: "Client requests reach you through the platform" },
              ].map((item, i) => {
                const Icon = item.icon;
                return (
                  <div key={i} className="flex items-center gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-gold">
                      <Icon size={18} weight="duotone" />
                    </span>
                    <span className="text-sm text-white/80">{isAr ? item.labelAr : item.labelEn}</span>
                  </div>
                );
              })}
            </div>

            {/* Step tracker */}
            <div className="mt-10 space-y-2.5">
              {stepLabels.map((label, i) => (
                <div key={i} className="flex items-center gap-3">
                  <div className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors ${
                    i + 1 < step ? "bg-gold text-white" : i + 1 === step ? "bg-white text-royal" : "bg-white/10 text-white/40"
                  }`}>
                    {i + 1 < step ? <Check size={12} weight="bold" /> : i + 1}
                  </div>
                  <span className={`text-sm transition-colors ${i + 1 === step ? "font-semibold text-white" : i + 1 < step ? "text-white/70" : "text-white/30"}`}>
                    {label}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Bottom */}
          <div className="relative z-10 text-sm text-white/40">
            {isAr ? "طالب خدمة؟" : "Looking for services?"}{" "}
            <a href={withNext("/register/client", linkNext.next)} className="text-gold hover:underline">{isAr ? "سجّل كعميل" : "Register as client"}</a>
          </div>
        </div>

        {/* ── Form panel ── */}
        <div className="flex flex-1 flex-col">
          {/* Top bar */}
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-dark-border md:px-8">
            <a href="/" className="flex items-center gap-2 md:hidden">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-royal text-white">
                <Scales weight="bold" size={18} />
              </div>
              <span className="font-brand text-xl font-bold text-royal">{isAr ? "نظامي" : "Nezamy"}</span>
            </a>
            <div className="hidden text-sm text-ink-muted dark:text-gray-400 md:flex">
              {isAr ? "تسجيل مقدم خدمة" : "Service Provider Registration"}
            </div>
            <div className="flex items-center gap-2">
              <button onClick={toggleLang} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-ink-muted transition-colors hover:text-royal dark:border-dark-border dark:text-gray-400 dark:hover:text-gold">
                {isAr ? "EN" : "عربي"}
              </button>
              <button onClick={toggleTheme} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-ink-muted dark:border-dark-border dark:text-gray-400">
                {theme === "light" ? "🌙" : "☀️"}
              </button>
            </div>
          </div>

          <div className="flex flex-1 items-start justify-center px-5 py-10 md:px-12 md:py-12">
            <div className="w-full max-w-[520px]">
              {/* Progress */}
              {step < 5 && (
                <div className="mb-8 flex items-center justify-between">
                  <StepIndicator step={step} total={totalSteps} />
                  <span className="text-xs text-ink-faint dark:text-gray-500">
                    {isAr ? `خطوة ${step} من ٤` : `Step ${step} of 4`}
                  </span>
                </div>
              )}

              {/* Step content */}
              <AnimatePresence mode="wait">
                {step === 1 && <Step1 key="s1" isAr={isAr} selected={providerType} onSelect={selectProviderType} />}
                {step === 2 && <Step2 key="s2" isAr={isAr} providerType={providerType} data={formData} onChange={handleChange} selectedSpecs={selectedSpecs} setSelectedSpecs={setSelectedSpecs} licenceFile={licenceFile} onLicenceFile={setLicenceFile} />}
                {step === 3 && <Step3 key="s3" isAr={isAr} data={formData} onChange={handleChange} providerType={providerType} emailOptional={emailOptional} />}
                {step === 4 && !plansCategory && <Step4 key="s4" isAr={isAr} providerType={providerType} selectedPlan={selectedPlan} onSelect={setSelectedPlan} cycle={planCycle} onCycle={setPlanCycle} />}
                {step === 4 && plansCategory && plansChoice && <Step4Plans key={`s4-${plansCategory}`} isAr={isAr} category={plansCategory} choice={plansChoice} entryChoice={plansEntryChoice} onChoice={choosePlans} />}
                {step === 5 && <Step5 key="s5" isAr={isAr} providerType={providerType} selectedPlan={selectedPlan} verificationOwnsStatus={needsLicenceProofFor(providerType) && signupHasSession} noEmail={signupNoEmail} />}
              </AnimatePresence>

              {/* Owner decisions ٢٠–٢١ and ٢٧: licence photo + the e-mail
                  code, right here when signUp gave a session;
                  otherwise after e-mail confirmation and sign-in. */}
              {step === 5 && needsLicenceProofFor(providerType) && (
                <div className="mt-8">
                  {signupHasSession && phoneStepPending ? (
                    // The licence panel mounts only once the mobile is
                    // confirmed: before that the proxy refuses its API
                    // (phone_unverified) and it would leave the page.
                    <PhoneOtpPanel showSignOut={false} onDone={onPhoneDone} />
                  ) : signupHasSession ? (
                    // l24 (owner ١٣): no redirect while a chosen paid plan's payment waits below.
                    <LawyerVerificationPanel isAr={isAr} initialFile={licenceFile} fullName={formData.registryFullName?.trim() || null} autoRedirect={!selectedBilling} next={licenceNext} onLicenceOnFile={setLicenceOnFile} onPhoneUnverified={onPhoneUnverified} />
                  ) : (
                    <div className="rounded-2xl border border-slate-200 bg-white p-5 text-start text-sm text-ink dark:border-white/10 dark:bg-dark-card dark:text-gray-300">
                      <p>
                        {/* L-36 (release 18): no e-mail to confirm for an e-mail-less sign-up. */}
                        {signupNoEmail
                          ? (isAr
                              ? `سجّل الدخول برقم جوالك وكلمة المرور، ثم ارفع صورة الترخيص لإكمال التوثيق. ${NO_EMAIL_NOTICE_AR}`
                              : `Sign in with your mobile number and password, then upload your licence photo to complete verification. ${NO_EMAIL_NOTICE_EN}`)
                          : isAr
                            ? "أكّد بريدك الإلكتروني من الرسالة التي وصلتك، ثم سجّل الدخول وارفع صورة الترخيص لإكمال التوثيق."
                            : "Confirm your e-mail from the message we sent, then sign in and upload your licence photo to complete verification."}
                      </p>
                      <a href={verifyHrefWithNext(signupNext)} className="mt-3 inline-block font-semibold text-royal underline-offset-2 hover:underline dark:text-gold">
                        {isAr ? "إكمال توثيق الترخيص" : "Finish licence verification"}
                      </a>
                    </div>
                  )}
                </div>
              )}

              {/* LIVE-04 (batch l18): the plan chosen on step 4 (or on /pricing)
                  is not lost — once the account exists and its mobile is
                  confirmed, a button takes it to payment (or to the plans
                  page while online payment is off). Mounted only then, so the
                  payment-status read is never refused for an unconfirmed
                  mobile. */}
              {!plansCategory && step === 5 && signupHasSession && !phoneStepPending && selectedBilling && (
                <div className="mt-6">
                  <SignupPlanNextStep planId={selectedPlan} planName={signupPlanName(providerType, selectedPlan, isAr)} billing={selectedBilling} isAr={isAr} />
                </div>
              )}
              {/* L-31: the same for a choice on the plans step — its checkout,
                  with the code it carries, or a code's own page. */}
              {plansCategory && plansChoice && step === 5 && signupHasSession && !phoneStepPending && plansWaits && plansContinueHref && (
                <div className="mt-6">
                  {needsLicenceProofFor(providerType) && !licenceOnFile ? (
                    // Merge review I-3: the licence photo first — a button here would invite leaving before it.
                    <p className="rounded-2xl border border-dashed border-royal/40 p-4 text-start text-xs leading-relaxed text-ink-muted dark:border-gold/30 dark:text-gray-400">
                      {isAr ? (
                        <>اختيارك «<bdi>{choiceName(plansCategory, plansChoice, "ar")}</bdi>» محفوظ: ارفع صورة الترخيص أعلاه أولاً، ثم يظهر هنا زر إكماله.</>
                      ) : (
                        <>Your choice «<bdi>{choiceName(plansCategory, plansChoice, "en")}</bdi>» is kept: upload your licence photo above first, then the button to finish it appears here.</>
                      )}
                    </p>
                  ) : (
                    <PlansChoiceContinue href={plansContinueHref} name={choiceName(plansCategory, plansChoice, isAr ? "ar" : "en") ?? ""} codeOnly={isCodeOnly(plansChoice)} isAr={isAr} />
                  )}
                </div>
              )}

              {/* LIVE-29-01: the mobile check of step 3 (its own Turnstile). */}
              {(step === 3 || (step === 4 && phoneCheck.recheckShown)) && <SignupPhoneCheckBox control={phoneCheck} isAr={isAr} phone={formData.phone ?? ""} />}

              {/* R7 consent — on the step that creates the account. */}
              {step === 4 && (
                <div className="mt-6">
                  <TermsConsentCheckbox checked={termsAccepted} onChange={setTermsAccepted} isAr={isAr} disabled={authLoading} />
                </div>
              )}

              {/* Security check (Turnstile) on the step that calls signUp. */}
              {step === 4 && BACKEND_MODE === "supabase" && (
                <div className="mt-6">
                  <TurnstileWidget control={captcha} isAr={isAr} />
                </div>
              )}

              {/* Navigation */}
              {step < 5 && (
                <div className="mt-8 flex items-center justify-between gap-3">
                  {step > 1 ? (
                    <button
                      onClick={() => setStep(s => (s - 1) as Step)}
                      className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-medium text-ink-muted transition-all hover:border-royal/20 hover:text-royal dark:border-white/10 dark:bg-dark-card dark:text-gray-400 dark:hover:text-gold"
                    >
                      {isAr ? <ArrowRight size={16} /> : <ArrowLeft size={16} />}
                      {isAr ? "السابق" : "Back"}
                    </button>
                  ) : (
                    <a href={withNext("/register", linkNext.next)} className="flex items-center gap-2 text-sm text-ink-muted hover:text-royal transition-colors dark:text-gray-400 dark:hover:text-gold">
                      {isAr ? <ArrowRight size={16} /> : <ArrowLeft size={16} />}
                      {isAr ? "تغيير نوع المستخدم" : "Change user type"}
                    </a>
                  )}
                  <motion.button
                    whileHover={{ scale: canNext() ? 1.02 : 1 }}
                    whileTap={{ scale: canNext() ? 0.98 : 1 }}
                    onClick={async () => {
                      if (!canNext()) return;
                      trackEventOnce("sign_up_start", { account: "provider" });
                      if (step === 4) {
                        // Unreachable without a card: step 1's canNext needs one.
                        if (providerType === null) return;
                        // user_type and sub_role, plus practice_kind for a
                        // consultant only (signupMetadata.ts).
                        const signupMeta = providerSignupMetadata(providerType);
                        const userType: UserType = signupMeta.user_type;
                        const subRole = signupMeta.sub_role;
                        // L-36: the display name (the lawyer's from his four-part
                        // name), the country, the licence and the four-part name;
                        // the lawyer sends no city, years or specialties
                        // (./signupProfile.ts).
                        const profileMeta = signupProfileMetadata({ providerType, data: formData, selectedSpecs, needsProof: needsLicenceProofFor(providerType) });
                        const country = profileMeta.country_code;
                        const displayName = profileMeta.display_name;
                        // LIVE-03: nothing is bought at sign-up — every account
                        // starts free (the server decides the tier from what is
                        // paid; the chosen plan is only remembered below).
                        const tier = "free" as const;

                        // ── Supabase Mode ──
                        if (BACKEND_MODE === "supabase") {
                          setAuthLoading(true);
                          setAuthError(null);
                          try {
                            const supabase = createClient();
                            const phoneResult = normalizeSaudiMobile(formData.phone);
                            if (!phoneResult.ok) {
                              setAuthError(isAr ? saudiMobileMessage(phoneResult) : "Invalid mobile number");
                              setAuthLoading(false);
                              return;
                            }
                            const normalizedPhone = phoneResult.e164;
                            // No live token, no request (GoTrue would only
                            // answer captcha_failed).
                            if (!canSubmitWithCaptcha(captcha.state)) {
                              setAuthError(captchaSubmitError(captcha.state, isAr) || null);
                              setAuthLoading(false);
                              return;
                            }
                            // L-36 / QA13-01 (release 18): the lawyer card with the
                            // option on and an empty (or spaces-only) e-mail sends a
                            // fresh no-email placeholder, made here from a random id
                            // and nothing else (./signupEmail.ts); a typed e-mail, or
                            // any other card, is sent exactly as before.
                            const { email: signupEmail, noEmail: signupWithoutEmail } = signupEmailFor(
                              { typed: formData.email, emailOptional, mobileOk: phoneResult.ok },
                              () => crypto.randomUUID(),
                            );
                            const { data: signUpData, error } = await supabase.auth.signUp({
                              email: signupEmail,
                              password: formData.password,
                              options: withSignupCaptcha({
                                  ...signupMeta,
                                  // R9: «مكتب استشارات مرخص (م١٨)» only; nothing for a law firm.
                                  ...firmKindMetadata(providerType, formData.firmKind),
                                  ...profileMeta,
                                  tier,
                                  phone: normalizedPhone,
                                  credit_balance: 0,
                                  credits_max: 0,
                                  display_mode: "full",
                                  // LIVE-01 (batch l18): the form asked everything the
                                  // onboarding wizard would (type, sub-role, name, mobile,
                                  // city), so a provider (notary / agent / arbitrator) is
                                  // not sent through it again; lawyer and firm were exempt
                                  // already (onboardingGate.ts).
                                  onboarding_completed: true,
                                  provider_type: providerType,
                                  verification_docs: formData.verification_docs
                                    ? formData.verification_docs.split(", ")
                                    : [],
                                  // LIVE-04: the price-book id chosen on step 4 ("free"
                                  // for the free card) and its cycle — a reminder only;
                                  // nothing reads it to grant anything.
                                  selected_plan: selectedPlan,
                                  ...(selectedBilling ? { selected_billing: selectedBilling } : {}),
                                  // R7: the version the box above accepted.
                                  // Without a session (email confirmation on)
                                  // the server records it as 'signup' on the
                                  // first signed-in request (terms-acceptance
                                  // GET), and only for an account with no row.
                                  terms_version: CURRENT_TERMS_VERSION,
                                  ...(providerType === "arbitrator" && {
                                    arbitration_center: formData.arbitrationCenter,
                                  }),
                                  ...(providerType === "tracker" && {
                                    gov_entity: formData.govEntity,
                                  }),
                              }, captcha.token),
                            });
                            // Spent whatever GoTrue answered; the next
                            // attempt gets a fresh challenge.
                            captcha.spend();

                            // L-36: the database refused an e-mail-less account (the
                            // 20270113_10 guard: switch off, number on another account,
                            // …) — GoTrue says only «Database error saving new user».
                            // One fixed line; other errors (Turnstile, password, rate
                            // limit) are translated below as before.
                            if (error && signupWithoutEmail && isDatabaseSignupError(error)) {
                              setAuthError(isAr ? NO_EMAIL_SIGNUP_REFUSED_AR : NO_EMAIL_SIGNUP_REFUSED_EN);
                              setAuthLoading(false);
                              return;
                            }

                            // l20 fixer (review F3): the database refused the account — the
                            // 20261215_41 phone guard among the causes. Ask the number once
                            // more (fresh token): taken → the owner's ٢٣٥ notice, else the
                            // server error as before (SignupPhoneCheckBox on this step).
                            if (error && signupFailureNext(error, phoneCheck.enabled, normalizedPhone) === "recheck_phone") {
                              phoneCheck.recheck(normalizedPhone, { email: signupEmail, licence: formData.licenseNumber });
                              setAuthError(null);
                              setAuthLoading(false);
                              return;
                            }
                            if (error) {
                              // BUG-09: every GoTrue failure in the screen's
                              // language (captcha included), never the raw text.
                              setAuthError(translateAuthError(error, { context: "signup", isAr }));
                              setAuthLoading(false);
                              return;
                            }
                            setSignupNoEmail(signupWithoutEmail);

                            // R7: record the acceptance now when signUp gave a
                            // session. Best-effort — a failure is healed by the
                            // metadata path above on the next signed-in visit.
                            if (signUpData.session) await recordTermsAcceptance("signup");

                            // Batch l15: with a session and the admin's switch
                            // on, the account's WhatsApp code comes first.
                            // A-10 / E-15 (batch l16): a lawyer does it right
                            // here on the last step (PhoneOtpPanel), then the
                            // licence panel uploads the photo he already picked
                            // — never picked twice. Every other provider still
                            // goes to /verify-phone. Without a session nothing
                            // changes.
                            if (signUpData.session && (await phoneOtpRequiredNow())) {
                              // LIVE-04: the chosen plan waits for the code
                              // (/verify-phone sends it on to payment). A
                              // lawyer stays here on step 5, but a reload
                              // before his code lands on /verify-phone, so
                              // his choice is kept too (l18 review N7); it is
                              // cleared once he confirms here.
                              if (selectedBilling) savePendingPlanChoice(sessionStorageOrNull(), selectedPlan, selectedBilling);
                              if (!needsLicenceProofFor(providerType)) {
                                // Owner 11-Dec: with the choice the visitor
                                // came with (a firm plan's checkout and its code).
                                window.location.assign(verifyPhoneHrefForNext(signupNext));
                                return;
                              }
                              setPhoneStepPending(true);
                            }
                            setSignupHasSession(Boolean(signUpData.session));

                            setStep(5);
                          } catch {
                            // signUp threw (network): the token may have
                            // reached GoTrue, so it is not reused.
                            captcha.spend();
                            setAuthError(isAr ? "حدث خطأ، حاول مرة أخرى" : "An error occurred, please try again");
                          } finally {
                            setAuthLoading(false);
                          }
                          return;
                        }

                        // ── Demo Mode ──
                        const session: UserSession = {
                          isLoggedIn: true,
                          userType,
                          subRole,
                          name: displayName,
                          tier,
                          credits: 50,
                          creditsMax: 100,
                          dashboardMode: "full",
                          permissions: getPermissions(userType, tier),
                          country,
                          providerSpecialties: selectedSpecs,
                          // The demo twin of lawyer_profiles.practice_kind;
                          // absent reads as an advocate (useUser).
                          ...(signupMeta.practice_kind ? { practiceKind: signupMeta.practice_kind } : {}),
                        };
                        setDemoSession(session);
                        setStep(5);
                      } else {
                        // LIVE-29-01: a number taken by another account stops here.
                        if (step === 3 && !(await phoneCheck.check(formData.phone ?? ""))) return;
                        setStep(s => (s + 1) as Step);
                      }
                    }}
                    disabled={!canNext() || authLoading || phoneCheck.checking}
                    aria-describedby={step === 2 && step2Gaps.length > 0 ? "step2-missing" : step === 3 && step3Gaps.length > 0 ? "step3-missing" : undefined}
                    className="flex-1 rounded-xl bg-royal py-3.5 text-sm font-semibold text-white shadow-[0_4px_16px_-4px_rgba(11,61,46,0.4)] transition-all disabled:opacity-40 hover:bg-royal-light hover:shadow-[0_8px_24px_-4px_rgba(11,61,46,0.5)]"
                  >
                    {authLoading
                      ? (isAr ? "جاري التسجيل..." : "Creating account...")
                      : step === 4
                        ? (isAr ? "أرسل الطلب" : "Submit Application")
                        : (isAr ? "التالي" : "Next")}
                  </motion.button>
                </div>
              )}

              {/* L-17 (owner package 12-10): «التالي» is disabled until step 2
                  is complete — say what is still missing, right under it. */}
              {step === 2 && step2Gaps.length > 0 && (
                <div
                  id="step2-missing"
                  role="status"
                  aria-live="polite"
                  className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-700/40 dark:bg-amber-900/20 dark:text-amber-200"
                >
                  <p className="font-semibold">{isAr ? STEP2_MISSING_TITLE_AR : STEP2_MISSING_TITLE_EN}</p>
                  <ul className="mt-1 list-disc space-y-0.5 ps-5">
                    {step2Gaps.map((gap) => (
                      <li key={gap}>{step2GapLabel(gap, providerType, isAr)}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* S1-a (owner package 12-10): the same on step 3 — a short
                  e-mail, mobile or password no longer leaves «التالي»
                  disabled with no word. */}
              {step === 3 && step3Gaps.length > 0 && (
                <div
                  id="step3-missing"
                  role="status"
                  aria-live="polite"
                  className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-700/40 dark:bg-amber-900/20 dark:text-amber-200"
                >
                  <p className="font-semibold">{isAr ? STEP2_MISSING_TITLE_AR : STEP2_MISSING_TITLE_EN}</p>
                  <ul className="mt-1 list-disc space-y-0.5 ps-5">
                    {step3Gaps.map((gap) => (
                      <li key={gap}>{step3GapLabel(gap, isAr)}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Auth error */}
              {authError && step === 4 && (
                <div className="mt-3 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 p-3 text-sm text-red-700 dark:text-red-300">
                  {authError}
                  {/* Owner 11-Dec: an existing account is offered sign-in, the choice kept. */}
                  {isAccountExistsMessage(authError) && (
                    <a href={signInHrefForNext(linkNext.signIn)} className="ms-2 font-semibold text-royal hover:underline dark:text-gold">{isAr ? "سجّل دخولك" : "Sign in"}</a>
                  )}
                  {/* owner v3 (L-27 reversed): a frozen account keeps its e-mail and number — say so, with the next steps */}
                  {isAccountExistsMessage(authError) && <FrozenHeldNote kind="account" isAr={isAr} className="mt-2" />}
                </div>
              )}

              {/* OR Google — step 1 only, before any professional data is typed,
                  so nothing the user entered is lost by switching route.
                  Rendered only in Supabase mode: in demo mode there is no auth
                  backend at all, and a button that cannot do anything must not
                  be on screen.

                  Shown for all five roles now: a Google sign-up can finish for
                  every one of them, including موثّق, مراجع حكومي and محكّم, because
                  the onboarding picker offers those three and the account-type
                  claim carries the specialty into `provider_profiles.sub_role`.
                  See `googleSignUpWorks` above. "التالي" is still disabled for
                  those three — that is the EMAIL route, and it is a separate
                  predicate for a separate reason. */}
              {step === 1 && BACKEND_MODE === "supabase" && googleSignUpWorks && (
                <div className="mt-6">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="flex-1 h-px bg-slate-200 dark:bg-white/10" />
                    <span className="text-xs text-ink-faint dark:text-gray-600 uppercase">{isAr ? "أو" : "OR"}</span>
                    <div className="flex-1 h-px bg-slate-200 dark:bg-white/10" />
                  </div>
                  <button
                    onClick={handleGoogleSignUp}
                    disabled={googleLoading}
                    className="w-full flex items-center justify-center gap-3 rounded-xl border border-slate-200 bg-white py-3.5 text-sm font-semibold text-ink transition-all disabled:opacity-40 hover:border-slate-300 dark:border-white/10 dark:bg-dark-card"
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                      <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                      <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                      <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05"/>
                      <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                    </svg>
                    {googleLoading
                      ? (isAr ? "جاري التحويل إلى Google..." : "Redirecting to Google...")
                      : (isAr ? "المتابعة بحساب Google" : "Continue with Google")}
                  </button>

                  {googleError && (
                    <div className="mt-3 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 p-3 text-sm text-red-700 dark:text-red-300">
                      {googleError}
                    </div>
                  )}

                  {/* Every clause here is checked against what the code does:

                      - "لا يُرسل رقم الترخيص…" — the OAuth call carries no
                        `data` payload at all (see handleGoogleSignUp).
                      - the names in quotes are verbatim the onboarding
                        picker's own labels — «محامي / مستشار» and «شركة
                        محاماة» for lawyer and firm, «موثّق» / «مراجع حكومي» /
                        «محكّم» for the other three
                        (src/app/onboarding/page.tsx) — so the user is told the
                        words they will actually see on the next screen.
                      - "رقم جوالك" — onboarding will not advance without a
                        Saudi mobile; saying so here stops it being a surprise.
                      - "غير موثّق … لا يظهر في نتائج البحث" — the claim creates
                        lawyer_profiles / firm_profiles / provider_profiles, but
                        verification_status takes its column default of
                        'pending' in every one of them
                        (…20260603_phase1_001_profiles.sql:110 and :167,
                        …_002_entities.sql:56). The marketplace requires
                        'verified' (…20260815_marketplace_excludes_ai_workspace.sql:49),
                        and so does the public-read RLS policy on
                        lawyer_profiles itself (…_001_profiles.sql:133).
                        So the file is genuinely not listed, and this paragraph
                        must not imply it was submitted or is under review.

                      The last sentence differs by role, and it has to: for a
                      lawyer or a firm the email steps on this page are the way
                      to submit the full professional file, and for the other
                      three those steps are not available yet — the trigger
                      repair is written and unapplied (see `emailSignUpWorks`).
                      Saying "complete the email registration" to a موثّق would
                      point at a "التالي" that is deliberately disabled. */}
                  <p className="mt-3 text-xs leading-relaxed text-ink-muted dark:text-gray-400">
                    {isAr
                      ? (emailSignUpWorks
                          ? "يُنشئ Google حسابك فقط، ولا يُرسل رقم الترخيص أو التخصص أو الوثائق. بعد تسجيل الدخول تختار «محامي / مستشار» أو «شركة محاماة» وتُدخل رقم جوالك، فتصل إلى لوحة التحكم — ويبقى ملفك المهني غير موثّق ولا يظهر في نتائج البحث حتى تراجعه إدارة المنصّة. ولتقديم ملفك المهني كاملاً الآن، أكمل خطوات التسجيل بالبريد الإلكتروني في هذه الصفحة."
                          : "يُنشئ Google حسابك فقط، ولا يُرسل رقم الترخيص أو التخصص أو الوثائق. بعد تسجيل الدخول تختار «موثّق» أو «مراجع حكومي» أو «محكّم» وتُدخل رقم جوالك، فيُسجَّل تخصصك مع حسابك وتصل إلى لوحة التحكم — ويبقى ملفك المهني غير موثّق ولا يظهر في نتائج البحث حتى تراجعه إدارة المنصّة.")
                      : (emailSignUpWorks
                          ? "Google creates your account only — it does not send your licence number, specialty or documents. After signing in you choose “Lawyer / Consultant” or “Law Firm” and enter your mobile number, which brings you to your dashboard — your professional file stays unverified and does not appear in search results until the platform administrators review it. To submit your full professional application now, complete the email registration steps on this page."
                          : "Google creates your account only — it does not send your licence number, specialty or documents. After signing in you choose “Notary”, “Gov. Agent” or “Arbitrator” and enter your mobile number, which records your specialty with your account and brings you to your dashboard — your professional file stays unverified and does not appear in search results until the platform administrators review it.")}
                  </p>
                </div>
              )}

              {/* The other three roles: the Google button above IS shown to
                  them now, and "التالي" is still disabled. That combination is
                  the whole point of this note, and it is why the copy is
                  scoped so carefully.

                  What it must be true about, at the same time:
                    - the EMAIL form ON THIS PAGE cannot create these three
                      accounts until 20260821 is applied to the live database
                      (see `emailSignUpWorks`), so it must not point at
                      "التالي";
                    - and it must NOT say a service-provider account cannot be
                      created at all, which is what this block used to say
                      ("لا عبر Google ولا بالبريد الإلكتروني"). That sentence
                      became false the moment the onboarding picker gained the
                      three options and the claim route learned to carry a
                      sub_role.

                  So it names the route that exists and the route that does
                  not, and says which step is missing for the second — without
                  claiming anything about whether Google is configured, which
                  this page cannot know (see handleGoogleSignUp).

                  /contact stays: it is a real page whose form POSTs to
                  /api/v1/contact, and it is the only way to hand over a
                  licence number and documents while this form is gated.

                  Gated on Supabase mode because in demo mode there is no
                  trigger to fail: `setDemoSession` completes locally for all
                  five roles and `canNext` leaves "التالي" enabled there.

                  When the owner confirms 20260821 has run, `emailSignUpWorks`
                  becomes `providerType !== null` and this block stops
                  rendering by itself. */}
              {step === 1 && BACKEND_MODE === "supabase" && providerType !== null && !emailSignUpWorks && (
                <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-500/20 dark:bg-amber-500/5">
                  <p className="text-xs leading-relaxed text-ink-muted dark:text-gray-300">
                    {isAr
                      ? "لدور «موثّق» أو «مراجع حكومي» أو «محكّم»، إنشاء الحساب يمرّ عبر زر «المتابعة بحساب Google» أعلاه: تختار تخصصك بعد تسجيل الدخول فيُسجَّل مع حسابك. أما إكمال التسجيل بالبريد الإلكتروني من هذه الصفحة — وهو المسار الذي يُرسل معه رقم الترخيص والوثائق — فغير متاح لهذه الأدوار الثلاث بعد، بسبب خلل تقني في إنشاء حسابات هذا النوع بالبريد. أُعِدَّ إصلاح هذا الخلل ويحتاج تفعيله إلى خطوتين من فريق المنصّة: تطبيقه على قاعدة البيانات، ثم نشر تحديث لهذه الصفحة. ولذلك أوقفنا زر «التالي» لهذه الأدوار بدل أن تملأ بياناتك ووثائقك ثم يفشل الطلب في آخر خطوة."
                      : "For a notary, government-transactions agent or arbitrator, the account is created through the “Continue with Google” button above: you choose your specialty after signing in and it is recorded with your account. Completing registration by email on this page — the route that also submits your licence number and documents — is not available for these three roles yet, because of a technical fault in creating accounts of this type by email. A fix has been prepared and switching it on takes two steps by the platform team: applying it to the database, then deploying an update to this page. That is why we have disabled “Next” for these roles rather than let you fill in your details and documents and have the application fail at the last step."}
                  </p>
                  <p className="mt-2 text-xs leading-relaxed text-ink-muted dark:text-gray-300">
                    {isAr ? (
                      <>
                        ولتقديم رقم ترخيصك ووثائقك الآن، أو إن تعذّر عليك التسجيل عبر Google، راسل إدارة المنصّة عبر{" "}
                        <a href="/contact" className="font-semibold text-royal underline hover:no-underline dark:text-gold">صفحة «اتصل بنا»</a>
                        {" "}واذكر تخصصك ورقم ترخيصك.
                      </>
                    ) : (
                      <>
                        To submit your licence number and documents now, or if you cannot register with Google, contact the platform team through the{" "}
                        <a href="/contact" className="font-semibold text-royal underline hover:no-underline dark:text-gold">contact page</a>
                        {" "}with your specialty and licence number.
                      </>
                    )}
                  </p>
                </div>
              )}

              {step === 1 && (
                <p className="mt-5 text-center text-xs text-ink-muted dark:text-gray-400">
                  {isAr ? "لديك حساب بالفعل؟" : "Already have an account?"}{" "}
                  <a href={signInHrefForNext(linkNext.signIn)} className="font-semibold text-royal hover:underline dark:text-gold">{isAr ? "سجّل دخولك" : "Sign in"}</a>
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
