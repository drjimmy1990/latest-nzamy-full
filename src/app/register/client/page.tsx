"use client";

import { motion, AnimatePresence } from "framer-motion";
import { useState, useEffect, useMemo } from "react";
import {
  User,
  Buildings,
  Bank,
  Handshake,
  ArrowLeft,
  ArrowRight,
  Check,
  EnvelopeSimple,
  Phone,
  Lock,
  Eye,
  EyeSlash,
  Scales,
  Shield,
  Star,
  IdentificationCard,
  MapPin,
} from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";

import { ClientType, Step } from "./types";
import { StepIndicator, Step1, Step2, Step3, Step4, StepPlans } from "./components/Steps";
import { clientStepLabels, clientStepOrder, nextClientStep, prevClientStep, stepPosition } from "./clientSteps";
import { setDemoSession, getPermissions } from "@/hooks/useUser";
import type { UserSession, UserType } from "@/hooks/useUser";
import { createClient } from "@/lib/supabase/client";
import { normalizeSaudiMobile, saudiMobileMessage } from "@/lib/services/saudiMobile";
import {
  isCorporateIdentityComplete,
  corporateSignupMetadata,
  microSignupMetadata,
} from "./components/_corporateIdentity";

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
import { signupFailureNext } from "@/lib/phoneOtp/signupPhoneCheck";
import TermsConsentCheckbox from "@/components/legal/TermsConsentCheckbox";
import { CURRENT_TERMS_VERSION } from "@/lib/legal/termsVersion";
import { recordTermsAcceptance } from "@/lib/legal/termsAcceptanceClient";
import { getPlanList, type AudienceTab } from "@/constants/pricingData";
import { resolveRequestedPlan } from "@/lib/pricing/planRequest";
import { FOUNDER_PLAN_CARDS, founderPlanFromNext } from "@/lib/pricing/founderPlanCards";
import { pendingBillingOrNull, savePendingPlanChoice, sessionStorageOrNull } from "@/lib/pricing/pendingPlan";
// Batch l15: a new account confirms its mobile by WhatsApp before anything else.
import { phoneOtpRequiredNow } from "@/lib/phoneOtp/phoneOtpClient";
import { trackEventOnce } from "@/lib/analytics/track";
// Owner 11-Dec: the visitor's choice (`?next=`) survives the sign-up.
import { nextForPlan, nextFromSearch, signInHrefForNext, verifyPhoneHrefForNext, withNext } from "@/lib/auth/signupNext";
import { postLoginCookieAssignment, stashablePostLoginPath } from "@/lib/auth/postLoginCookie";
import { forgetKeptChoice, forgetKeptChoiceAt, keepChoice, localStorageOrNull } from "@/lib/auth/keptChoice";
// L-31 phase 2: the individual's plans step (owner v3, 11 Dec).
import {
  NO_PLANS_CHOICE,
  choiceFromEntry,
  clientPlansCategoryFor,
  dropsKeptChoice,
  plansChoiceReady,
  plansHandoffNext,
  type PlansChoice,
} from "@/lib/pricing/plansStep";
import { toArabicDigits } from "@/lib/services/arabicCount";

// The /pricing audience whose plans a given account type can sign up for.
const AUDIENCE_BY_CLIENT_TYPE: Record<NonNullable<ClientType>, AudienceTab> = {
  individual: "individuals",
  company: "companies",
  micro: "micro",
  government: "government",
  ngo: "ngo",
};

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function RegisterClientPage() {
  const { lang, theme, toggleTheme, toggleLang } = useTheme();
  const isAr = lang === "ar";
  const dir = isAr ? "rtl" : "ltr";

  const [step, setStep] = useState<Step>(1);
  const [clientType, setClientType] = useState<ClientType>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  // OWNER-SEC-01: GoTrue's captcha check covers /signup too, so signUp sends
  // a Turnstile token (src/lib/auth/captcha.ts). One token per attempt.
  const captcha = useTurnstile({ isAr, theme, action: "signup" });
  // LIVE-29-01: the mobile is checked on «التالي» from step 2, with its own
  // security check, before any account exists (src/components/auth/SignupPhoneCheck.tsx).
  const phoneCheck = useSignupPhoneCheck({ isAr, theme, enabled: BACKEND_MODE === "supabase" });
  // `?plan=<Plan.id>` from a /pricing subscribe CTA. It used to be dropped
  // here, so a guest who clicked «اشترك» ended up with an account and no
  // request. It is resolved against the plan list of the account type being
  // registered, and offered on the last step (Step4).
  const [planParam, setPlanParam] = useState<string | null>(null);
  // LIVE-04 (batch l18): the cycle /pricing showed (?billing=), kept with the plan.
  const [billingParam, setBillingParam] = useState<string | null>(null);
  // Owner 11-Dec: `?next=` — the choice the visitor came with (the checkout
  // with item, billing and code, from /login or the chooser). It goes on to
  // /verify-phone, to the sign-in links and back to the chooser, and is where
  // a signed-in new account lands (signupNext.ts). It used to be dropped here.
  const [nextParam, setNextParam] = useState<string | null>(null);
  // Whether signUp returned a live session. With email confirmation on it
  // does not, and an entitlement request would be refused (401) — Step4 then
  // says how to finish instead of offering a button that cannot work.
  const [signupHasSession, setSignupHasSession] = useState(false);
  // R7 (owner package 2026-11-17): the consent box, unticked by default;
  // «إنشاء الحساب» stays disabled until it is ticked.
  const [termsAccepted, setTermsAccepted] = useState(false);

  // Pre-select type from URL query param (e.g. ?type=individual)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setPlanParam(params.get("plan"));
    setBillingParam(pendingBillingOrNull(params.get("billing")));
    // Kept too, for an interrupted sign-up (keptChoice.ts: a closed tab, the
    // e-mail confirmation in another tab).
    const carried = nextFromSearch(window.location.search);
    keepChoice(localStorageOrNull(), carried);
    setNextParam(carried);
    const type = params.get("type") as ClientType;
    // "micro" was missing from this list while being a live option in Step1
    // (data.ts) and a live branch in the signup metadata below — so
    // ?type=micro silently dropped the visitor back to step 1. Every ClientType
    // that Step1 renders belongs here.
    if (type && ["individual", "company", "micro", "government", "ngo"].includes(type)) {
      setClientType(type);
      setStep(2);
    }
  }, []);
  const [formData, setFormData] = useState<Record<string, string>>({});

  // null for a typo, a retired id, or a plan of another account type — see
  // resolveRequestedPlan. Arabic list: the plan name is shown on Step4.
  const requestedPlan = useMemo(
    () => (clientType ? resolveRequestedPlan(planParam, getPlanList(AUDIENCE_BY_CLIENT_TYPE[clientType], true)) : null),
    [clientType, planParam],
  );

  const handleChange = (key: string, val: string) => setFormData((d) => ({ ...d, [key]: val }));

  // L-31 phase 2 (owner v3, 11 Dec — 08 line 16, 09 items 4–5): an individual
  // chooses on a plans step between «بياناتك» and «كلمة المرور»
  // (src/lib/pricing/plansStep.ts, clientSteps.ts). The link's own choice (its
  // next, or /pricing's ?plan=) is preselected, and the step's choice is the
  // one hand-off — handoffNext — that every exit below carries (the verify
  // page, the signed-in landing, «أكمل اختيارك», the sign-in links, Google).
  // The other client types are unchanged: their handoffNext is nextParam.
  const plansCategory = clientPlansCategoryFor(clientType);
  const stepOrder = clientStepOrder(plansCategory !== null);
  const plansEntryChoice = useMemo(
    () => (plansCategory ? choiceFromEntry(plansCategory, { next: nextParam, plan: planParam, billing: billingParam }) : null),
    [plansCategory, nextParam, planParam, billingParam],
  );
  const [plansPicked, setPlansPicked] = useState<PlansChoice | null>(null);
  const plansChoice = plansCategory ? (plansPicked ?? plansEntryChoice ?? NO_PLANS_CHOICE) : null;
  const plansTouched = plansPicked !== null;
  const handoffNext = plansCategory && plansChoice ? plansHandoffNext(nextParam, plansChoice, plansEntryChoice, plansCategory) : nextParam;
  useEffect(() => {
    if (!plansCategory) return;
    // Kept for an interrupted sign-up (keptChoice.ts); a choice dropped on the
    // plans step drops the kept one too (merge review I-2).
    if (!keepChoice(localStorageOrNull(), handoffNext) && dropsKeptChoice(handoffNext, nextParam, plansTouched)) forgetKeptChoice(localStorageOrNull());
  }, [plansCategory, handoffNext, nextParam, plansTouched]);

  // «سجّل دخولك» for a visitor who already has an account: the choice, or —
  // from a /pricing card, which names a plan and no next — the plan's checkout.
  // An individual: the plans step's hand-off (free → none).
  const signInHref = signInHrefForNext(plansCategory ? handoffNext : nextParam ?? nextForPlan(planParam, billingParam));

  // UAT-REG-001. Same shape as register/provider/page.tsx:222 — the truthy-only
  // `formData.email` check that used to live below let `not-an-email` walk from
  // step 2 to step 3 and reach `supabase.auth.signUp`.
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  const canNext = () => {
    if (step === 1) return clientType !== null;
    if (step === 2) {
      if (!EMAIL_RE.test((formData.email || "").trim())) return false;
      if (!normalizeSaudiMobile(formData.phone).ok) return false;
      // UAT-REG-001. An individual could reach step 3 — and the database — with
      // no name at all; Step2 asks for both halves, so both are required.
      if (clientType === "individual" && !((formData.firstName || "").trim() && (formData.lastName || "").trim())) return false;
      if (clientType === "government" && !(formData.entityName || "").trim()) return false;
      if (clientType === "ngo" && !(formData.ngoName || "").trim()) return false;
      // Owner ruling §3ج. Before this gate, «التالي» advanced with every
      // corporate field blank — which is how a company row reaches the
      // database carrying nothing but the «شركة جديدة» placeholder.
      if (clientType === "company" && !isCorporateIdentityComplete(formData)) return false;
      // A micro registrant is asked for the trading name only; there is no
      // legal representative for a بقالة, and micro_profiles has no column for
      // the CR, so the CR stays optional here.
      if (clientType === "micro" && !(formData.companyName || "").trim()) return false;
      return true;
    }
    if (step === "plans") return !!plansChoice && plansChoiceReady(plansChoice);
    if (step === 3) return !!(formData.password && formData.password === formData.confirmPassword && formData.password.length >= 8) && termsAccepted;
    return true;
  };

  const stepLabels = clientStepLabels(plansCategory !== null, isAr);
  // The place in the type's order: «خطوة ٣ من ٤» on the individual's plans step.
  const stepPos = stepPosition(step, stepOrder);
  const stepTotal = stepOrder.length - 1;

  return (
    <div dir={dir} className="min-h-screen bg-surface font-body dark:bg-dark-bg transition-colors duration-300">
      <div className="flex min-h-screen">

        {/* ── Brand panel ── */}
        <div className="hidden md:flex md:w-[42%] lg:w-[46%] relative overflow-hidden bg-royal flex-col justify-between p-10 lg:p-14">
          <div className="absolute inset-0 pointer-events-none">
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_30%_20%,rgba(200,167,98,0.12),transparent_60%)]" />
            <svg className="absolute inset-0 w-full h-full opacity-[0.04]" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <pattern id="grid" width="48" height="48" patternUnits="userSpaceOnUse">
                  <path d="M 48 0 L 0 0 0 48" fill="none" stroke="white" strokeWidth="0.5" />
                </pattern>
              </defs>
              <rect width="100%" height="100%" fill="url(#grid)" />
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

          {/* Center content */}
          <div className="relative z-10">
            <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10 border border-white/15 text-gold">
              <Scales size={32} weight="duotone" />
            </div>
            <h2 className="font-brand text-3xl font-bold text-white">
              {isAr ? "أهلاً بك في نظامي" : "Welcome to Nezamy"}
            </h2>
            <p className="mt-3 text-white/60 text-sm leading-relaxed">
              {isAr
                ? "أنشئ حسابك كطالب خدمة والوصول إلى أفضل المحامين والخدمات القانونية في المملكة."
                : "Create your service-seeker account and access the best lawyers and legal services in Saudi Arabia."}
            </p>

            {/* Step tracker */}
            <div className="mt-10 space-y-3">
              {stepLabels.map((label, i) => (
                <div key={i} className="flex items-center gap-3">
                  <div className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold transition-colors ${
                    i + 1 < stepPos ? "bg-gold text-white" : i + 1 === stepPos ? "bg-white text-royal" : "bg-white/10 text-white/40"
                  }`}>
                    {i + 1 < stepPos ? <Check size={12} weight="bold" /> : i + 1}
                  </div>
                  <span className={`text-sm transition-colors ${i + 1 === stepPos ? "font-semibold text-white" : i + 1 < stepPos ? "text-white/70" : "text-white/30"}`}>
                    {label}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Bottom */}
          <div className="relative z-10 text-sm text-white/40">
            {isAr ? "مسجّل بالفعل؟" : "Already registered?"}{" "}
            <a href={signInHref} className="text-gold hover:underline">{isAr ? "سجّل دخولك" : "Sign in"}</a>
          </div>
        </div>

        {/* ── Form panel ── */}
        <div className="flex flex-1 flex-col">
          {/* Top bar */}
          <div className="safe-top flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-dark-border md:px-8">
            <a href="/" className="flex items-center gap-2 md:hidden">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-royal text-white">
                <Scales weight="bold" size={18} />
              </div>
              <span className="font-brand text-xl font-bold text-royal">{isAr ? "نظامي" : "Nezamy"}</span>
            </a>
            <div className="hidden md:flex items-center gap-2 text-sm text-ink-muted dark:text-gray-400">
              {isAr ? "تسجيل طالب خدمة" : "Service Seeker Registration"}
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={toggleLang}
                className="rounded-lg border border-slate-200 dark:border-dark-border px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-royal transition-colors dark:text-gray-400 dark:hover:text-gold"
              >
                {isAr ? "EN" : "عربي"}
              </button>
              <button
                onClick={toggleTheme}
                className="rounded-lg border border-slate-200 dark:border-dark-border px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-royal transition-colors dark:text-gray-400"
              >
                {theme === "light" ? "🌙" : "☀️"}
              </button>
            </div>
          </div>

          <div className="flex flex-1 items-start justify-center px-5 py-10 md:py-12 md:px-12">
            <div className="w-full max-w-[480px]">
              {/* Progress */}
              {step !== 4 && (
                <div className="mb-8">
                  <div className="mb-4 flex items-center justify-between">
                    <StepIndicator step={stepPos} total={stepTotal} />
                    <span className="text-xs text-ink-faint dark:text-gray-500">
                      {isAr ? `خطوة ${toArabicDigits(stepPos)} من ${toArabicDigits(stepTotal)}` : `Step ${stepPos} of ${stepTotal}`}
                    </span>
                  </div>
                </div>
              )}

              {/* Release 30 (owner v9, 16 Dec 2026): he came from a founder plan's page — kept unless he picks another card here */}
              {step === "plans" && founderPlanFromNext(handoffNext) && (
                <p role="status" className="mb-4 rounded-xl border border-[#C8A762]/50 bg-[#C8A762]/10 px-4 py-3 text-sm font-bold leading-relaxed text-ink">
                  {isAr
                    ? `اخترت «${FOUNDER_PLAN_CARDS[founderPlanFromNext(handoffNext)!].titleAr}»، وتُكمل شراءها بعد إنشاء حسابك. اختيار باقة أخرى هنا يحل محلها.`
                    : "Your founder plan is kept: you complete the purchase once your account exists. Picking another plan here replaces it."}
                </p>
              )}
              {/* Step content */}
              <AnimatePresence mode="wait">
                {step === 1 && (
                  <Step1 key="s1" isAr={isAr} selected={clientType} onSelect={next => { if (next !== clientType) setPlansPicked(null); setClientType(next); }} />
                )}
                {step === 2 && (
                  <Step2 key="s2" isAr={isAr} clientType={clientType} data={formData} onChange={handleChange} />
                )}
                {step === "plans" && plansCategory && plansChoice && (
                  <StepPlans key="splans" isAr={isAr} category={plansCategory} choice={plansChoice} entryChoice={plansEntryChoice} onChoice={setPlansPicked} />
                )}
                {step === 3 && (
                  <Step3 key="s3" isAr={isAr} data={formData} onChange={handleChange} />
                )}
                {step === 4 && (
                  <Step4
                    key="s4"
                    isAr={isAr}
                    clientType={clientType}
                    requestedPlan={BACKEND_MODE === "supabase" && !plansCategory ? requestedPlan : null /* demo mode has no backend; an individual's choice rides handoffNext */}
                    canRequestNow={signupHasSession}
                    billing={billingParam}
                    next={handoffNext}
                  />
                )}
              </AnimatePresence>

              {/* LIVE-29-01: the mobile check of step 2 (its own Turnstile). */}
              {(step === 2 || (step === 3 && phoneCheck.recheckShown)) && <SignupPhoneCheckBox control={phoneCheck} isAr={isAr} phone={formData.phone ?? ""} />}

              {/* R7 consent — on the step that creates the account. */}
              {step === 3 && (
                <div className="mt-6">
                  <TermsConsentCheckbox checked={termsAccepted} onChange={setTermsAccepted} isAr={isAr} disabled={authLoading} />
                </div>
              )}

              {/* Security check (Turnstile) on the step that calls signUp. */}
              {step === 3 && BACKEND_MODE === "supabase" && (
                <div className="mt-6">
                  <TurnstileWidget control={captcha} isAr={isAr} />
                </div>
              )}

              {/* Navigation */}
              {step !== 4 && (
                <div className="mt-8 flex items-center justify-between gap-3">
                  {step !== 1 ? (
                    <button
                      onClick={() => setStep((s) => prevClientStep(s, stepOrder))}
                      className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-medium text-ink-muted transition-all hover:border-royal/20 hover:text-royal dark:border-white/10 dark:bg-dark-card dark:text-gray-400 dark:hover:text-gold"
                    >
                      {isAr ? <ArrowRight size={16} /> : <ArrowLeft size={16} />}
                      {isAr ? "السابق" : "Back"}
                    </button>
                  ) : (
                    <a
                      href={withNext("/register", nextParam)}
                      className="flex items-center gap-2 text-sm text-ink-muted hover:text-royal transition-colors dark:text-gray-400 dark:hover:text-gold"
                    >
                      {isAr ? <ArrowRight size={16} /> : <ArrowLeft size={16} />}
                      {isAr ? "تغيير نوع المستخدم" : "Change user type"}
                    </a>
                  )}
                  <motion.button
                    whileHover={{ scale: canNext() ? 1.02 : 1 }}
                    whileTap={{ scale: canNext() ? 0.98 : 1 }}
                    onClick={async () => {
                      if (!canNext()) return;
                      trackEventOnce("sign_up_start", { account: "client" });
                      if (step === 3) {
                        const userType: UserType = clientType === "individual" ? "individual" : clientType === "company" ? "corporate" : clientType === "micro" ? "micro" : clientType === "government" ? "government" : clientType === "ngo" ? "ngo" : "individual";
                        // Trimmed: a name of pure whitespace is truthy, and this
                        // value becomes profiles.display_name — which, for every
                        // corporate account created before 20260826, is the ONLY
                        // place the real trading name was ever written.
                        const displayName = formData.companyName?.trim() || formData.entityName?.trim() || formData.ngoName?.trim() || `${formData.firstName || ""} ${formData.lastName || ""}`.trim() || "عميل نظامي";

                        // ── Supabase Mode ──
                        if (BACKEND_MODE === "supabase") {
                          setAuthLoading(true);
                          setAuthError(null);
                          try {
                            const supabase = createClient();
                            // `phone` is inside options.data, NOT a top-level
                            // signUp argument. SignUpWithPasswordCredentials is a
                            // UNION — { email, password } OR { phone, password } —
                            // and supabase-js branches on `email` first, so the
                            // number passed beside an email was dropped in the
                            // browser and never reached the server at all. That is
                            // why profiles.phone is empty for every account created
                            // through this form, which in turn is why the WhatsApp
                            // dispatch has no recipient (src/lib/n8n/payload.ts) and
                            // why the onboarding gate sends people back to re-type a
                            // number they already gave (src/lib/auth/onboardingGate.ts).
                            // handle_new_user() reads it from metadata — see
                            // supabase/migrations/20260827_signup_contact_fields.sql,
                            // WITHOUT WHICH THIS KEY IS STILL IGNORED.
                            const phoneResult = normalizeSaudiMobile(formData.phone);
                            if (!phoneResult.ok) {
                              setAuthError(isAr ? saudiMobileMessage(phoneResult) : "Invalid mobile number");
                              return;
                            }
                            const phoneE164 = phoneResult.e164;
                            // No live token, no request (GoTrue would only
                            // answer captcha_failed).
                            if (!canSubmitWithCaptcha(captcha.state)) {
                              setAuthError(captchaSubmitError(captcha.state, isAr) || null);
                              setAuthLoading(false);
                              return;
                            }
                            const { data: signUpData, error } = await supabase.auth.signUp({
                              email: formData.email,
                              password: formData.password,
                              options: withSignupCaptcha({
                                  user_type: userType,
                                  display_name: displayName,
                                  full_name: displayName,
                                  tier: "free",
                                  sub_role: null,
                                  phone: phoneE164,
                                  country_code: formData.country || "SA",
                                  city: formData.city || null,
                                  credit_balance: 0,
                                  credits_max: 0,
                                  display_mode: "full",
                                  onboarding_completed: true,
                                  // R7: the version the consent box accepted.
                                  // Without a session (email confirmation on)
                                  // the server records it as 'signup' on the
                                  // first signed-in request, and only for an
                                  // account with no acceptance row yet.
                                  terms_version: CURRENT_TERMS_VERSION,
                                  // Type-specific metadata.
                                  //
                                  // The individual branch used to send
                                  // `id_number: formData.idNumber` — رقم الهوية /
                                  // الإقامة, collected on every individual signup.
                                  // NOTHING reads that key: there is no column for it
                                  // on `profiles` or anywhere else in the schema, and
                                  // no reader in the app. Both the key and the input
                                  // are gone (see components/Steps.tsx).
                                  //
                                  // Removed rather than persisted, deliberately. A
                                  // national ID is regulated personal data; giving it
                                  // a column is a retention decision with a legal
                                  // owner, not a wiring task, and storing it "for now"
                                  // in metadata would make that decision silently. The
                                  // services that actually need the number — توثيق
                                  // وكالة، قسمة تركة — collect it in their own intake,
                                  // where it travels to the team inside
                                  // `metadata.intake` and is scoped to that one order.
                                  // One line here and one field in Steps.tsx restore it
                                  // the day the office decides it wants it on file.
                                  // The whole form→trigger contract lives in
                                  // ./components/_corporateIdentity.ts. `company_name`
                                  // and `business_name` are the keys
                                  // public.handle_new_user() actually reads
                                  // (supabase/migrations/20260826_corporate_identity_persisted.sql);
                                  // sending only `full_name`, as this form used to, is
                                  // why every corporate row in production reads
                                  // «شركة جديدة» with no commercial registration number.
                                  ...(clientType === "company" && corporateSignupMetadata(formData)),
                                  ...(clientType === "micro" && microSignupMetadata(formData)),
                                  // `entity_name` and `org_name` are the keys
                                  // public.handle_new_user() actually reads for these
                                  // two branches. The form collected «اسم الجهة»
                                  // (Steps.tsx:168) and «اسم الجمعية» (:206) and sent
                                  // NEITHER, so the trigger's COALESCE always took its
                                  // fallback and every such row read «جهة حكومية
                                  // جديدة» / «منظمة جديدة» — the same defect owner
                                  // item ٧ fixed for companies, on the two account
                                  // types nobody had checked. Both tables are empty in
                                  // production today, so this fixes them before the
                                  // first row rather than after it.
                                  //
                                  // `ngo_reg_number` is kept out: ngo_profiles has no
                                  // column for a national-centre registration number
                                  // (20260603_phase1_002_entities.sql:567-587) and its
                                  // `metadata` jsonb is not written by this trigger.
                                  // The input is gone from the form rather than left
                                  // collecting a number that reaches nothing.
                                  ...(clientType === "government" && {
                                    entity_name: formData.entityName?.trim() || undefined,
                                    government_role: formData.governmentRole || "gov_counsel",
                                    officer_specialty: formData.officerSpecialty || null,
                                  }),
                                  ...(clientType === "ngo" && {
                                    org_name: formData.ngoName?.trim() || undefined,
                                  }),
                              }, captcha.token),
                            });
                            // Spent whatever GoTrue answered; the next
                            // attempt gets a fresh challenge.
                            captcha.spend();

                            // l20 fixer (review F3): the database refused the account — the
                            // 20261215_41 phone guard among the causes. Ask the number once
                            // more (fresh token): taken → the owner's ٢٣٥ notice, else the
                            // server error as before (SignupPhoneCheckBox on this step).
                            if (error && signupFailureNext(error, phoneCheck.enabled, phoneE164) === "recheck_phone") {
                              phoneCheck.recheck(phoneE164, { email: formData.email });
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

                            // R7: record the acceptance now when signUp gave a
                            // session. Best-effort — a failure is healed on the
                            // next signed-in visit (see terms_version above).
                            if (signUpData.session) await recordTermsAcceptance("signup");

                            // Batch l15: with a session and the admin's switch
                            // on, the WhatsApp code comes first. The plan from
                            // /pricing waits in sessionStorage for the wizard.
                            // Without a session (e-mail confirmation still on)
                            // nothing changes: «تحقّق من بريدك» as before.
                            if (signUpData.session && (await phoneOtpRequiredNow())) {
                              // LIVE-04: /verify-phone sends the plan on to payment.
                              // An individual's choice rides handoffNext instead (L-31 phase 2).
                              if (!plansCategory) savePendingPlanChoice(sessionStorageOrNull(), requestedPlan?.id ?? planParam, billingParam);
                              // Owner 11-Dec: …and the choice the visitor came with
                              // (/verify-phone sends `next` on once the code is in).
                              window.location.assign(verifyPhoneHrefForNext(handoffNext));
                              return;
                            }

                            // Owner 11-Dec: signed in, no code due — straight back
                            // to the choice. Without a session (e-mail first) the
                            // last step offers it («أكمل اختيارك»).
                            if (signUpData.session && handoffNext) {
                              window.location.assign(handoffNext);
                              forgetKeptChoiceAt(localStorageOrNull(), handoffNext);
                              return;
                            }

                            setSignupHasSession(Boolean(signUpData.session));
                            setStep(4);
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
                          subRole: null,
                          name: displayName,
                          tier: "pro",
                          credits: 100,
                          creditsMax: 100,
                          dashboardMode: "full",
                          permissions: getPermissions(userType, "pro"),
                          country: formData.country || "SA",
                          businessRole: userType === "corporate" ? "owner" : undefined,
                        };
                        setDemoSession(session);
                        setStep(4);
                      } else {
                        // LIVE-29-01: a number taken by another account stops here.
                        if (step === 2 && !(await phoneCheck.check(formData.phone ?? ""))) return;
                        setStep((s) => nextClientStep(s, stepOrder));
                      }
                    }}
                    disabled={!canNext() || authLoading || phoneCheck.checking}
                    className="flex-1 rounded-xl bg-royal py-3.5 text-sm font-semibold text-white shadow-[0_4px_16px_-4px_rgba(11,61,46,0.4)] transition-all disabled:opacity-40 hover:bg-royal-light hover:shadow-[0_8px_24px_-4px_rgba(11,61,46,0.5)]"
                  >
                    {authLoading
                      ? (isAr ? "جاري التسجيل..." : "Creating account...")
                      : step === 3
                        ? (isAr ? "إنشاء الحساب" : "Create Account")
                        : (isAr ? "التالي" : "Next")}
                  </motion.button>
                </div>
              )}

              {/* Auth error */}
              {authError && step === 3 && (
                <div className="mt-3 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 p-3 text-sm text-red-700 dark:text-red-300">
                  {authError}
                  {/* Owner 11-Dec: an existing account is offered sign-in, the choice kept. */}
                  {isAccountExistsMessage(authError) && (
                    <a href={signInHref} className="ms-2 font-semibold text-royal hover:underline dark:text-gold">{isAr ? "سجّل دخولك" : "Sign in"}</a>
                  )}
                  {/* owner v3 (L-27 reversed): a frozen account keeps its e-mail and number — say so, with the next steps */}
                  {isAccountExistsMessage(authError) && <FrozenHeldNote kind="account" isAr={isAr} className="mt-2" />}
                </div>
              )}

              {/* OR Google — on step 2 as well: every /pricing plan CTA links
                  here with ?type=, which opens the form on step 2, so a Google
                  sign-up started from a plan would otherwise need «السابق». */}
              {(step === 1 || step === 2) && (
                <div className="mt-6">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="flex-1 h-px bg-slate-200 dark:bg-white/10" />
                    <span className="text-xs text-ink-faint dark:text-gray-600 uppercase">{isAr ? "أو" : "OR"}</span>
                    <div className="flex-1 h-px bg-slate-200 dark:bg-white/10" />
                  </div>
                  <button
                    onClick={async () => {
                      if (BACKEND_MODE === "supabase") {
                        // The plan cannot ride on redirectTo (GoTrue's redirect
                        // allow-list may refuse it, and Google sign-in would then
                        // fail silently): it waits in this tab's sessionStorage
                        // for the onboarding wizard. Best-effort — sign-in goes
                        // ahead whether or not it was saved.
                        savePendingPlanChoice(sessionStorageOrNull(), planParam, billingParam);
                        // Owner 11-Dec: the choice (`next`) rides the same
                        // short-lived cookie as /login's Google sign-in
                        // (postLoginCookie.ts); /auth/callback lands an
                        // existing account on it. Best-effort.
                        const stash = stashablePostLoginPath(handoffNext);
                        if (stash) {
                          try {
                            document.cookie = postLoginCookieAssignment(stash, window.location.protocol === "https:");
                          } catch {
                            // Cookies blocked: sign in anyway.
                          }
                        }
                        const supabase = createClient();
                        await supabase.auth.signInWithOAuth({
                          provider: "google",
                          options: { redirectTo: `${window.location.origin}/auth/callback` },
                        });
                      }
                    }}
                    className="w-full flex items-center justify-center gap-3 rounded-xl border border-slate-200 bg-white py-3.5 text-sm font-semibold text-ink transition-all hover:border-slate-300 dark:border-white/10 dark:bg-dark-card"
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                      <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                      <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                      <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05"/>
                      <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                    </svg>
                    {isAr ? "التسجيل بحساب Google" : "Sign up with Google"}
                  </button>
                  <p className="mt-4 text-center text-xs text-ink-muted dark:text-gray-400">
                    {isAr ? "لديك حساب؟" : "Already have an account?"}{" "}
                    <a href={signInHref} className="font-semibold text-royal hover:underline dark:text-gold">{isAr ? "سجّل دخولك" : "Sign in"}</a>
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
