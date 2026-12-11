"use client";

/**
 * PhoneOtpPanel — «تأكيد رقم الجوال» by a WhatsApp code (batch l15), as a
 * component. The /verify-phone page wraps it (onDone → `?next=` or the
 * account's home, a full load); batch l16 (A-10 / E-15) also mounts it inline
 * on the lawyer's sign-up, so the licence photo picked in the form is never
 * lost to a page change: the WhatsApp step runs right there, then the licence
 * panel uploads the same file.
 *
 * State from GET /api/v1/auth/phone-otp/status; «أرسل الرمز عبر واتساب» →
 * POST …/start (the security check before EVERY code — L20-01, 28 Nov: the
 * first, a resend and a change of number alike; the widget renders a fresh
 * challenge after each send); the code → POST …/verify. If WhatsApp cannot send, it says so
 * («تعذّر إرسال الرمز الآن، حاول بعد قليل») and offers to try again — never a
 * fake success. Every one of these routes is on the phone gate's open list
 * (phoneOtpRules.ts), so the panel works while the account is held.
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle, SignOut, SpinnerGap, WarningCircle, WhatsappLogo } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { useTurnstile } from "@/components/auth/useTurnstile";
import { TurnstileWidget } from "@/components/auth/TurnstileWidget";
import { canSubmitWithCaptcha, captchaMessage, captchaSubmitError } from "@/lib/auth/captcha";
import { createClient } from "@/lib/supabase/client";
import { PHONE_SEND_FAILED_AR } from "@/lib/phoneOtp/phoneOtpRules";
import { PHONE_TAKEN_CODE } from "@/lib/phoneOtp/confirmedPhone";
import { PhoneTakenNotice } from "@/components/auth/PhoneTakenNotice";
import { FrozenHeldNote } from "@/components/auth/FrozenHeldNote";
import { sanitizePhoneDigits } from "@/lib/services/saudiMobile";

type Status = {
  required: boolean;
  verified: boolean;
  masked: string | null;
  hasPhone: boolean;
  available: boolean;
  sentBefore: boolean;
  lastSentAt: string | null;
  home: string;
};

type Load = { kind: "loading" } | { kind: "signin" } | { kind: "error"; message: string } | { kind: "ready"; status: Status };

const RESEND_FALLBACK_SEC = 60;

function toLatinDigits(s: string): string {
  return s
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0));
}

export function PhoneOtpPanel({
  onDone,
  showSignOut = true,
}: {
  /** Called once the mobile is confirmed, or when nothing needs confirming; `home` is the account's home. */
  onDone: (home: string) => void;
  showSignOut?: boolean;
}) {
  const { lang, theme } = useTheme();
  const isAr = lang !== "en";
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);
  const captcha = useTurnstile({ isAr, theme, action: "phone_otp" });

  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  // `taken` (owner ٢٣٥, batch l19): the number is used on another account —
  // shown as PhoneTakenNotice (the owner's sentence and its three links).
  const [message, setMessage] = useState<{ ok: boolean; text: string; taken?: boolean } | null>(null);
  const [resendAt, setResendAt] = useState<number>(0);
  const [now, setNow] = useState<number>(() => Date.now());
  const [changing, setChanging] = useState(false);
  const [newPhone, setNewPhone] = useState("");
  const [done, setDone] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/auth/phone-otp/status", { cache: "no-store", credentials: "same-origin" });
      if (res.status === 401) return setLoad({ kind: "signin" });
      const body = (await res.json().catch(() => null)) as (Status & { error?: string }) | null;
      if (!res.ok || !body || typeof body.required !== "boolean") {
        return setLoad({ kind: "error", message: (body && body.error) || t("الخدمة غير متاحة مؤقتًا، حاول بعد قليل.", "The service is unavailable right now. Try again shortly.") });
      }
      setLoad({ kind: "ready", status: body });
      if (body.lastSentAt) {
        const at = Date.parse(body.lastSentAt) + RESEND_FALLBACK_SEC * 1000;
        if (at > Date.now()) {
          setResendAt(at);
          setSent(true);
        }
      }
    } catch {
      setLoad({ kind: "error", message: t("تعذّر الاتصال الآن. تحقّق من اتصالك ثم أعد تحميل الصفحة.", "Could not connect. Check your connection and reload.") });
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Nothing to confirm (an older account, staff, or already confirmed): move on.
  useEffect(() => {
    if (load.kind === "ready" && (load.status.verified || !load.status.required)) {
      const id = setTimeout(() => onDone(load.status.home), 1200);
      return () => clearTimeout(id);
    }
  }, [load, onDone]);

  useEffect(() => {
    if (resendAt <= Date.now()) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [resendAt]);

  const status = load.kind === "ready" ? load.status : null;
  // Typing a number: «تغيير الرقم», or an account with no valid mobile yet (a Google sign-up).
  const typing = !!status && (changing || !status.hasPhone);
  // L20-01: every send carries a fresh security check (the server refuses one without).
  const needsCaptcha = !!status;
  const waitSec = Math.max(0, Math.ceil((resendAt - now) / 1000));

  async function send() {
    if (!status) return;
    if (needsCaptcha && !canSubmitWithCaptcha(captcha.state)) {
      setMessage({ ok: false, text: captchaSubmitError(captcha.state, isAr) || t("أكمل التحقق الأمني أولًا.", "Complete the security check first.") });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/auth/phone-otp/start", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(typing ? { phone: newPhone } : {}),
          ...(needsCaptcha && captcha.token ? { turnstileToken: captcha.token } : {}),
        }),
      });
      if (needsCaptcha) captcha.spend();
      const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; resendAfterSec?: number; retryAfterSec?: number; reason?: string; code?: string } | null;
      if (res.ok && body?.ok) {
        setSent(true);
        setChanging(false);
        setCode("");
        setResendAt(Date.now() + (body.resendAfterSec ?? RESEND_FALLBACK_SEC) * 1000);
        setNow(Date.now());
        setMessage({ ok: true, text: t("أرسلنا الرمز إلى واتساب على رقمك. صالح عشر دقائق.", "We sent the code to your WhatsApp. It is valid for ten minutes.") });
        await refresh();
        return;
      }
      if (res.status === 409 && (body?.reason === "already" || body?.code === "phone_otp_not_required")) return void (await refresh());
      if (res.status === 403 && body?.code === "captcha") {
        setMessage({ ok: false, text: captchaMessage("captchaRejected", isAr) });
        return;
      }
      if (body?.retryAfterSec) {
        setResendAt(Date.now() + body.retryAfterSec * 1000);
        setNow(Date.now());
      }
      // Owner ٢٣٥: the number is confirmed on another account — open the
      // number field so another one can be typed straight away, and say why
      // (batch l19: the owner's sentence with its three links).
      if (body?.reason === PHONE_TAKEN_CODE) {
        setChanging(true);
        setMessage({ ok: false, text: "", taken: true });
        return;
      }
      const fallback = isAr ? PHONE_SEND_FAILED_AR : "We could not send the code right now. Try again shortly.";
      setMessage({ ok: false, text: isAr ? body?.error || fallback : fallback });
    } catch {
      if (needsCaptcha) captcha.spend();
      setMessage({ ok: false, text: isAr ? PHONE_SEND_FAILED_AR : "We could not send the code right now. Try again shortly." });
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    const clean = toLatinDigits(code).replace(/\D/g, "");
    if (clean.length !== 6) {
      setMessage({ ok: false, text: t("أدخل الرمز المكوّن من ستة أرقام.", "Enter the six-digit code.") });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/auth/phone-otp/verify", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: clean }),
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; home?: string; error?: string; code?: string; reason?: string } | null;
      if (res.status === 409 && body?.code === "phone_otp_not_required") return void (await refresh());
      if (body?.reason === PHONE_TAKEN_CODE) {
        setChanging(true);
        setSent(false);
        setMessage({ ok: false, text: "", taken: true });
        return;
      }
      if (res.ok && body?.ok) {
        setDone(true);
        setMessage({ ok: true, text: t("تمّ تأكيد رقم جوالك. جارٍ نقلك…", "Your mobile is confirmed. Taking you on…") });
        setTimeout(() => onDone(body.home ?? "/"), 900);
        return;
      }
      setMessage({ ok: false, text: isAr ? body?.error || "تعذّر التحقق الآن، حاول بعد قليل." : "That did not work. Check the code or request a new one." });
    } catch {
      setMessage({ ok: false, text: t("تعذّر الاتصال الآن، حاول بعد قليل.", "Could not connect. Try again shortly.") });
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    try {
      await createClient().auth.signOut();
    } finally {
      window.location.assign("/");
    }
  }

  const card = "rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-white/10 dark:bg-zinc-900";
  const btn = "inline-flex items-center justify-center gap-2 rounded-xl bg-royal px-4 py-3 text-sm font-bold text-white disabled:opacity-50";

  return (
      <div className={card} dir={isAr ? "rtl" : "ltr"}>
        <div className="mb-4 flex items-center gap-3">
          <WhatsappLogo size={30} weight="duotone" className="text-emerald-600 dark:text-emerald-400" />
          <h1 className="text-lg font-bold text-slate-900 dark:text-zinc-100">{t("تأكيد رقم الجوال", "Confirm your mobile")}</h1>
        </div>

        {load.kind === "loading" && (
          <p className="flex items-center gap-2 text-sm text-slate-500 dark:text-zinc-400">
            <SpinnerGap size={16} className="animate-spin" />
            {t("جارٍ التحقق من حالة حسابك…", "Checking your account…")}
          </p>
        )}

        {load.kind === "signin" && (
          <div className="space-y-3 text-sm text-slate-700 dark:text-zinc-300">
            <p>{t("سجّل دخولك أولًا لتأكيد رقم جوالك.", "Sign in first to confirm your mobile.")}</p>
            <Link href="/login?from=/verify-phone" className="font-semibold text-royal hover:underline dark:text-emerald-400">
              {t("تسجيل الدخول", "Sign in")}
            </Link>
          </div>
        )}

        {load.kind === "error" && (
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-sm text-rose-700 dark:text-rose-300">
              <WarningCircle size={18} weight="fill" />
              {load.message}
            </p>
            <button type="button" className={btn} onClick={() => void refresh()}>
              {t("أعد المحاولة", "Try again")}
            </button>
          </div>
        )}

        {status && (status.verified || !status.required) && (
          <p className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-400">
            <CheckCircle size={18} weight="fill" />
            {status.verified ? t("رقم جوالك مؤكَّد. جارٍ نقلك…", "Your mobile is confirmed. Taking you on…") : t("لا يلزم حسابك تأكيد. جارٍ نقلك…", "No confirmation is needed. Taking you on…")}
          </p>
        )}

        {status && status.required && !status.verified && (
          <div className="space-y-4 text-sm leading-7 text-slate-700 dark:text-zinc-300">
            <p>
              {t(
                "لإكمال تسجيلك أكّد رقم جوالك: نرسل إليك رمزًا من ستة أرقام عبر واتساب، ثم تكتبه هنا.",
                "To finish signing up, confirm your mobile: we send a six-digit code to your WhatsApp, then you type it here.",
              )}
            </p>

            {!changing && status.hasPhone && (
              <p className="rounded-xl bg-slate-50 px-3 py-2 dark:bg-white/5">
                {t("الرقم: ", "Number: ")}
                <span dir="ltr" className="font-mono font-bold">{status.masked}</span>
                <button type="button" className="ms-3 text-xs font-semibold text-royal hover:underline dark:text-emerald-400" onClick={() => { setChanging(true); setMessage(null); }}>
                  {t("تغيير الرقم", "Change number")}
                </button>
              </p>
            )}

            {typing && (
              <label className="block">
                <span className="mb-1 block text-xs font-semibold">{t("رقم جوالك السعودي", "Your Saudi mobile number")}</span>
                <input
                  dir="ltr"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="05XXXXXXXX"
                  value={newPhone}
                  onChange={(e) => setNewPhone(sanitizePhoneDigits(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-base outline-none dark:border-white/10 dark:bg-zinc-950 dark:text-white"
                />
                {status.hasPhone && (
                  <button type="button" className="mt-1 text-xs text-slate-500 hover:underline dark:text-zinc-400" onClick={() => { setChanging(false); setNewPhone(""); }}>
                    {t("إلغاء", "Cancel")}
                  </button>
                )}
              </label>
            )}

            {!status.available && (
              <p className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300">
                <WarningCircle size={15} weight="fill" />
                {isAr ? PHONE_SEND_FAILED_AR : "We cannot send codes right now. Try again shortly."}
              </p>
            )}

            {needsCaptcha && <TurnstileWidget control={captcha} isAr={isAr} />}

            <button
              type="button"
              className={`${btn} w-full`}
              disabled={busy || done || waitSec > 0 || (typing && newPhone.length < 10)}
              onClick={() => void send()}
            >
              {busy ? <SpinnerGap size={16} className="animate-spin" /> : <WhatsappLogo size={18} />}
              {waitSec > 0
                ? t(`أعد الإرسال بعد ${waitSec.toLocaleString("ar-SA")} ث`, `Resend in ${waitSec}s`)
                : sent
                  ? t("أعد إرسال الرمز عبر واتساب", "Resend the code on WhatsApp")
                  : t("أرسل الرمز عبر واتساب", "Send the code on WhatsApp")}
            </button>

            {sent && (
              <div className="space-y-2">
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold">{t("الرمز المكوّن من ستة أرقام", "The six-digit code")}</span>
                  <input
                    dir="ltr"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={12}
                    value={code}
                    onChange={(e) => setCode(toLatinDigits(e.target.value).replace(/[^\d]/g, "").slice(0, 6))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void verify();
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-center font-mono text-2xl tracking-[0.5em] outline-none dark:border-white/10 dark:bg-zinc-950 dark:text-white"
                  />
                </label>
                <button type="button" className={`${btn} w-full`} disabled={busy || done || code.length !== 6} onClick={() => void verify()}>
                  {t("تأكيد", "Confirm")}
                </button>
              </div>
            )}

            {message?.taken && <PhoneTakenNotice isAr={isAr} />}
            {/* owner v3 (L-27 reversed): a frozen account keeps its number — say so, with the next steps */}
            {message?.taken && <FrozenHeldNote kind="phone" isAr={isAr} />}

            {message && !message.taken && (
              <p
                role="status"
                className={`flex items-center gap-2 text-xs font-semibold ${message.ok ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-300"}`}
              >
                {message.ok ? <CheckCircle size={15} weight="fill" /> : <WarningCircle size={15} weight="fill" />}
                {message.text}
              </p>
            )}

            <p className="text-xs text-slate-500 dark:text-zinc-400">
              {t("حتى تأكيد الرقم لا يمكن استخدام المنصة. يمكنك قراءة ", "Until the number is confirmed the platform cannot be used. You can read the ")}
              <Link href="/terms" className="underline">{t("الشروط", "terms")}</Link>
              {t(" و", " and ")}
              <Link href="/privacy" className="underline">{t("سياسة الخصوصية", "privacy policy")}</Link>
              {t(".", ".")}
            </p>
          </div>
        )}

        {showSignOut && load.kind !== "loading" && load.kind !== "signin" && (
          <button type="button" onClick={() => void signOut()} className="mt-6 inline-flex items-center gap-1.5 text-xs text-slate-500 hover:underline dark:text-zinc-400">
            <SignOut size={14} />
            {t("تسجيل الخروج", "Sign out")}
          </button>
        )}
      </div>
  );
}
