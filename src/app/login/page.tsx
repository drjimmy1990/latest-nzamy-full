"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { motion } from "framer-motion";
import {
  Eye,
  EyeSlash,
  EnvelopeSimple,
  Phone,
  Lock,
  Scales,
  ShieldCheck,
  Brain,
  ArrowLeft,
  ArrowRight,
  CheckSquare,
  Square,
  Gavel,
  Star,
  Warning,
  CheckCircle,
  Info,
} from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { LIBRARY_STAT_LABELS, formatLibraryCount } from "@/lib/library/libraryStats";
import { useLibraryStats } from "@/lib/library/useLibraryStats";
import { useUser } from "@/hooks/useUser";
import { getDashboardRoute } from "@/constants/navigation";
import { isDbUserType } from "@/lib/auth/userTypes";
import { postLoginPath } from "@/lib/auth/postLoginPath";
import { staffMfaUrlFor } from "@/lib/auth/staffMfa";
import { memberLandingFor, memberLandingFrom } from "@/lib/auth/firmLanding";
import { postLoginCookieAssignment, stashablePostLoginPath } from "@/lib/auth/postLoginCookie";
import { carriedNext, signupHrefForNext } from "@/lib/auth/signupNext";
import {
  KEPT_CHOICE_FORGET_AR,
  KEPT_CHOICE_FORGET_EN,
  KEPT_CHOICE_NOTICE_AR,
  KEPT_CHOICE_NOTICE_EN,
  forgetKeptChoice,
  forgetKeptChoiceAt,
  keepChoice,
  localStorageOrNull,
  readKeptChoice,
} from "@/lib/auth/keptChoice";
import { createClient } from "@/lib/supabase/client";
import { isDemoUiEnabled, BACKEND_MODE } from "@/lib/runtimeMode";
import {
  classifyLoginInput,
  loginInputMessage,
  looksLikePhoneInput,
  LOGIN_ID_HINT_AR,
  LOGIN_ID_HINT_EN,
  LOGIN_ID_LABEL_AR,
  LOGIN_ID_LABEL_EN,
  LOGIN_ID_PLACEHOLDER,
} from "@/lib/auth/loginIdentifierInput";
import {
  buildPasswordCredentials,
  canSubmitWithCaptcha,
  captchaSubmitError,
} from "@/lib/auth/captcha";
import { translateAuthError } from "@/lib/auth/translateAuthError";
import { LOGIN_LOCKED_AR, LOGIN_LOCKED_CODE, LOGIN_LOCKED_EN } from "@/lib/auth/loginLockout";
import { useTurnstile } from "@/components/auth/useTurnstile";
import { TurnstileWidget } from "@/components/auth/TurnstileWidget";
import { IDLE_NOTICE_AR } from "@/lib/auth/idleSignOut";
import {
  LOGIN_PREFILL_EMAIL_KEY,
  LOGIN_RESET_DONE_AR,
  LOGIN_RESET_DONE_EN,
  LOGIN_RESET_REASON,
} from "@/lib/passwordReset/passwordResetRules";

const t = {
  ar: {
    title: "تسجيل الدخول",
    welcome: "مرحباً بعودتك",
    subtitle: "سجّل دخولك للوصول إلى خدماتك القانونية",
    idLabel: LOGIN_ID_LABEL_AR,
    idHint: LOGIN_ID_HINT_AR,
    passwordLabel: "كلمة المرور",
    passwordPlaceholder: "أدخل كلمة المرور",
    remember: "تذكرني",
    forgot: "نسيت كلمة المرور؟",
    signIn: "دخول",
    or: "أو",
    google: "تسجيل الدخول بـ Google",
    noAccount: "ليس لديك حساب؟",
    suspended: "حسابك موقوف؟",
    signUp: "سجّل مجاناً",
    backHome: "العودة للرئيسية",
    brandSlogan: "شريكك القانوني الذكي",
    brandDesc: "المكتبة القانونية السعودية الأشمل، وأدوات الذكاء الاصطناعي القانوني للممارس السعودي",
    feat1: "ذكاء اصطناعي قانوني متقدم",
    feat2: "حماية بياناتك وخصوصيتك",
    feat3: "محامون معتمدون ومختارون بعناية",
    // «٣٧٠+ خدمة قانونية» was deleted from /services/individuals in an
    // earlier wave for being unsupported by the catalog it counted; the login
    // screen kept its own copy. Its slot now shows the legal library's real
    // size — NOT a literal (the same code runs on the cloud DB with 386 rows
    // and on self-hosted with 5,901): see `statTiles` in LoginPage below.
    // «٢٤/٧ — دعم متواصل» and «١٠٠٪ — آمن ومشفّر» went the same way (fix
    // plan 2026-10-16): support keeps the hours on /contact, and no
    // measurement backs a 100% security figure. Their slots now show two more
    // live library counts.
    logo: "نظامي",
  },
  en: {
    title: "Sign In",
    welcome: "Welcome Back",
    subtitle: "Sign in to access your legal services",
    idLabel: LOGIN_ID_LABEL_EN,
    idHint: LOGIN_ID_HINT_EN,
    passwordLabel: "Password",
    passwordPlaceholder: "Enter your password",
    remember: "Remember me",
    forgot: "Forgot password?",
    signIn: "Sign In",
    or: "OR",
    google: "Continue with Google",
    noAccount: "Don't have an account?",
    suspended: "Account suspended?",
    signUp: "Sign up free",
    backHome: "Back to Home",
    brandSlogan: "Your Smart Legal Partner",
    brandDesc: "The most comprehensive Saudi legal library, and legal AI tools for the Saudi practitioner",
    feat1: "Advanced AI legal assistance",
    feat2: "Your data, protected and private",
    feat3: "Verified & vetted lawyers",
    logo: "Nezamy",
  },
};

const features = [
  { icon: Brain, keyAr: "feat1", keyEn: "feat1" },
  { icon: ShieldCheck, keyAr: "feat2", keyEn: "feat2" },
  { icon: Gavel, keyAr: "feat3", keyEn: "feat3" },
];

/** The library counts the brand panel shows, all live (GET /api/library/stats). */
const STAT_KEYS = ["laws", "articles", "principles"] as const;

function GoogleIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
      <path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        fill="#4285F4"
      />
      <path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        fill="#34A853"
      />
      <path
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
        fill="#FBBC05"
      />
      <path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
        fill="#EA4335"
      />
    </svg>
  );
}

/**
 * `?next=` — where to land after signing in, when a page sent the visitor here
 * (/laws/subscribe passes the plan they chose). Read at the moment of use, not
 * with useSearchParams, which would need a Suspense boundary for `next build`.
 * postLoginPath keeps it on this site and out of the sign-in flow.
 *
 * `?from=` is the same thing under the proxy's name: src/proxy.ts and
 * ServerSessionGate send an anonymous visitor of a protected page to
 * `/login?from=<path>`. `next` wins when both are present (fix plan
 * 2026-10-16, N5 follow-up).
 */
function nextFromUrl(): string | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  return params.get("next") ?? params.get("from");
}

export default function LoginPage() {
  const { lang, theme, toggleLang, toggleTheme } = useTheme();
  const isAr = lang === "ar";
  const txt = isAr ? t.ar : t.en;
  const dir = isAr ? "rtl" : "ltr";

  // Live floors of the library's tables (GET /api/library/stats). null value =
  // still loading → placeholder; a failed count drops every tile, and a count
  // too small to floor drops its own — never a literal.
  const library = useLibraryStats();
  const statTiles: { value: string | null; label: string }[] =
    library.status === "error"
      ? []
      : STAT_KEYS.map((key) => ({
          value: library.status === "ready" ? formatLibraryCount(library.stats[key], isAr ? "ar" : "en") : null,
          label: isAr ? LIBRARY_STAT_LABELS[key].ar : LIBRARY_STAT_LABELS[key].en,
        })).filter((tile) => library.status === "loading" || tile.value !== null);

  const router = useRouter();
  const user = useUser();
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(false);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  // T5 (l11): /login?reason=idle — the idle sign-out sent the user here.
  const [idleNotice, setIdleNotice] = useState(false);
  // Batch l17: /login?reason=password_reset — the WhatsApp reset just set a
  // new password. The address comes from sessionStorage (never the URL).
  const [resetNotice, setResetNotice] = useState(false);
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      setIdleNotice(params.get("reason") === "idle");
      const reason = params.get("reason");
      if (reason === LOGIN_RESET_REASON) {
        setResetNotice(true);
        let prefill: string | null = null;
        try {
          prefill = window.sessionStorage.getItem(LOGIN_PREFILL_EMAIL_KEY);
          window.sessionStorage.removeItem(LOGIN_PREFILL_EMAIL_KEY);
        } catch { /* storage blocked: the field starts empty */ }
        // The address or the mobile typed on /forgot-password: the one field takes either.
        if (prefill) setIdentifier(prefill);
      }
    } catch { /* no window */ }
  }, []);
  // Owner 11-Dec: «إنشاء حساب» carries the visitor's choice (`next` /
  // `from`, e.g. the checkout with its code) to the sign-up form it belongs
  // to, or to the chooser (src/lib/auth/signupNext.ts). Set after mount: the
  // server-rendered link is the bare /register.
  const [signupHref, setSignupHref] = useState("/register");
  // …and when the URL names none, the choice a sign-up page kept before an
  // interruption (the tab closed before the WhatsApp code, the e-mail
  // confirmation opened in another tab — src/lib/auth/keptChoice.ts): the
  // sign-in lands on it, and a line says so, with «تجاهله».
  const [keptNext, setKeptNext] = useState<string | null>(null);
  useEffect(() => {
    // A guest checkout starts here (/checkout → /login?next=): keep it too.
    keepChoice(localStorageOrNull(), carriedNext(nextFromUrl()));
    const kept = nextFromUrl() ? null : readKeptChoice(localStorageOrNull());
    setKeptNext(kept);
    setSignupHref(signupHrefForNext(carriedNext(nextFromUrl()) ?? kept));
  }, []);
  const [loading, setLoading] = useState(false);
  // OWNER-SEC-01: one Turnstile token per sign-in attempt. GoTrue verifies it
  // (GOTRUE_SECURITY_CAPTCHA_*); see src/lib/auth/captcha.ts.
  const captcha = useTurnstile({ isAr, theme, action: "login" });

  // Redirect if user is already logged in
  // N01-25/26/27: an active firm member (a lawyer or an individual on a
  // firm's roster) lands on /dashboard/firm, not on their type's dashboard.
  // Rule ح١٧ (owner v9): an active company member lands on /dashboard/business.
  const hasFirmMembership = !!user.firmMembership;
  const hasCompanyMembership = !!user.businessMembership;
  useEffect(() => {
    if (!user.loading && user.isLoggedIn) {
      const home = memberLandingFor(user.userType, hasFirmMembership, hasCompanyMembership) ?? getDashboardRoute(user.userType);
      const dest = postLoginPath(nextFromUrl(), home);
      router.replace(dest);
    }
  }, [user.loading, user.isLoggedIn, user.userType, hasFirmMembership, hasCompanyMembership, router]);

  async function handleLogin() {
    setError("");
    if (!identifier.trim() || !password.trim()) {
      setError(isAr ? "يرجى ملء جميع الحقول" : "Please fill all fields");
      return;
    }
    setLoading(true);

    try {
      // ── Supabase Mode: Real authentication ──────────────────────────────────
      if (BACKEND_MODE === "supabase") {
        // Batch l18 (LIVE-16): ONE field. An «@» makes it an e-mail; anything
        // else must be a Saudi mobile (E.164 here). Which account a mobile
        // belongs to is decided by the server (LIVE-05), never here.
        const typed = classifyLoginInput(identifier);
        if (!typed.ok) {
          setError(loginInputMessage(typed, isAr));
          return;
        }
        const credentials = buildPasswordCredentials({
          mode: typed.kind,
          identifier: typed.value,
          phoneE164: typed.kind === "phone" ? typed.value : null,
          password,
          captchaToken: captcha.token,
        });
        if (!credentials) {
          setError(loginInputMessage({ ok: false, reason: "not_saudi_mobile" }, isAr));
          return;
        }
        // No live token, no request. Not the protection itself (GoTrue is),
        // but it spares a round trip that would only come back captcha_failed.
        if (!canSubmitWithCaptcha(captcha.state)) {
          setError(captchaSubmitError(captcha.state, isAr));
          return;
        }
        const supabase = createClient();
        // Batch l12-access (owner file 10 ب23): the password goes to OUR server
        // route, which counts wrong passwords per account (5 in 15 minutes →
        // a 15-minute lock + an e-mail), passes the Turnstile token on to
        // GoTrue and sets the session cookies on its answer. The browser
        // client below then reads that session from the cookies.
        let signInRes: Response;
        try {
          signInRes = await fetch("/api/v1/auth/sign-in", {
            method: "POST",
            credentials: "same-origin",
            cache: "no-store",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ..."email" in credentials ? { email: credentials.email } : { phone: credentials.phone },
              password: credentials.password,
              captchaToken: captcha.token,
            }),
          });
        } finally {
          // The token reached GoTrue (or may have): it is spent whatever the
          // answer, including when the handshake below fails after a
          // successful sign-in. The next attempt gets a fresh challenge.
          captcha.spend();
        }
        const signInBody = (await signInRes.json().catch(() => null)) as
          | { ok?: boolean; code?: string; error?: string; authError?: { message?: string; code?: string; status?: number } }
          | null;
        if (signInRes.status === 423 || signInBody?.code === LOGIN_LOCKED_CODE) {
          setError(isAr ? LOGIN_LOCKED_AR : LOGIN_LOCKED_EN);
          return;
        }
        // l16 D-31: the server refuses a sign-in it cannot count (503).
        if (signInRes.status === 503 && typeof signInBody?.error === "string") {
          setError(isAr ? signInBody.error : "Sign-in is unavailable right now. Please try again shortly.");
          return;
        }
        const authError = signInRes.ok && signInBody?.ok === true ? null : (signInBody?.authError ?? { message: "network" });

        if (authError) {
          // A captcha refusal is said as such, so the visitor knows to redo
          // the check rather than their password (which stays in the field).
          // Every credential failure keeps ONE message: GoTrue answers
          // invalid_credentials for a wrong password and for an unknown
          // account alike, and this must not tell them apart (CAP-06). The
          // "login" context adds only what says nothing about the account:
          // a rate limit, the network, an unconfirmed address (BUG-09).
          setError(translateAuthError(authError, { context: "login", isAr }));
          return;
        }

        // ── Handshake: does the SERVER see this session? ──────────────────
        //
        // signInWithPassword succeeded in the BROWSER. That is not the same as
        // the server having accepted the cookies, and the old code never
        // checked: it read `profiles` with the browser client and called
        // `router.push(dest)` — a client-side transition, so the first thing
        // that ever asked the server was a page that then bounced the user to
        // /login. GET /api/v1/auth/session asks the server directly, with this
        // request's own cookies, and answers 200 / 401 / 503.
        // (docs/audits/2026-09-20-profiles-uat/02-auth-session-audit.md §4, H3.)
        const handshake = await fetch("/api/v1/auth/session", {
          credentials: "same-origin",
          cache: "no-store",
        });

        if (handshake.status === 503) {
          setError(
            isAr
              ? "تعذّر تأكيد الجلسة مع الخادم — تحقق من الاتصال ثم أعد المحاولة"
              : "Could not confirm the session with the server — check your connection and try again",
          );
          return;
        }

        if (!handshake.ok) {
          // 401: the browser holds a session the server will not accept. Log the
          // cookie NAMES only — never a value — so the shape of the failure is
          // visible without putting a token in a console or a bug report.
          console.warn(
            "[login] server did not accept the session; cookie names present:",
            document.cookie
              .split(";")
              .map((c) => c.split("=")[0].trim())
              .filter(Boolean),
          );
          setError(
            isAr
              ? "تم تسجيل الدخول لكن الخادم لم يستلم الجلسة — أعد المحاولة، وإن تكرر ذلك أبلغ الدعم"
              : "Signed in, but the server did not receive the session — try again, and report it to support if it persists",
          );
          return;
        }

        // The server's own answer is the source of truth for the destination:
        // it read `profiles` through the RLS client and reports `null` rather
        // than guessing a type (see src/lib/auth/sessionResponse.ts). This used to be
        // `profile?.user_type ?? "individual"`, which sent a lawyer whose row
        // could not be read to the CLIENT dashboard — the same demotion
        // UAT-LIVE-AI-001 is about. A signed-in account with no usable type has
        // an incomplete profile, and /onboarding is where that belongs.
        //
        // N01-25/26/27: the handshake also reports `defaultDashboardPath` for an
        // active firm member. It replaces only the type-based FALLBACK — a
        // `?next=` still wins — and only when it is the one value the server
        // ever sends (/dashboard/firm, or /dashboard/business for a company
        // member, rule ح١٧); anything else is ignored.
        const session = (await handshake.json()) as { userType?: string | null; defaultDashboardPath?: unknown };
        const dest =
          typeof session.userType === "string" && isDbUserType(session.userType)
            ? postLoginPath(
                nextFromUrl() ?? keptNext,
                memberLandingFrom(session.defaultDashboardPath) ?? getDashboardRoute(session.userType),
              )
            : "/onboarding";

        // Owner item 18 (batch l7): an account with a verified authenticator
        // (staff) has only aal1 after the password; the code is asked on
        // /auth/mfa before anything else. src/proxy.ts and the server gates
        // hold this anyway; this saves a redirect.
        const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
        const finalDest =
          aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2" ? staffMfaUrlFor(dest) : dest;
        // Owner 11-Dec: a kept choice is used once.
        forgetKeptChoiceAt(localStorageOrNull(), dest);

        // A FULL document load, not router.push: the next request has to reach
        // the server carrying the cookies so SSR and src/proxy.ts see the same
        // session the handshake just confirmed.
        window.location.assign(finalDest);
        return;
      }

      // ── Demo mode (development builds only) ─────────────────────────────────
      // There is no password sign-in outside Supabase: no shared test password
      // ships in the bundle. /demo-login picks a demo role without one.
      router.push("/demo-login");
    } catch {
      setError(isAr ? "حدث خطأ في الاتصال" : "Connection error");
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleSignIn() {
    if (BACKEND_MODE !== "supabase") return;
    try {
      // Keep ?next= / ?from= across the Google round trip without touching
      // redirectTo (src/lib/auth/postLoginCookie.ts). Best-effort: a blocked
      // cookie only means landing on the dashboard, as before.
      const stash = stashablePostLoginPath(nextFromUrl() ?? keptNext);
      if (stash) {
        try {
          document.cookie = postLoginCookieAssignment(stash, window.location.protocol === "https:");
          // The kept choice is NOT forgotten here: a new Google account lands
          // on /onboarding, not on the cookie's path (src/app/auth/callback).
        } catch {
          // Cookies blocked: sign in anyway.
        }
      }
      const supabase = createClient();
      await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
        },
      });
    } catch {
      setError(isAr ? "حدث خطأ في تسجيل الدخول" : "Sign in error");
    }
  }

  const containerVariants = {
    visible: {
      opacity: 1,
      transition: { staggerChildren: 0.08, delayChildren: 0.1 },
    },
  };

  const itemVariants = {
    visible: {
      opacity: 1,
      y: 0,
      transition: { type: "spring" as const, stiffness: 300, damping: 25 },
    },
  };

  const floatingVariants = {
    animate: (i: number) => ({
      y: [0, -8, 0],
      transition: {
        duration: 3 + i * 0.5,
        repeat: Infinity,
        ease: "easeInOut" as const,
        delay: i * 0.4,
      },
    }),
  };

  return (
    <div
      dir={dir}
      className="min-h-screen bg-surface font-body dark:bg-dark-bg transition-colors duration-300"
    >
      {/* ── Layout: two columns on md+, single column on mobile ── */}
      <div className="flex min-h-screen">
        {/* ── LEFT BRAND PANEL (hidden on mobile) ── */}
        <div className="hidden md:flex md:w-[48%] lg:w-[52%] relative overflow-hidden bg-royal flex-col justify-between p-10 lg:p-14">
          {/* Background texture */}
          <div className="absolute inset-0 pointer-events-none">
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_30%_20%,rgba(200,167,98,0.12),transparent_60%)]" />
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_70%_80%,rgba(255,255,255,0.05),transparent_60%)]" />
            {/* Grid lines */}
            <svg className="absolute inset-0 w-full h-full opacity-[0.04]" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <pattern id="grid" width="48" height="48" patternUnits="userSpaceOnUse">
                  <path d="M 48 0 L 0 0 0 48" fill="none" stroke="white" strokeWidth="0.5" />
                </pattern>
              </defs>
              <rect width="100%" height="100%" fill="url(#grid)" />
            </svg>
          </div>

          {/* Top: Logo + back */}
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
            className="relative z-10 flex items-center justify-between"
          >
            <a href="/" className="flex items-center gap-3 group">
              <div className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-xl border border-white/20 bg-white/10 p-1 text-white backdrop-blur-sm transition-colors group-hover:bg-white/20">
                <Image src="/logo.png" alt={txt.logo} width={44} height={44} className="h-full w-full object-contain" priority />
              </div>
              <span className="font-brand text-2xl font-bold tracking-tight text-white">
                {txt.logo}
              </span>
            </a>
            <a
              href="/"
              className="flex items-center gap-2 text-white/70 hover:text-white text-sm font-medium transition-colors group"
            >
              {isAr ? (
                <>
                  {txt.backHome}
                  <ArrowLeft size={16} className="group-hover:-translate-x-0.5 transition-transform" />
                </>
              ) : (
                <>
                  <ArrowLeft size={16} className="group-hover:-translate-x-0.5 transition-transform" />
                  {txt.backHome}
                </>
              )}
            </a>
          </motion.div>

          {/* Center: Brand message */}
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.2 }}
            className="relative z-10"
          >
            {/* Floating scales icon */}
            <motion.div
              animate={{ rotate: 360 }}
              transition={{ duration: 20, repeat: Infinity, ease: "linear" }}
              className="mb-8 flex h-16 w-16 items-center justify-center rounded-2xl bg-white/10 border border-white/20 text-gold"
            >
              <Scales weight="duotone" size={36} />
            </motion.div>

            <h1 className="font-brand text-4xl lg:text-5xl font-bold text-white leading-tight mb-4">
              {txt.brandSlogan}
            </h1>
            <p className="text-white/60 text-lg font-medium mb-10">
              {txt.brandDesc}
            </p>

            {/* Feature list */}
            <div className="space-y-4">
              {features.map((feat, i) => {
                const Icon = feat.icon;
                const label = isAr
                  ? t.ar[feat.keyAr as keyof typeof t.ar]
                  : t.en[feat.keyEn as keyof typeof t.en];
                return (
                  <motion.div
                    key={i}
                    custom={i}
                    variants={floatingVariants}
                    animate="animate"
                    className="flex items-center gap-4"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 border border-white/15 text-gold">
                      <Icon weight="duotone" size={20} />
                    </div>
                    <span className="text-white/85 font-medium">{label}</span>
                  </motion.div>
                );
              })}
            </div>
          </motion.div>

          {/* Bottom: Stats */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.4 }}
            className={`relative z-10 grid gap-4 ${statTiles.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}
          >
            {statTiles.map((stat, i) => (
              <div
                key={i}
                className="rounded-2xl border border-white/15 bg-white/5 backdrop-blur-sm p-4 text-center"
              >
                <div className="font-brand text-2xl font-bold text-gold mb-1">
                  {stat.value ?? <span aria-hidden className="inline-block h-[0.8em] w-14 rounded-md align-middle animate-pulse bg-white/10" />}
                </div>
                <div className="text-white/60 text-xs font-medium">
                  {stat.label}
                </div>
              </div>
            ))}
          </motion.div>

          {/* Decorative floating circles */}
          <div className="absolute top-1/2 -right-24 h-64 w-64 rounded-full bg-gold/5 blur-3xl pointer-events-none" />
          <div className="absolute bottom-1/4 -left-16 h-48 w-48 rounded-full bg-white/5 blur-2xl pointer-events-none" />
        </div>

        {/* ── RIGHT FORM PANEL ── */}
        <div className="flex flex-1 flex-col min-h-screen">
          {/* Mobile header */}
          <div className="safe-top flex items-center justify-between px-5 py-4 md:hidden border-b border-slate-200 dark:border-dark-border">
            <a href="/" className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-xl bg-royal p-1 text-white">
                <Image src="/logo.png" alt={txt.logo} width={36} height={36} className="h-full w-full object-contain" priority />
              </div>
              <span className="font-brand text-xl font-bold text-royal">{txt.logo}</span>
            </a>
            <a href="/" className="text-sm text-ink-muted hover:text-royal transition-colors flex items-center gap-1.5">
              {isAr ? (
                <>
                  {txt.backHome}
                  <ArrowLeft size={14} />
                </>
              ) : (
                <>
                  <ArrowLeft size={14} />
                  {txt.backHome}
                </>
              )}
            </a>
          </div>

          {/* Desktop top bar: lang + theme toggles */}
          <div className="hidden md:flex items-center justify-end gap-2 px-8 pt-6">
            <button
              onClick={toggleLang}
              className="rounded-lg border border-slate-200 dark:border-dark-border px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-royal hover:border-royal transition-colors dark:text-gray-400 dark:hover:text-gold"
            >
              {isAr ? "EN" : "عربي"}
            </button>
            <button
              onClick={toggleTheme}
              className="rounded-lg border border-slate-200 dark:border-dark-border px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-royal transition-colors dark:text-gray-400 dark:hover:text-gold"
            >
              {theme === "light" ? "🌙" : "☀️"}
            </button>
          </div>

          {/* Centered form */}
          <div className="flex flex-1 items-center justify-center px-5 py-10 md:py-8">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleLogin();
              }}
              className="w-full max-w-[420px]"
            >
              <motion.div
                variants={containerVariants}
                initial={false}
                animate="visible"
              >
                {/* Heading */}
                <motion.div variants={itemVariants} className="mb-8">
                  <h2 className="font-heading text-3xl font-bold text-ink mb-2">
                    {txt.welcome}
                  </h2>
                  <p className="text-ink-muted dark:text-gray-400 text-sm">
                    {txt.subtitle}
                  </p>
                </motion.div>

                {/* Identifier field — batch l18 (LIVE-16): one field, e-mail or Saudi mobile. */}
                <motion.div variants={itemVariants} className="mb-4">
                  <label htmlFor="login-identifier" className="block text-sm font-medium text-ink dark:text-gray-300 mb-1.5">
                    {txt.idLabel}
                  </label>
                  <div className="relative">
                    <div className={`absolute top-1/2 -translate-y-1/2 text-ink-faint dark:text-gray-500 pointer-events-none ${isAr ? "right-3.5" : "left-3.5"}`}>
                      {looksLikePhoneInput(identifier) ? (
                        <Phone size={18} weight="duotone" />
                      ) : (
                        <EnvelopeSimple size={18} weight="duotone" />
                      )}
                    </div>
                    <input
                      id="login-identifier"
                      type="text"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder={LOGIN_ID_PLACEHOLDER}
                      dir="ltr"
                      // type="text" (not "email"): the browser must not refuse a
                      // mobile. "username" lets password managers fill either.
                      autoComplete="username"
                      inputMode="email"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      aria-describedby="login-identifier-hint"
                      className={`w-full rounded-xl border border-slate-200 dark:border-dark-border bg-white dark:bg-dark-card py-3 text-sm text-ink placeholder:text-ink-faint dark:placeholder:text-gray-600 outline-none focus:border-royal dark:focus:border-gold focus:ring-2 focus:ring-royal/10 dark:focus:ring-gold/10 transition-all ${isAr ? "pr-10 pl-4" : "pl-10 pr-4"}`}
                    />
                  </div>
                  <p id="login-identifier-hint" className="mt-1.5 text-xs text-ink-muted dark:text-gray-400">
                    {txt.idHint}
                  </p>
                </motion.div>

                {/* Password field */}
                <motion.div variants={itemVariants} className="mb-5">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-sm font-medium text-ink dark:text-gray-300">
                      {txt.passwordLabel}
                    </label>
                    <a
                      href="/forgot-password"
                      className="text-xs text-royal dark:text-gold hover:underline font-medium transition-colors"
                    >
                      {txt.forgot}
                    </a>
                  </div>
                  <div className="relative">
                    <div className={`absolute top-1/2 -translate-y-1/2 text-ink-faint dark:text-gray-500 pointer-events-none ${isAr ? "right-3.5" : "left-3.5"}`}>
                      <Lock size={18} weight="duotone" />
                    </div>
                    <input
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={txt.passwordPlaceholder}
                      autoComplete="current-password"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      className={`w-full rounded-xl border border-slate-200 dark:border-dark-border bg-white dark:bg-dark-card py-3 text-sm text-ink placeholder:text-ink-faint dark:placeholder:text-gray-600 outline-none focus:border-royal dark:focus:border-gold focus:ring-2 focus:ring-royal/10 dark:focus:ring-gold/10 transition-all ${isAr ? "pr-10 pl-10" : "pl-10 pr-10"}`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className={`absolute top-1/2 -translate-y-1/2 text-ink-faint hover:text-ink-muted dark:text-gray-500 dark:hover:text-gray-300 transition-colors ${isAr ? "left-3.5" : "right-3.5"}`}
                    >
                      {showPassword ? <EyeSlash size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </motion.div>

                {/* Remember me */}
                <motion.div variants={itemVariants} className="mb-6">
                  <button
                    type="button"
                    onClick={() => setRemember(!remember)}
                    className="flex items-center gap-2.5 group"
                  >
                    <motion.span
                      animate={{ scale: remember ? [1, 1.2, 1] : 1 }}
                      transition={{ duration: 0.2 }}
                      className={`text-lg transition-colors ${remember ? "text-royal dark:text-gold" : "text-ink-faint dark:text-gray-600"}`}
                    >
                      {remember ? <CheckSquare weight="fill" size={20} /> : <Square size={20} />}
                    </motion.span>
                    <span className="text-sm text-ink-muted dark:text-gray-400 group-hover:text-ink dark:group-hover:text-gray-300 transition-colors select-none">
                      {txt.remember}
                    </span>
                  </button>
                </motion.div>

                {/* Security check (Turnstile) — real backend only. */}
                {BACKEND_MODE === "supabase" && <TurnstileWidget control={captcha} isAr={isAr} />}

                {/* T5 (l11): why the user is here after an idle sign-out. */}
                {idleNotice && !error && (
                  <div
                    role="status"
                    className="mb-4 flex items-center gap-2 rounded-xl border border-amber-200 dark:border-amber-900/40 bg-amber-50 dark:bg-amber-900/20 px-4 py-3 text-[13px] font-medium text-amber-800 dark:text-amber-300"
                  >
                    <Warning size={16} weight="fill" className="flex-shrink-0" />
                    {isAr ? IDLE_NOTICE_AR : "You were signed out after a period of inactivity, to protect your account. Please sign in again."}
                  </div>
                )}

                {/* Batch l17: the password was just changed by a WhatsApp code. */}
                {resetNotice && !idleNotice && !error && (
                  <div
                    role="status"
                    className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-200 dark:border-emerald-900/40 bg-emerald-50 dark:bg-emerald-900/20 px-4 py-3 text-[13px] font-medium text-emerald-800 dark:text-emerald-300"
                  >
                    <CheckCircle size={16} weight="fill" className="flex-shrink-0" />
                    {isAr ? LOGIN_RESET_DONE_AR : LOGIN_RESET_DONE_EN}
                  </div>
                )}

                {/* Owner 11-Dec: a choice kept before an interruption. */}
                {keptNext && !error && (
                  <div
                    role="status"
                    className="mb-4 flex items-center gap-2 rounded-xl border border-royal/15 dark:border-gold/25 bg-royal/5 dark:bg-gold/10 px-4 py-3 text-[13px] font-medium text-royal dark:text-gold"
                  >
                    <Info size={16} weight="fill" className="flex-shrink-0" />
                    <span className="flex-1">{isAr ? KEPT_CHOICE_NOTICE_AR : KEPT_CHOICE_NOTICE_EN}</span>
                    <button
                      type="button"
                      onClick={() => {
                        forgetKeptChoice(localStorageOrNull());
                        setKeptNext(null);
                        setSignupHref(signupHrefForNext(carriedNext(nextFromUrl())));
                      }}
                      className="flex-shrink-0 text-xs font-semibold underline underline-offset-2"
                    >
                      {isAr ? KEPT_CHOICE_FORGET_AR : KEPT_CHOICE_FORGET_EN}
                    </button>
                  </div>
                )}

                {/* Error message */}
                {error && (
                  <motion.div
                    initial={{ opacity: 0, y: -8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="mb-4 flex items-center gap-2 rounded-xl border border-red-200 dark:border-red-900/40 bg-red-50 dark:bg-red-900/20 px-4 py-3 text-[13px] font-medium text-red-600 dark:text-red-400"
                  >
                    <Warning size={16} weight="fill" className="flex-shrink-0" />
                    <span>
                      {error}
                      {/* Owner س٢١٥ (l16): a suspended account's way to its end time and its appeal. */}
                      {error === translateAuthError({ code: "user_banned", status: 403, message: "User is banned" }, { context: "login", isAr }) && (
                        <a href="/account-suspended" className="ms-1 font-bold underline">
                          {isAr ? "تقديم اعتراض على الإيقاف" : "Appeal the suspension"}
                        </a>
                      )}
                    </span>
                  </motion.div>
                )}

                {/* Sign in button */}
                <motion.div variants={itemVariants} className="mb-4">
                  <motion.button
                    whileHover={{ scale: 1.015 }}
                    whileTap={{ scale: 0.985 }}
                    type="submit"
                    disabled={loading}
                    className={`w-full rounded-xl bg-royal py-3.5 text-sm font-semibold text-white shadow-[0_4px_16px_-4px_rgba(11,61,46,0.4)] hover:bg-royal-light hover:shadow-[0_8px_24px_-4px_rgba(11,61,46,0.5)] transition-all duration-200 ${loading ? "opacity-70 cursor-wait" : ""}`}
                  >
                    {loading ? (
                      <span className="flex items-center justify-center gap-2">
                        <motion.span
                          animate={{ rotate: 360 }}
                          transition={{ repeat: Infinity, duration: 0.8, ease: "linear" }}
                          className="inline-block h-4 w-4 rounded-full border-2 border-white/30 border-t-white"
                        />
                        {isAr ? "جارٍ الدخول..." : "Signing in..."}
                      </span>
                    ) : (
                      txt.signIn
                    )}
                  </motion.button>
                </motion.div>

              {/* OR divider */}
              <motion.div variants={itemVariants} className="mb-4">
                <div className="flex items-center gap-3">
                  <div className="flex-1 h-px bg-slate-200 dark:bg-dark-border" />
                  <span className="text-xs font-medium text-ink-faint dark:text-gray-600 uppercase tracking-wider">
                    {txt.or}
                  </span>
                  <div className="flex-1 h-px bg-slate-200 dark:bg-dark-border" />
                </div>
              </motion.div>

              {/* Google button: only render it when this environment has an auth backend. */}
              {BACKEND_MODE === "supabase" && (
              <motion.div variants={itemVariants} className="mb-6">
                <motion.button
                  whileHover={{ scale: 1.015, boxShadow: "0 4px 20px -4px rgba(0,0,0,0.12)" }}
                  whileTap={{ scale: 0.985 }}
                  type="button"
                  onClick={handleGoogleSignIn}
                  className="w-full flex items-center justify-center gap-3 rounded-xl border border-slate-200 dark:border-dark-border bg-white dark:bg-dark-card py-3.5 text-sm font-semibold text-ink shadow-sm hover:border-slate-300 dark:hover:border-gray-600 transition-all duration-200"
                >
                  <GoogleIcon />
                  <span>{txt.google}</span>
                </motion.button>
              </motion.div>
              )}

              {/* Register link */}
              <motion.div variants={itemVariants} className="text-center">
                <span className="text-sm text-ink-muted dark:text-gray-400">
                  {txt.noAccount}{" "}
                </span>
                <a
                  href={signupHref}
                  className="text-sm font-semibold text-royal dark:text-gold hover:underline transition-colors"
                >
                  {txt.signUp}
                </a>
              </motion.div>

              {/* Owner v9, 16 Dec 2026 (decision 17): always here, not only under a
                  refused sign-in — a suspended account with no e-mail gets no notice. */}
              <motion.div variants={itemVariants} className="mt-3 text-center">
                <a
                  href="/account-suspended"
                  className="text-xs text-ink-muted dark:text-gray-400 hover:underline underline-offset-2"
                >
                  {txt.suspended}
                </a>
              </motion.div>

              {/* ── Dev: link to full demo-login page — DEMO MODE ONLY ── */}
              {isDemoUiEnabled && (
              <motion.div variants={itemVariants} className="mt-6 text-center">
                <a
                  href="/demo-login"
                  className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-600 dark:text-amber-400 hover:text-amber-700 dark:hover:text-amber-300 transition-colors"
                >
                  <Info size={13} weight="fill" />
                  {isAr ? "حسابات تجريبية للاختبار" : "Test Accounts (Dev)"}
                  <ArrowRight size={11} />
                </a>
              </motion.div>
              )}
            </motion.div>
          </form>
        </div>
      </div>
    </div>
  </div>
);
}
