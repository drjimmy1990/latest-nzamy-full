"use client";

/**
 * توثيق ترخيص المحامي بعد إنشاء الحساب (قرارا المالك ٢٠–٢١، وقرار ٢٧:
 * التوثيق بالبريد فقط).
 *
 * Shown on the signup's last step when signUp gave a session, and on
 * /register/provider/verify after sign-in (e-mail confirmation on: a File
 * picked before cannot survive the round trip, so it is asked again there).
 *
 * Steps, driven by GET /api/v1/lawyer/signup-verification:
 *   1. licence photo (mandatory) — uploaded at once when the signup form
 *      already holds it;
 *   2. the code to the account's OWN e-mail — the one code of the signup (no
 *      WhatsApp, no SMS, no registry-mobile code, no new-number request).
 * Every dead end — the e-mail channel switched off, a registry miss, the
 * service down — shows «سجّلنا بياناتك وسنتواصل معك». Nothing here decides
 * anything: the server does.
 *
 * Batch l24 (owner item ١٣): a held account sees ONE waiting card (no second
 * hold line under a green «ستراجعها الإدارة»); the way into the dashboard
 * is a secondary button UNDER the cards, «الدخول للوحة مؤقتاً بانتظار اعتماد
 * التوثيق»; a verified / just-approved account sees «تم توثيق حسابك» and is
 * taken to `?next=` (safe, see afterVerify.ts) or /dashboard/lawyer — not
 * while the sign-up still offers a chosen paid plan's payment below
 * (autoRedirect = false), where a «المتابعة» link stands in.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle, Info, SpinnerGap, UploadSimple, EnvelopeSimple, HourglassMedium } from "@phosphor-icons/react";
import { LICENCE_ACCEPT, LICENCE_MAX_BYTES, LICENCE_MIME_TYPES, LICENCE_ERRORS } from "@/lib/services/licenceUpload";
import { latinDigitsOnly, latinLicenceInput } from "@/lib/forms/latinDigits";
import { licenceFormatIssue } from "@/lib/lawyerSignup/licenceFormat";
import {
  CORRECTION_BODY_AR,
  CORRECTION_BODY_EN,
  CORRECTION_NAME_ERROR_AR,
  CORRECTION_NAME_ERROR_EN,
  CORRECTION_SUBMIT_AR,
  CORRECTION_SUBMIT_EN,
  CORRECTION_TITLE_AR,
  CORRECTION_TITLE_EN,
  correctionNameOk,
  correctionReady,
} from "@/lib/lawyerSignup/licenceCorrection";
import {
  ENTER_DASHBOARD_WHILE_PENDING_AR,
  ENTER_DASHBOARD_WHILE_PENDING_EN,
  HOLD_WITH_CHANNEL_AR,
  HOLD_WITH_CHANNEL_EN,
  LAWYER_DASHBOARD_HREF,
  LICENCE_ON_PROFILE_ONLY_AR,
  LICENCE_ON_PROFILE_ONLY_EN,
  LICENCE_STILL_NEEDED_AR,
  LICENCE_STILL_NEEDED_EN,
  REVIEW_BODY_AR,
  REVIEW_BODY_EN,
  REVIEW_BODY_UPLOADED_AR,
  REVIEW_BODY_UPLOADED_EN,
  REVIEW_TITLE_AR,
  REVIEW_TITLE_EN,
  VERIFIED_REDIRECT_MS,
  afterVerifiedHref,
  emailCardShown,
  licenceUploadReply,
  signupNextFrom,
  verifyLoginHref,
} from "@/lib/lawyerSignup/afterVerify";

const API = "/api/v1/lawyer/signup-verification";
// L-18 (owner package 12-10): the hold line names the channel.
const HOLD_AR = HOLD_WITH_CHANNEL_AR;
const HOLD_EN = HOLD_WITH_CHANNEL_EN;

type State = {
  status: "verified" | "approved" | "pending" | "review";
  next: "upload_licence" | "email_otp" | null;
  practiceKind: "advocate" | "consultant";
  licenceUploaded: boolean;
  /** S1-c: the photo is on file only from the profile page; absent from an older server = false. */
  licenceOnProfileOnly?: boolean;
  /** L-19: absent from an older server = not confirmed. */
  phoneVerified?: boolean;
  /** L-18: his own typed values when the hold is one he can correct; null / absent otherwise. */
  correction?: { fullName: string | null; licenceNumber: string | null } | null;
  email: { masked: string | null; verified: boolean; available: boolean; throwaway: boolean; lastSentAt: string | null };
};

type Load =
  | { kind: "loading" }
  | { kind: "signin" }
  | { kind: "unavailable" }
  | { kind: "ready"; state: State };

function clientFileError(file: File, isAr: boolean): string | null {
  if (file.size <= 0) return isAr ? LICENCE_ERRORS.empty : "The file is empty.";
  if (file.size > LICENCE_MAX_BYTES) return isAr ? LICENCE_ERRORS.tooLarge : "The file is over 5 MB.";
  if (!(LICENCE_MIME_TYPES as readonly string[]).includes(file.type)) return isAr ? LICENCE_ERRORS.badType : "JPG, PNG, WEBP or PDF only.";
  return null;
}

export function LawyerVerificationPanel({
  isAr,
  initialFile = null,
  fullName = null,
  autoRedirect = true,
  next: nextProp,
  onLicenceOnFile,
  onPhoneUnverified,
}: {
  isAr: boolean;
  initialFile?: File | null;
  fullName?: string | null;
  /**
   * l24: once verified, go to `?next=` or the dashboard by itself. The
   * sign-up passes false while a chosen paid plan waits for payment below.
   */
  autoRedirect?: boolean;
  /**
   * Merge review I-1 (L-31 + L-36): where to go once verified. The sign-up
   * passes its step-4 choice (plansStep.licencePanelNext), which may differ
   * from the link's `?next=`; null = no next (the dashboard). Absent (the
   * verify page) = this page's own `?next=`.
   */
  next?: string | null;
  /**
   * Merge review I-3: told whether a licence photo is on file (or the account
   * is verified) — the sign-up offers «أكمل اختيارك» only after the photo.
   */
  onLicenceOnFile?: (onFile: boolean) => void;
  /**
   * l16 review: the signup page passes this — a phone_unverified refusal
   * then switches its inline WhatsApp step back on (the picked licence photo
   * stays in the page) instead of leaving for /verify-phone.
   */
  onPhoneUnverified?: () => void;
}) {
  // l24: the page's own `?next=` (read once; the first render is «loading»,
  // the same on the server, so nothing that depends on it is hydrated).
  const [urlNext] = useState<string | null>(() => (typeof window === "undefined" ? null : signupNextFrom(window.location.search)));
  const next = nextProp === undefined ? urlNext : nextProp;
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [emailCode, setEmailCode] = useState("");
  const [emailSent, setEmailSent] = useState(false);
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailMsg, setEmailMsg] = useState<string | null>(null);
  // L-18: the corrected name / licence number (null = the server's value).
  const [fixName, setFixName] = useState<string | null>(null);
  const [fixLicence, setFixLicence] = useState<string | null>(null);
  const autoUploaded = useRef(false);
  const onPhoneUnverifiedRef = useRef(onPhoneUnverified);
  useEffect(() => {
    onPhoneUnverifiedRef.current = onPhoneUnverified;
  }, [onPhoneUnverified]);
  const onLicenceOnFileRef = useRef(onLicenceOnFile);
  useEffect(() => {
    onLicenceOnFileRef.current = onLicenceOnFile;
  }, [onLicenceOnFile]);

  const applyResponse = useCallback(async (res: Response) => {
    if (res.status === 401) return setLoad({ kind: "signin" });
    const body = await res.json().catch(() => null);
    // Batch l15: a new account confirms its mobile by WhatsApp first; the
    // proxy refuses this API until then. Back here once it is confirmed.
    if (res.status === 403 && body && typeof body === "object" && (body as { code?: unknown }).code === "phone_unverified") {
      const inline = onPhoneUnverifiedRef.current;
      if (inline) inline();
      else window.location.assign("/verify-phone?next=/register/provider/verify");
      return body;
    }
    if (res.status === 503 || res.status >= 500) return setLoad({ kind: "unavailable" });
    if (body && typeof body === "object" && "status" in body && "next" in body) setLoad({ kind: "ready", state: body as State });
    return body;
  }, []);

  const refresh = useCallback(async () => {
    try {
      await applyResponse(await fetch(API, { cache: "no-store" }));
    } catch {
      setLoad({ kind: "unavailable" });
    }
  }, [applyResponse]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const upload = useCallback(
    async (f: File, correction?: { fullName: string; licenceNumber: string }) => {
      const bad = clientFileError(f, isAr);
      if (bad) return setError(bad);
      setBusy(true);
      setError(null);
      try {
        const form = new FormData();
        form.append("file", f);
        // L-18: a correction sends the corrected name and licence number with
        // the photo again, so both checks run against them (licenceCorrection.ts).
        const name = correction ? correction.fullName.trim() : fullName;
        if (name) form.append("fullName", name);
        if (correction) form.append("licenceNumber", correction.licenceNumber);
        const res = await fetch(`${API}/licence`, { method: "POST", body: form });
        // l26: a 503 here stored no file, so it shows the error and keeps the
        // upload step (it used to end in the hold card).
        if (licenceUploadReply(res.status) === "error") {
          const b = await res.json().catch(() => null);
          setError((b && typeof b.error === "string" && b.error) || (isAr ? "تعذّر رفع الصورة" : "Upload failed"));
          return;
        }
        await applyResponse(res);
      } catch {
        setError(isAr ? "تعذّر رفع الصورة، حاول مرة أخرى." : "Upload failed, try again.");
      } finally {
        setBusy(false);
      }
    },
    [applyResponse, fullName, isAr],
  );

  const state = load.kind === "ready" ? load.state : null;

  // The photo picked in the signup form goes up as soon as the server asks for
  // it, and stays in the form: if this upload fails, «رفع الصورة» retries it.
  useEffect(() => {
    if (state?.next === "upload_licence" && initialFile && !autoUploaded.current) {
      autoUploaded.current = true;
      setFile(initialFile);
      void upload(initialFile);
    }
  }, [state?.next, initialFile, upload]);

  // l24 (owner ١٣): verified or just approved → «تم توثيق حسابك», then on to
  // `?next=` or the dashboard (not while a paid plan's payment waits below).
  const verifiedNow = state?.status === "verified" || state?.status === "approved";
  // Merge review I-3: a photo on file (or verified) — the sign-up's choice card waits for it.
  const licenceOnFile = verifiedNow || state?.licenceUploaded === true;
  useEffect(() => {
    onLicenceOnFileRef.current?.(licenceOnFile);
  }, [licenceOnFile]);
  useEffect(() => {
    if (!verifiedNow || !autoRedirect) return;
    const timer = window.setTimeout(() => window.location.assign(afterVerifiedHref(next)), VERIFIED_REDIRECT_MS);
    return () => window.clearTimeout(timer);
  }, [verifiedNow, autoRedirect, next]);

  async function emailStart() {
    setEmailMsg(null);
    setEmailBusy(true);
    try {
      const res = await fetch(`${API}/email/start`, { method: "POST" });
      const b = await res.json().catch(() => null);
      if (res.ok && b?.ok) setEmailSent(true);
      else if (res.status === 400 && b?.error) setEmailMsg(b.error);
      else if (res.status === 429) setEmailMsg(isAr ? "انتظر قليلاً قبل طلب رمز جديد." : "Wait a moment before requesting another code.");
      else if (res.status === 409) await refresh();
      else {
        // The channel cannot deliver: the account waits for a human, never a dead end.
        setEmailMsg(isAr ? HOLD_AR : HOLD_EN);
        await refresh();
      }
    } catch {
      setEmailMsg(isAr ? "تعذّر الإرسال، حاول مرة أخرى." : "Could not send, try again.");
    } finally {
      setEmailBusy(false);
    }
  }

  async function emailVerify() {
    setEmailMsg(null);
    setEmailBusy(true);
    try {
      const res = await fetch(`${API}/email/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: emailCode }),
      });
      const b = await res.json().catch(() => null);
      if (res.ok && b?.ok) {
        setEmailCode("");
        if (b.state && typeof b.state === "object") setLoad({ kind: "ready", state: b.state as State });
        else await refresh();
      } else if (b?.reason === "wrong") {
        setEmailMsg(isAr ? `الرمز غير صحيح. المحاولات المتبقية: ${b.attemptsLeft ?? 0}` : `Wrong code. Attempts left: ${b.attemptsLeft ?? 0}`);
      } else if (b?.reason === "locked" || b?.reason === "expired") {
        setEmailMsg(isAr ? "انتهت صلاحية الرمز أو استُنفدت المحاولات. اطلب رمزاً جديداً." : "The code expired or ran out of attempts. Request a new one.");
        setEmailSent(false);
      } else if (b?.reason === "format") {
        setEmailMsg(isAr ? "الرمز ستة أرقام." : "The code is six digits.");
      } else {
        setEmailMsg(isAr ? HOLD_AR : HOLD_EN);
      }
    } catch {
      setEmailMsg(isAr ? "تعذّر التحقق، حاول مرة أخرى." : "Could not verify, try again.");
    } finally {
      setEmailBusy(false);
    }
  }

  const box = "rounded-2xl border border-slate-200 bg-white p-5 text-start dark:border-white/10 dark:bg-dark-card";
  const btn =
    "inline-flex items-center justify-center gap-2 rounded-xl bg-royal px-4 py-2.5 text-sm font-semibold text-white transition-all hover:bg-royal-light disabled:opacity-40";
  const btnGhost =
    "inline-flex items-center justify-center gap-2 rounded-xl border border-royal/30 bg-white px-4 py-2.5 text-sm font-semibold text-royal transition-colors hover:bg-royal/5 disabled:opacity-40 dark:border-gold/30 dark:bg-dark-card dark:text-gold";
  const input =
    "w-full rounded-xl border border-slate-200 bg-white py-3 px-4 text-sm text-ink outline-none focus:border-royal dark:border-white/10 dark:bg-dark-card dark:text-gray-300";

  if (load.kind === "loading") {
    return (
      <div className={box}>
        <p className="flex items-center gap-2 text-sm text-ink-muted dark:text-gray-400">
          <SpinnerGap size={16} className="animate-spin" />
          {isAr ? "جارٍ تحميل حالة التوثيق…" : "Loading verification…"}
        </p>
      </div>
    );
  }
  if (load.kind === "signin") {
    return (
      <div className={box}>
        <p className="text-sm text-ink dark:text-gray-300">
          {isAr
            ? "أكّد بريدك الإلكتروني من الرسالة التي وصلتك، ثم سجّل الدخول لإكمال توثيق ترخيصك."
            : "Confirm your e-mail from the message we sent, then sign in to finish verifying your licence."}
        </p>
        {initialFile && (
          <p className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-700/40 dark:bg-amber-900/20 dark:text-amber-200">
            <Info size={16} className="mt-0.5 flex-shrink-0" />
            {isAr
              ? "صورة الترخيص التي اخترتها لم تُرفع بعد، لأن الحساب لا يُفتح قبل تأكيد البريد. بعد تسجيل الدخول اخترها مرة أخرى واضغط «رفع الصورة»."
              : "The licence photo you chose is not uploaded yet: the account opens only after the e-mail is confirmed. After signing in, choose it again and press Upload."}
          </p>
        )}
        <a href={verifyLoginHref(next)} className={`${btn} mt-4`}>
          {isAr ? "تسجيل الدخول" : "Sign in"}
        </a>
      </div>
    );
  }
  // l24 (owner ١٣): the way into the dashboard while the licence waits —
  // secondary, UNDER the cards, and it says that the account is not verified yet.
  const enterWhilePending = (
    <a href={LAWYER_DASHBOARD_HREF} className={`${btnGhost} w-full`}>
      {isAr ? ENTER_DASHBOARD_WHILE_PENDING_AR : ENTER_DASHBOARD_WHILE_PENDING_EN}
    </a>
  );

  if (load.kind === "unavailable" || !state) {
    return (
      <div className="space-y-4">
        <div className={box}>
          <p className="flex items-start gap-2 text-sm text-ink dark:text-gray-300">
            <Info size={18} className="mt-0.5 flex-shrink-0" />
            {isAr ? HOLD_AR : HOLD_EN}
          </p>
        </div>
        {enterWhilePending}
      </div>
    );
  }

  const done = verifiedNow;
  const held = state.status === "review";
  // L-18: what the correction form shows — what he typed now, else his own values on file.
  const fixNameValue = fixName ?? state.correction?.fullName ?? fullName ?? "";
  const fixLicenceValue = fixLicence ?? state.correction?.licenceNumber ?? "";
  const fixLicenceIssue = state.practiceKind === "advocate" ? licenceFormatIssue(fixLicenceValue) : null;
  const fixNameBad = fixNameValue.trim() !== "" && !correctionNameOk(fixNameValue, state.correction?.fullName);
  const fixReady = correctionReady({
    fullName: fixNameValue,
    storedName: state.correction?.fullName,
    licenceNumber: fixLicenceValue,
    hasFile: file !== null,
    practiceKind: state.practiceKind,
  });
  const emailStep = state.next === "email_otp";
  // The e-mail card: the main step when the server asks for it; also offered
  // to a held account (the reviewer then sees a confirmed address) — but not
  // to one whose mobile WhatsApp confirmed (L-19, afterVerify.ts).
  const showEmail = emailCardShown({ done, next: state.next, phoneVerified: state.phoneVerified, email: state.email });

  return (
    <div className="space-y-4">
      <div className={box}>
        <h3 className="font-brand text-lg font-bold text-ink">{isAr ? "توثيق الترخيص" : "Licence verification"}</h3>

        {done && (
          <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-300" aria-live="polite">
            <p className="flex items-start gap-2 font-semibold">
              <CheckCircle size={18} weight="fill" className="mt-0.5 flex-shrink-0" />
              {isAr ? "تم توثيق حسابك." : "Your account is verified."}
            </p>
            <p className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              {autoRedirect && (
                <span className="inline-flex items-center gap-1.5">
                  <SpinnerGap size={14} className="animate-spin" />
                  {isAr ? "جارٍ نقلك…" : "Taking you on…"}
                </span>
              )}
              <a href={afterVerifiedHref(next)} className="font-semibold underline underline-offset-4">
                {autoRedirect ? (isAr ? "انتقل الآن" : "Go now") : isAr ? "المتابعة" : "Continue"}
              </a>
            </p>
          </div>
        )}

        {/* l24 (owner ١٣): ONE waiting card for a held account — not a green
            «ستراجعها الإدارة» line with a second hold line under it. */}
        {held && (
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900 dark:border-amber-700/40 dark:bg-amber-900/20 dark:text-amber-200" role="status" aria-live="polite">
            <p className="flex items-start gap-2 text-sm font-bold">
              <HourglassMedium size={18} weight="fill" className="mt-0.5 flex-shrink-0" />
              {isAr ? REVIEW_TITLE_AR : REVIEW_TITLE_EN}
            </p>
            <p className="mt-1.5 ps-[26px] text-sm leading-6">
              {state.licenceUploaded ? (isAr ? REVIEW_BODY_UPLOADED_AR : REVIEW_BODY_UPLOADED_EN) : isAr ? REVIEW_BODY_AR : REVIEW_BODY_EN}
            </p>
          </div>
        )}

        {/* L-18 (owner package 12-10): held because his name or licence number
            is missing or does not match — he corrects both here and sends the
            photo again; the same checks run (licenceCorrection.ts). Nothing
            from the registry is shown. */}
        {held && state.correction && (
          <div className="mt-3 space-y-3 rounded-xl border border-slate-200 p-4 dark:border-white/10">
            <div>
              <p className="text-sm font-semibold text-ink dark:text-gray-300">{isAr ? CORRECTION_TITLE_AR : CORRECTION_TITLE_EN}</p>
              <p className="mt-1 text-xs leading-5 text-ink-muted dark:text-gray-400">{isAr ? CORRECTION_BODY_AR : CORRECTION_BODY_EN}</p>
            </div>
            <label className="block text-xs font-medium text-ink dark:text-gray-300">
              {isAr ? "الاسم الرباعي كما في الترخيص" : "Four-part name as on the licence"}
              <input type="text" value={fixNameValue} onChange={(e) => setFixName(e.target.value)} maxLength={120} aria-invalid={fixNameBad} className={`${input} mt-1`} />
            </label>
            {fixNameBad && (
              <p className="text-xs text-red-700 dark:text-red-300">{isAr ? CORRECTION_NAME_ERROR_AR : CORRECTION_NAME_ERROR_EN}</p>
            )}
            <label className="block text-xs font-medium text-ink dark:text-gray-300">
              {isAr ? "رقم الترخيص" : "Licence number"}
              <input type="text" dir="ltr" value={fixLicenceValue} onChange={(e) => setFixLicence(latinLicenceInput(e.target.value))} maxLength={64} className={`${input} mt-1`} />
            </label>
            {fixLicenceIssue && (
              <p className="text-xs text-red-700 dark:text-red-300">{isAr ? fixLicenceIssue : "The licence number is digits only; it may include a slash (/)."}</p>
            )}
            <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-200 p-4 hover:border-royal/30 dark:border-white/10 dark:hover:border-gold/30">
              <UploadSimple size={20} className="text-ink-faint dark:text-gray-500" />
              {file ? <CheckCircle size={18} weight="fill" className="text-emerald-600 dark:text-emerald-400" /> : null}
              <span className={`text-xs ${file ? "font-semibold text-emerald-800 dark:text-emerald-300" : "text-ink-muted dark:text-gray-400"}`} dir={file ? "ltr" : undefined}>
                {file ? `${file.name} · ${Math.max(1, Math.round(file.size / 1024))} KB` : isAr ? "اختر صورة الترخيص" : "Choose the licence photo"}
              </span>
              <input type="file" accept={LICENCE_ACCEPT} className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            <button
              type="button"
              className={btn}
              disabled={busy || !fixReady}
              onClick={() => file && upload(file, { fullName: fixNameValue, licenceNumber: fixLicenceValue })}
            >
              {busy ? <SpinnerGap size={16} className="animate-spin" /> : <UploadSimple size={16} />}
              {busy ? (isAr ? "جارٍ التحقق…" : "Checking…") : isAr ? CORRECTION_SUBMIT_AR : CORRECTION_SUBMIT_EN}
            </button>
          </div>
        )}

        {!done && !held && state.licenceUploaded && (
          <p className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-300" aria-live="polite">
            <CheckCircle size={18} weight="fill" className="mt-0.5 flex-shrink-0" />
            {isAr ? "تم رفع صورة الترخيص." : "Your licence photo is uploaded."}
          </p>
        )}

        {state.next === "upload_licence" && (
          <div className="mt-3">
            {/* S1-c (owner package 12-10): a photo uploaded only on the profile
                page is not lost — he is told where it is and why it is asked here. */}
            <p className="text-sm text-ink-muted dark:text-gray-400">
              {state.licenceOnProfileOnly
                ? (isAr ? LICENCE_ON_PROFILE_ONLY_AR : LICENCE_ON_PROFILE_ONLY_EN)
                : (isAr ? LICENCE_STILL_NEEDED_AR : LICENCE_STILL_NEEDED_EN)}
            </p>
            <label className="mt-3 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-200 p-5 hover:border-royal/30 dark:border-white/10 dark:hover:border-gold/30">
              <UploadSimple size={22} className="text-ink-faint dark:text-gray-500" />
              {file ? <CheckCircle size={18} weight="fill" className="text-emerald-600 dark:text-emerald-400" /> : null}
              <span className={`text-xs ${file ? "font-semibold text-emerald-800 dark:text-emerald-300" : "text-ink-muted dark:text-gray-400"}`} dir={file ? "ltr" : undefined}>
                {file ? `${file.name} · ${Math.max(1, Math.round(file.size / 1024))} KB` : isAr ? "اختر الصورة" : "Choose the photo"}
              </span>
              <span className="text-[10px] text-ink-faint dark:text-gray-500">JPG, PNG, WEBP, PDF — {isAr ? "حتى ٥ ميغابايت" : "up to 5 MB"}</span>
              <input type="file" accept={LICENCE_ACCEPT} className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            <button type="button" className={`${btn} mt-3`} disabled={!file || busy} onClick={() => file && upload(file)}>
              {busy ? <SpinnerGap size={16} className="animate-spin" /> : <UploadSimple size={16} />}
              {busy ? (isAr ? "جارٍ رفع الصورة…" : "Uploading…") : isAr ? "رفع الصورة" : "Upload"}
            </button>
          </div>
        )}

        {emailStep && (
          <p className="mt-3 text-sm text-ink dark:text-gray-300">
            {isAr
              ? "بقيت خطوة واحدة: أكّد بريدك الإلكتروني بالرمز الذي نرسله إليه."
              : "One step left: confirm your e-mail with the code we send to it."}
          </p>
        )}

        {error && <p className="mt-3 text-sm text-red-700 dark:text-red-300" aria-live="polite">{error}</p>}
      </div>

      {showEmail && (
        <div className={box}>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink dark:text-gray-300">
            <EnvelopeSimple size={16} />
            {isAr ? "تأكيد البريد الإلكتروني" : "Confirm your e-mail"}
          </h3>
          {state.email.verified ? (
            <p className="mt-2 text-sm text-emerald-700 dark:text-emerald-300">{isAr ? "تم تأكيد بريدك." : "Your e-mail is confirmed."}</p>
          ) : state.email.throwaway ? (
            <p className="mt-2 text-sm text-red-700 dark:text-red-300">
              {isAr ? "بريدك من نطاق بريد مؤقت؛ سيتواصل معك فريق المنصّة." : "Your e-mail is on a throwaway domain; the team will contact you."}
            </p>
          ) : !state.email.available ? (
            <p className="mt-2 flex items-start gap-2 text-sm text-ink dark:text-gray-300">
              <Info size={16} className="mt-0.5 flex-shrink-0" />
              {isAr ? HOLD_AR : HOLD_EN}
            </p>
          ) : (
            <div className="mt-2 space-y-2">
              <p className="text-xs text-ink-muted dark:text-gray-400" dir="auto">
                {isAr ? `سنرسل رمزاً من ستة أرقام إلى ${state.email.masked ?? "بريدك"}.` : `We will send a six-digit code to ${state.email.masked ?? "your e-mail"}.`}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={emailStep ? btn : btnGhost} disabled={emailBusy} onClick={emailStart}>
                  {emailBusy && !emailSent ? <SpinnerGap size={16} className="animate-spin" /> : <EnvelopeSimple size={16} />}
                  {emailSent ? (isAr ? "أعد الإرسال" : "Resend") : isAr ? "أرسل الرمز" : "Send code"}
                </button>
                {emailSent && (
                  <>
                    <input
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      dir="ltr"
                      maxLength={8}
                      value={emailCode}
                      onChange={(e) => setEmailCode(latinDigitsOnly(e.target.value, 8))}
                      placeholder="______"
                      aria-label={isAr ? "رمز البريد" : "E-mail code"}
                      className={`${input} max-w-[10rem] text-center tracking-[0.4em]`}
                    />
                    <button type="button" className={btn} disabled={emailBusy || emailCode.trim().length < 6} onClick={emailVerify}>
                      {isAr ? "تأكيد" : "Confirm"}
                    </button>
                  </>
                )}
              </div>
              {emailMsg && <p className="text-xs text-red-700 dark:text-red-300" aria-live="polite">{emailMsg}</p>}
            </div>
          )}
        </div>
      )}

      {!done && enterWhilePending}
    </div>
  );
}
