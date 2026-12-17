"use client";

/**
 * The sign-up forms' mobile check (LIVE-29-01 part 1, owner live test 29 Nov
 * 2026). On «التالي» from the step where the mobile is typed, the form asks
 * POST /api/v1/auth/signup-phone-check whether that number may open a new
 * account; a number confirmed on another account (or reserved by a live
 * WhatsApp code) stops the form with the owner's ٢٣٥ sentence and its three
 * ways out (PhoneTakenNotice), BEFORE any account is created.
 *
 * Its OWN Turnstile widget (action "signup_phone"): a Turnstile token works
 * once, and the token of the last step belongs to GoTrue's sign-up. A number
 * already passed is not asked again (going back and forth needs no new
 * check). If the route cannot answer, the form goes on — the database refuses
 * a taken number at sign-up anyway (trg_signup_phone_guard, 20261215_41).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useTurnstile, type TurnstileControl } from "@/components/auth/useTurnstile";
import { TurnstileWidget } from "@/components/auth/TurnstileWidget";
import { PhoneTakenNotice } from "@/components/auth/PhoneTakenNotice";
import { FrozenHeldNote } from "@/components/auth/FrozenHeldNote";
import { canSubmitWithCaptcha, captchaMessage, captchaSubmitError } from "@/lib/auth/captcha";
import { translateAuthError } from "@/lib/auth/translateAuthError";
import { normalizeSaudiMobile } from "@/lib/services/saudiMobile";
import { signupPhoneVerdict, signupRecheckOutcome, type SignupPhoneVerdict } from "@/lib/phoneOtp/signupPhoneCheck";
import { LICENCE_HELD_AR, LICENCE_HELD_EN } from "@/lib/auth/accountBan";

export const SIGNUP_PHONE_CHECK_API = "/api/v1/auth/signup-phone-check";

type SignupIdentity = { email?: string | null; licence?: string | null };

export type SignupPhoneCheck = {
  captcha: TurnstileControl;
  enabled: boolean;
  checking: boolean;
  error: string | null;
  /** The E.164 number the server said is taken, or null. */
  takenPhone: string | null;
  /** true → the form may go on to the next step. */
  check: (phone: string) => Promise<boolean>;
  /**
   * l20 fixer (review F3): the database refused the sign-up
   * (signupPhoneCheck.isDatabaseSignupError) — ask the number again with a
   * fresh token; a taken number then shows the owner's ٢٣٥ notice, anything
   * else the server error. The box must be on screen meanwhile (recheckShown).
   * `identity` (release 29 E5): the e-mail and licence number of the refused
   * sign-up, so a refusal on one of them is said on that field.
   */
  recheck: (phone: string, identity?: SignupIdentity) => void;
  /** The refused sign-up's e-mail or licence number is held (release 29 E5): its note is under the error. */
  identityHeld: boolean;
  /** A recheck is waiting for its token or running. */
  rechecking: boolean;
  /** The final step shows the box: a recheck runs or has answered. */
  recheckShown: boolean;
};

export function useSignupPhoneCheck({
  isAr,
  theme,
  enabled,
}: {
  isAr: boolean;
  theme: "light" | "dark";
  /** false in demo mode (no backend): nothing is asked. */
  enabled: boolean;
}): SignupPhoneCheck {
  const captcha = useTurnstile({ isAr, theme, action: "signup_phone" });
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [takenPhone, setTakenPhone] = useState<string | null>(null);
  const [pendingRecheck, setPendingRecheck] = useState<({ e164: string } & SignupIdentity) | null>(null);
  const [identityHeld, setIdentityHeld] = useState(false);
  const [recheckShown, setRecheckShown] = useState(false);
  const passed = useRef<string | null>(null);

  /** One question to the route (the caller has a live token). */
  const ask = useCallback(
    async (e164: string, identity?: SignupIdentity): Promise<SignupPhoneVerdict | "network"> => {
      setChecking(true);
      try {
        let res: Response;
        try {
          res = await fetch(SIGNUP_PHONE_CHECK_API, {
            method: "POST",
            cache: "no-store",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ phone: e164, turnstileToken: captcha.token ?? null, ...identity }),
          });
        } finally {
          // one token, one request — the next check gets a fresh challenge
          captcha.spend();
        }
        const body = await res.json().catch(() => null);
        return signupPhoneVerdict(res.status, body);
      } catch {
        return "network";
      } finally {
        setChecking(false);
      }
    },
    [captcha],
  );

  const check = useCallback(
    async (phone: string): Promise<boolean> => {
      if (!enabled) return true;
      const parsed = normalizeSaudiMobile(phone);
      if (!parsed.ok) return false;
      if (passed.current === parsed.e164) return true;
      setError(null);
      setTakenPhone(null);
      setIdentityHeld(false);
      if (!canSubmitWithCaptcha(captcha.state)) {
        setError(captchaSubmitError(captcha.state, isAr) || captchaMessage("captchaRejected", isAr));
        return false;
      }
      const verdict = await ask(parsed.e164);
      if (verdict === "ok") {
        passed.current = parsed.e164;
        return true;
      }
      if (verdict === "taken") {
        setTakenPhone(parsed.e164);
        return false;
      }
      if (verdict === "captcha") {
        setError(captchaMessage("captchaRejected", isAr));
        return false;
      }
      if (verdict === "too_many") {
        setError(isAr ? "محاولات كثيرة — حاول بعد قليل." : "Too many attempts — try again shortly.");
        return false;
      }
      if (verdict === "invalid") {
        setError(isAr ? "رقم الجوال غير صالح." : "The mobile number is not valid.");
        return false;
      }
      return true; // "skip" / network: the database still decides at sign-up
    },
    [enabled, captcha.state, isAr, ask],
  );

  const recheck = useCallback(
    (phone: string, identity?: SignupIdentity) => {
      const parsed = normalizeSaudiMobile(phone);
      if (!enabled || !parsed.ok) return;
      passed.current = null;
      setError(null);
      setTakenPhone(null);
      setIdentityHeld(false);
      setRecheckShown(true);
      setPendingRecheck({ e164: parsed.e164, email: identity?.email ?? null, licence: identity?.licence ?? null });
    },
    [enabled],
  );

  // the recheck runs as soon as the box's widget has a fresh token
  useEffect(() => {
    if (!pendingRecheck || checking || !canSubmitWithCaptcha(captcha.state)) return;
    const { e164, ...identity } = pendingRecheck;
    setPendingRecheck(null);
    void ask(e164, identity).then((verdict) => {
      if (signupRecheckOutcome(verdict) === "taken") {
        setTakenPhone(e164);
        return;
      }
      const outcome = signupRecheckOutcome(verdict);
      if (outcome === "email_held" || outcome === "licence_held") {
        setIdentityHeld(true);
        setError(
          outcome === "email_held"
            ? translateAuthError({ code: "user_already_exists" }, { context: "signup", isAr })
            : isAr ? LICENCE_HELD_AR : LICENCE_HELD_EN,
        );
        return;
      }
      setError(translateAuthError({ status: 500, message: "Database error saving new user" }, { context: "signup", isAr }));
    });
  }, [pendingRecheck, checking, captcha.state, ask, isAr]);

  return { captcha, enabled, checking, error, takenPhone, identityHeld, check, recheck, rechecking: pendingRecheck !== null || (recheckShown && checking), recheckShown };
}

/** The widget, the error line and the owner's notice, under the mobile step. */
export function SignupPhoneCheckBox({ control, isAr, phone }: { control: SignupPhoneCheck; isAr: boolean; phone: string }) {
  if (!control.enabled) return null;
  const current = normalizeSaudiMobile(phone);
  const takenNow = control.takenPhone !== null && current.ok && current.e164 === control.takenPhone;
  return (
    <div className="mt-6 space-y-3">
      <TurnstileWidget control={control.captcha} isAr={isAr} />
      {/* A guest has no session: plain links (nothing to sign out of). */}
      {takenNow && <PhoneTakenNotice isAr={isAr} signOutFirst={false} />}
      {/* owner v3 (L-27 reversed): a frozen account keeps its number — say so, with the next steps */}
      {takenNow && <FrozenHeldNote kind="phone" isAr={isAr} />}
      {control.rechecking && (
        <p role="status" className="text-xs font-semibold text-slate-600 dark:text-slate-300">
          {isAr ? "تعذّر إنشاء الحساب — نتحقق الآن من رقم الجوال…" : "The account could not be created — checking the mobile number…"}
        </p>
      )}
      {control.error && (
        <p role="alert" className="text-xs font-semibold text-rose-700 dark:text-rose-300">
          {control.error}
        </p>
      )}
      {control.error && control.identityHeld && <FrozenHeldNote kind="account" isAr={isAr} />}
    </div>
  );
}
