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

import { useCallback, useRef, useState } from "react";
import { useTurnstile, type TurnstileControl } from "@/components/auth/useTurnstile";
import { TurnstileWidget } from "@/components/auth/TurnstileWidget";
import { PhoneTakenNotice } from "@/components/auth/PhoneTakenNotice";
import { canSubmitWithCaptcha, captchaMessage, captchaSubmitError } from "@/lib/auth/captcha";
import { normalizeSaudiMobile } from "@/lib/services/saudiMobile";
import { signupPhoneVerdict } from "@/lib/phoneOtp/signupPhoneCheck";

export const SIGNUP_PHONE_CHECK_API = "/api/v1/auth/signup-phone-check";

export type SignupPhoneCheck = {
  captcha: TurnstileControl;
  enabled: boolean;
  checking: boolean;
  error: string | null;
  /** The E.164 number the server said is taken, or null. */
  takenPhone: string | null;
  /** true → the form may go on to the next step. */
  check: (phone: string) => Promise<boolean>;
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
  const passed = useRef<string | null>(null);

  const check = useCallback(
    async (phone: string): Promise<boolean> => {
      if (!enabled) return true;
      const parsed = normalizeSaudiMobile(phone);
      if (!parsed.ok) return false;
      if (passed.current === parsed.e164) return true;
      setError(null);
      setTakenPhone(null);
      if (!canSubmitWithCaptcha(captcha.state)) {
        setError(captchaSubmitError(captcha.state, isAr) || captchaMessage("captchaRejected", isAr));
        return false;
      }
      setChecking(true);
      try {
        let res: Response;
        try {
          res = await fetch(SIGNUP_PHONE_CHECK_API, {
            method: "POST",
            cache: "no-store",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ phone: parsed.e164, turnstileToken: captcha.token ?? null }),
          });
        } finally {
          // one token, one request — the next check gets a fresh challenge
          captcha.spend();
        }
        const body = await res.json().catch(() => null);
        const verdict = signupPhoneVerdict(res.status, body);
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
        return true; // "skip": the database still decides at sign-up
      } catch {
        return true; // network: the database still decides at sign-up
      } finally {
        setChecking(false);
      }
    },
    [enabled, captcha, isAr],
  );

  return { captcha, enabled, checking, error, takenPhone, check };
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
      {control.error && (
        <p role="alert" className="text-xs font-semibold text-rose-700 dark:text-rose-300">
          {control.error}
        </p>
      )}
    </div>
  );
}
