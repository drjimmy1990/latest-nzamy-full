"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatHalalas, type Billing } from "@/lib/payments/catalog";
import { ALREADY_ENTITLED_CODE, NOT_FOR_SALE_AR, type CheckoutResponse } from "@/lib/payments/checkoutRules";
import { FOUNDER_CONSENT_LABEL_AR, FOUNDER_TERMS_HREF } from "@/lib/payments/founderConsent";
import { ANNUAL_TOPUP_DISCOUNT_LABEL_AR } from "@/lib/payments/annualTopupDiscount";
import { FOUNDER_DISCOUNT_LABEL_AR } from "@/lib/payments/founderDiscount";
import { CHECKOUT_CAPTCHA_CODE, CHECKOUT_CAPTCHA_REFUSED_AR, CHECKOUT_TURNSTILE_ACTION } from "@/lib/payments/checkoutCaptcha";
import { canSubmitWithCaptcha } from "@/lib/auth/captcha";
import { trackEvent } from "@/lib/analytics/track";
import { attachLatinDigitsCapture, toLatinDigits } from "@/lib/forms/latinDigits";
import { checkoutRefusalNoticeAr, failureReason } from "@/lib/payments/gatewayErrorAr";
import { GRANT_CODE_AT_CHECKOUT_CODE } from "@/lib/payments/couponRules";
import { redeemDoneAr } from "@/lib/payments/freeActivationView";
import { accountRedeemDoneAr } from "@/lib/payments/accountCouponView";
import { useCheckoutActivation } from "@/components/payments/CheckoutActivation";
import { freeActivationNoteFor, type FreeActivationNotes } from "@/lib/payments/freeActivationNote";
import { checkoutHrefWithCoupon, pageCouponToPreview } from "@/lib/payments/checkoutCouponUrl";
import { useTheme } from "@/components/ThemeProvider";
import { useTurnstile } from "@/components/auth/useTurnstile";
import { TurnstileWidget } from "@/components/auth/TurnstileWidget";
import {
  ACTIVATION_RECEIPT_LINK_AR,
  activationDestination,
  checkoutRequestBody,
  COUPON_REPLACES_FOUNDER_AR,
  FREE_ACTIVATION_BUTTON_AR,
  freeActivationReceiptHref,
  freeActivationSuccess,
  parseFreeActivation,
  parseTrialActivation,
  redeemActivationSuccess,
  trialActivationSuccess,
  type ActivationSuccess,
  type FreeActivationDone,
  type TrialActivationDone,
  FOUNDER_BEATS_COUPON_AR,
  intentNeedsRefresh,
  moyasarInitConfig,
  parseCheckoutResponse,
  parseCouponPreview,
  type CouponPreview,
  refreshDecision,
} from "@/lib/payments/checkoutView";

/**
 * MoyasarCheckout — the pay half of /checkout (Moyasar payments B1, Task 7).
 *
 *   1. «متابعة الدفع» POSTs /api/v1/payments/checkout {itemId, billing} from the
 *      click (never from an effect: a second POST would supersede the first
 *      order); an in-flight ref ignores a second press. The server prices the
 *      item for this buyer and creates the order and the Moyasar intent.
 *   2. The answer's quote is shown — net, VAT, total and the VAT sentence for
 *      the quoted mode — and the Moyasar form is mounted: the package and its
 *      CSS are imported only now, and Moyasar.init runs once per checkout,
 *      with the server's callback URL.
 *   3. When the payer presses pay, on_initiating hands Moyasar the intent and
 *      metadata.order_id (fulfilment rejects a payment without it). An intent
 *      near its expires_at is replaced by a new checkout first; if the new one
 *      charges a different total, the payment stops and the new figures are
 *      shown for the payer to confirm (refreshDecision).
 *   4. Whenever the form calls on_failure — a string message (Moyasar's
 *      documented shape) or an object such as a declined card or
 *      intent_not_fulfillable — the held checkout is dropped and «متابعة الدفع»
 *      starts a new one (needsNewCheckout). 3-D Secure failures land on
 *      /payments/result, whose retry link comes back here.
 *   5. The coupon field (P7, shown when the page says so): «تطبيق» asks
 *      POST /api/v1/coupons/validate for the server's figures and shows the
 *      discount line; «متابعة الدفع» then sends the code with the checkout,
 *      which applies it inside the order (the same rule — the preview is the
 *      charge). A refreshed intent sends the same code. Batch l18 (LIVE-11):
 *      the field stays on screen beside the open form; changing or removing
 *      the code there drops the held checkout (dropHeldCheckout) and the next
 *      «متابعة الدفع» starts a new order with the new code.
 *   4b. Batch l18 (LIVE-14): a refusal's reason is shown in Arabic above
 *      «متابعة الدفع» (gatewayErrorAr.ts), never hidden behind a vague notice.
 *   6. The founder membership (owner ١٦): when the page passes
 *      founderTermsVersion, an UNCHECKED checkbox «قرأتُ شروط باقة المحامي
 *      المؤسس وأوافق عليها» with a link to /founder-terms (new tab) sits
 *      above «متابعة الدفع», which stays disabled until it is ticked. The
 *      checkout body then carries acceptFounderTerms + founderTermsVersion
 *      (checkoutRequestBody) — on the first checkout and on the near-expiry
 *      refresh alike; the server refuses a founder order without them and
 *      records the version and its own clock on the order.
 *   7. S6b (owner package 17 Nov): the founder membership (`captchaRequired`)
 *      shows a Cloudflare Turnstile widget (action founder_checkout) above
 *      «متابعة الدفع», which stays disabled until it holds a token
 *      (canSubmitWithCaptcha; with no site key in the build the widget is
 *      off and the server decides). Every checkout POST carries the token of
 *      THAT attempt and spends it right after (success or failure), so the
 *      widget resets for the next one. The widget stays on screen beside the
 *      Moyasar form too: the near-expiry refresh is a new POST and needs a
 *      fresh token. A 403 {code: "captcha"} shows «تعذّر اجتياز التحقق
 *      الأمني — أكمله مرة أخرى» with «حاول مرة أخرى» — never as the final
 *      account-type refusal. Every other item renders no widget and loads
 *      no Turnstile script.
 * 401 → /login and back here; 403 / 503 / 400 → the server's Arabic copy.
 * 403 (not this account type) and 410 (retired item or cycle, «لم يعد هذا
 * المنتج متاحاً للشراء») are final: «العودة إلى الباقات», never a retry.
 */

type Phase =
  | { kind: "idle" }
  | { kind: "starting" }
  | { kind: "ready"; resp: CheckoutResponse }
  // D1 (2026-12-07): ANY free activation on this page — a 100 % code (l18), the
  // LAWYER30 month (l20), a grant code redeemed from the code box — ends here:
  // the success card only, never the summary or the payment form again
  | { kind: "done"; success: ActivationSuccess }
  // `entitled` (D2): a free activation already covers the item — final, no retry
  | { kind: "error"; message: string; audience: boolean; verifyHref?: string | null; pricingHref?: string | null; entitled?: boolean; link?: ServerLink | null };

// `audience`: a final refusal — 403 (account type) or 410 (no longer sold).
// `verifyHref` (l18, ق٢٦-٩): the licence is not verified yet — where to finish it.
type StartResult =
  | { ok: true; resp: CheckoutResponse }
  | { ok: true; free: FreeActivationDone }
  | { ok: true; trial: TrialActivationDone }
  | { ok: false; message: string; audience: boolean; verifyHref?: string | null; pricingHref?: string | null; entitled?: boolean; link?: ServerLink | null };

/** D3: a link the server sent with a refusal (the receipt of a code he used, his invoices). */
type ServerLink = { href: string; label: string };

/** The server's href / hrefLabel, kept only when the path is one of ours (RedeemCodeBox's rule). */
function safeLink(body: unknown): ServerLink | null {
  const b = body as { href?: unknown; hrefLabel?: unknown } | null;
  const href = b?.href;
  const label = b?.hrefLabel;
  if (typeof href !== "string" || typeof label !== "string" || !label) return null;
  if (!/^\/[a-z0-9/?=&_-]*$/i.test(href) || href.startsWith("//")) return null;
  return { href, label };
}

type MoyasarApi = { init: (config: object) => void; setAmount?: (amount: number) => void };

const START_FAILED_AR = "تعذّر بدء عملية الدفع، حاول مرة أخرى بعد قليل";
const FORM_FAILED_AR = "تعذّر تحميل نموذج الدفع، حدّث الصفحة وحاول مرة أخرى";
const REFRESH_FAILED_AR = "انتهت مهلة جلسة الدفع ولم نتمكّن من تجديدها، حدّث الصفحة وحاول مرة أخرى";
const TOTAL_CHANGED_AR = "تغيّر المبلغ المستحق منذ عرضه. راجع الإجمالي الجديد أعلاه ثم اضغط زر الدفع مرة أخرى.";
const NEW_CHECKOUT_AR = "لم يكتمل الدفع بجلسة الدفع هذه. اضغط «متابعة الدفع» لبدء محاولة جديدة.";
/** l18 (LIVE-11): the code changed while the payment form was open — that session is dropped. */
const COUPON_CHANGED_AR = "تغيّر كود الخصم، فأُغلق نموذج الدفع السابق. راجع المبلغ ثم اضغط «متابعة الدفع».";

async function startCheckout(
  itemId: string,
  billing: Billing,
  couponCode: string | null,
  founderTermsVersion: string | null,
  turnstileToken: string | null,
  seatCount: number | null = null,
  renewSeatId: string | null = null,
): Promise<StartResult | "signed-out"> {
  let res: Response;
  try {
    res = await fetch("/api/v1/payments/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(checkoutRequestBody(itemId, billing, couponCode, founderTermsVersion, turnstileToken, seatCount, renewSeatId)),
      cache: "no-store",
    });
  } catch {
    return { ok: false, message: START_FAILED_AR, audience: false };
  }
  if (res.status === 401) return "signed-out";
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (res.ok) {
    // l18 (ق٢٦-١١): a code that covers the whole price answers the activation, not an intent
    const free = parseFreeActivation(body);
    if (free) return { ok: true, free };
    const trial = parseTrialActivation(body);
    if (trial) return { ok: true, trial };
    const resp = parseCheckoutResponse(body);
    return resp ? { ok: true, resp } : { ok: false, message: START_FAILED_AR, audience: false };
  }
  const error = (body as { error?: unknown } | null)?.error;
  const serverCopy = typeof error === "string" && error ? error : null;
  // S6b: a refused Turnstile check is retryable, not the account-type 403
  if (res.status === 403 && (body as { code?: unknown } | null)?.code === CHECKOUT_CAPTCHA_CODE) {
    return { ok: false, message: serverCopy ?? CHECKOUT_CAPTCHA_REFUSED_AR, audience: false };
  }
  if (res.status === 410) return { ok: false, message: serverCopy ?? NOT_FOR_SALE_AR, audience: true };
  // D2: a free activation already covers this item — said, and final (no «حاول مرة أخرى»)
  if (res.status === 409 && (body as { code?: unknown } | null)?.code === ALREADY_ENTITLED_CODE) {
    return { ok: false, message: serverCopy ?? START_FAILED_AR, audience: false, entitled: true };
  }
  const verifyHref = (body as { verifyHref?: unknown } | null)?.verifyHref;
  // l20 (Article 18): the refused account's own /pricing tab
  const pricingHref = (body as { pricingHref?: unknown } | null)?.pricingHref;
  return {
    ok: false,
    message: serverCopy ?? START_FAILED_AR,
    audience: res.status === 403,
    link: safeLink(body),
    ...(typeof verifyHref === "string" && verifyHref.startsWith("/") ? { verifyHref } : {}),
    ...(typeof pricingHref === "string" && pricingHref.startsWith("/pricing") ? { pricingHref } : {}),
  };
}

/** /login and back to this checkout. */
function loginHref(): string {
  return `/login?next=${encodeURIComponent(`${window.location.pathname}${window.location.search}`)}`;
}

const COUPON_CHECK_FAILED_AR = "تعذّر التحقق من كود الخصم، حاول مرة أخرى بعد قليل";

type CouponCheck = { ok: true; preview: CouponPreview } | { ok: false; message: string; grantCode?: true; pricingHref?: string; link?: ServerLink | null } | "signed-out";

async function checkCoupon(code: string, itemId: string, billing: Billing): Promise<CouponCheck> {
  let res: Response;
  try {
    res = await fetch("/api/v1/coupons/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, itemId, billing }),
      cache: "no-store",
    });
  } catch {
    return { ok: false, message: COUPON_CHECK_FAILED_AR };
  }
  if (res.status === 401) return "signed-out";
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (res.ok) {
    const preview = parseCouponPreview(body);
    return preview ? { ok: true, preview } : { ok: false, message: COUPON_CHECK_FAILED_AR };
  }
  const error = (body as { error?: unknown } | null)?.error;
  const message = typeof error === "string" && error ? error : COUPON_CHECK_FAILED_AR;
  // l18 (LIVE-13): a free-plan / points code — activated here through the code box
  if (res.status === 409 && (body as { code?: unknown } | null)?.code === GRANT_CODE_AT_CHECKOUT_CODE) return { ok: false, message, grantCode: true };
  // l20 (Article 18): the free month refused for this account — its own /pricing tab
  const pricingHref = (body as { pricingHref?: unknown } | null)?.pricingHref;
  if (typeof pricingHref === "string" && pricingHref.startsWith("/pricing")) return { ok: false, message, pricingHref };
  // D3: a code he used before — the receipt (or his invoices) beside the sentence
  return { ok: false, message, link: safeLink(body) };
}

const REDEEM_FAILED_AR = "تعذّر تفعيل الكود الآن، حاول مرة أخرى بعد قليل";

type RedeemResult =
  | { ok: true; message: string; receiptHref: string | null; success: ActivationSuccess | null }
  | { ok: false; message: string; link?: ServerLink | null }
  | "signed-out";

/** l18 (LIVE-13): POST /api/v1/coupons/redeem — the same box as /dashboard/billing (RedeemCodeBox). */
// L-30 (owner package 12-10): the page's item and billing ride along, so a code for another product is named, not activated
async function redeemCode(code: string, itemId: string, billing: Billing): Promise<RedeemResult> {
  let res: Response;
  try {
    res = await fetch("/api/v1/coupons/redeem", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, itemId, billing }),
      cache: "no-store",
    });
  } catch {
    return { ok: false, message: REDEEM_FAILED_AR };
  }
  if (res.status === 401) return "signed-out";
  let body: Record<string, unknown> | null = null;
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    body = null;
  }
  if (!res.ok || !body) {
    const error = body?.error;
    // D3: «لقد فعّلت هذا الكود من قبل…» comes with the link to its receipt
    return { ok: false, message: typeof error === "string" && error ? error : REDEEM_FAILED_AR, link: safeLink(body) };
  }
  if (body.kind === "discount") return { ok: false, message: typeof body.note === "string" ? body.note : REDEEM_FAILED_AR };
  const id = typeof body.redemptionId === "string" ? body.redemptionId : null;
  const done = (b: Record<string, unknown>) =>
    accountRedeemDoneAr(b as unknown as Parameters<typeof accountRedeemDoneAr>[0]) ??
    redeemDoneAr(b as { kind: string; points?: number; labelAr?: string; billing?: string; receiptNumber?: string });
  return {
    ok: true,
    message: done(body),
    receiptHref: id ? freeActivationReceiptHref(id) : null,
    // D1: what granted the item ends the checkout (the receipt number is its own line there)
    success: redeemActivationSuccess(body, done({ ...body, receiptNumber: undefined })),
  };
}

const NOTICE_CLASS =
  "rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200";

export default function MoyasarCheckout({
  itemId,
  billing,
  couponsEnabled = false,
  initialCoupon = null,
  founderTermsVersion = null,
  captchaRequired = false,
  refusedAr = null,
  freeActivationNotes = null,
  seatCount = null,
  renewSeatId = null,
}: {
  /** Release 30 (track B): the count of extra named library seats the page priced; sent with every checkout POST. */
  seatCount?: number | null;
  /** Release 33 (owner v10, R30 Q9): the extra seat this checkout renews; sent with every checkout POST. */
  renewSeatId?: string | null;
  /** l20: a code from the page's `&coupon=` (the free month's one-click link), applied once on arrival. */
  initialCoupon?: string | null;
  itemId: string;
  billing: Billing;
  /** Show the coupon field (the page: 20261026_20 has run, not a top-up). */
  couponsEnabled?: boolean;
  /** The founder membership only (owner ١٦): the terms version the consent checkbox accepts; null → no checkbox. */
  founderTermsVersion?: string | null;
  /** S6b: the founder membership only — the Turnstile widget and a token on every checkout POST. */
  captchaRequired?: boolean;
  /**
   * Review m1: the page's held-plan refusal (a downgrade, or an open-ended
   * plan). Shown in place of the checkout — but never over the success card:
   * after a higher plan is granted here, router.refresh() makes the page
   * answer «downgrade», and this component (and its state) stays mounted.
   */
  refusedAr?: string | null;
  /**
   * v3 §8 row 7 (12-11): the note under a free activation's figures for this
   * account — what the server will answer (the free month's licence and
   * Article 18; a gated plan's free code). Null → the note without the
   * account (freeActivationNoteFor): never «فوراً» for the month.
   */
  freeActivationNotes?: FreeActivationNotes | null;
}) {
  const router = useRouter();
  const { theme } = useTheme();
  // Always called (hooks); the widget renders, and the script loads, only when captchaRequired.
  const captcha = useTurnstile({ isAr: true, theme, action: CHECKOUT_TURNSTILE_ACTION });
  /** This attempt's token and the spend, for the intent refresh (it runs inside the form's callbacks). */
  const captchaNow = useRef<{ token: string | null; spend: () => void }>({ token: null, spend: () => {} });
  useEffect(() => {
    captchaNow.current = { token: captchaRequired ? (captcha.token ?? null) : null, spend: captcha.spend };
  }, [captchaRequired, captcha.token, captcha.spend]);
  const captchaReady = !captchaRequired || canSubmitWithCaptcha(captcha.state);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [notice, setNotice] = useState<string | null>(null);
  const [couponInput, setCouponInput] = useState("");
  const [coupon, setCoupon] = useState<CouponPreview | null>(null);
  const [couponMessage, setCouponMessage] = useState<string | null>(null);
  const [couponChecking, setCouponChecking] = useState(false);
  /** l18 (LIVE-13): the typed code is a free-plan / points code — offered «تفعيل الكود». */
  const [grantCode, setGrantCode] = useState<string | null>(null);
  /** l20 (Article 18): where a refused free-month code sends the account. */
  const [couponPricingHref, setCouponPricingHref] = useState<string | null>(null);
  /**
   * l20: the page's `&coupon=` (the free month's one-click link) is previewed
   * on arrival. v3 §8 (12-11): the form writes its own code there too
   * (keepCouponInUrl), so the prop also changes after a preview or a removal —
   * only a new code that is not the applied one is previewed (pageCouponToPreview).
   */
  const lastPageCoupon = useRef<string | null>(null);
  useEffect(() => {
    const code = pageCouponToPreview({
      pageCoupon: couponsEnabled ? initialCoupon : null,
      lastPageCoupon: lastPageCoupon.current,
      appliedCode: coupon?.code ?? null,
      activated: activated.current,
    });
    lastPageCoupon.current = initialCoupon;
    if (!code) return;
    setCouponInput(code);
    void onApplyCoupon(code);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on a new page code only
  }, [couponsEnabled, initialCoupon]);
  const [redeemed, setRedeemed] = useState<{ message: string; receiptHref: string | null } | null>(null);
  /** D3: the server's link beside the code box's refusal (his receipt, his invoices). */
  const [couponLink, setCouponLink] = useState<ServerLink | null>(null);
  /** D1: a free activation succeeded on this page — no checkout POST and no intent after it. */
  const activated = useRef(false);
  /** Review I3: the code box's redeem is running — «متابعة الدفع» waits for it (it may end this checkout). */
  const redeemInFlight = useRef(false);
  /** D1: the page's listed price and consent line hide with it (null outside /checkout). */
  const activation = useCheckoutActivation();
  /** The applied code, read by the intent refresh (it must send the same one). */
  const couponCode = useRef<string | null>(null);
  /** The checkout the form pays with, and when it was received. */
  const current = useRef<{ resp: CheckoutResponse; at: number } | null>(null);
  /** A checkout POST is running: a second press is ignored. */
  const inFlight = useRef(false);
  const initialised = useRef(false);
  const moyasar = useRef<MoyasarApi | null>(null);
  /** The always-light surface the Moyasar form renders into. */
  const cardSurface = useRef<HTMLDivElement | null>(null);
  /** Owner ١٦: the founder terms checkbox (unchecked at first). */
  const needsTerms = typeof founderTermsVersion === "string" && founderTermsVersion !== "";
  const [termsAccepted, setTermsAccepted] = useState(false);
  /** The terms version the checkout body carries — set only while the box is ticked; read by the intent refresh too. */
  const termsVersion = useRef<string | null>(null);

  function onTermsChange(checked: boolean) {
    setTermsAccepted(checked);
    termsVersion.current = checked && needsTerms ? founderTermsVersion : null;
    if (checked && needsTerms) trackEvent("founder_consent_ticked", { item_id: itemId });
  }

  /**
   * D1: the end of this checkout after a free activation — the held checkout
   * (if any) is dropped, every later onStart / intent refresh stops, and the
   * card becomes the success state; the page hides its price with it.
   */
  function finishActivated(success: ActivationSuccess) {
    activated.current = true;
    current.current = null;
    initialised.current = false;
    setNotice(null);
    setGrantCode(null);
    setCouponMessage(null);
    setCouponLink(null);
    setPhase({ kind: "done", success });
    activation?.markActivated();
    // v3 §8: the used code leaves the address, so a reload never offers it again
    keepCouponInUrl(null);
    router.refresh();
  }

  async function onStart() {
    if (activated.current || refusedAr) return;
    if (needsTerms && !termsVersion.current) return;
    if (!captchaReady) return;
    // review I3: never while the code box's redeem runs (it may end this checkout)
    if (inFlight.current || redeemInFlight.current || current.current) return;
    inFlight.current = true;
    setNotice(null);
    setPhase({ kind: "starting" });
    const turnstileToken = captchaRequired ? (captcha.token ?? null) : null;
    try {
      const result = await startCheckout(itemId, billing, couponCode.current, termsVersion.current, turnstileToken, seatCount, renewSeatId);
      // review I3: activated meanwhile (the code box) — a late 200 / 409 never replaces the success card
      if (activated.current) return;
      if (result === "signed-out") {
        router.push(loginHref());
        return;
      }
      if (!result.ok) {
        setPhase({
          kind: "error",
          message: result.message,
          audience: result.audience,
          verifyHref: result.verifyHref ?? null,
          pricingHref: result.pricingHref ?? null,
          entitled: result.entitled === true,
          link: result.link ?? null,
        });
        return;
      }
      // l18 (ق٢٦-١١): activated at 0 SAR — no form, no card
      if ("free" in result) {
        finishActivated(freeActivationSuccess(result.free));
        return;
      }
      // l20 (LAWYER30 v3.4): the free library month — no form, no card
      if ("trial" in result) {
        finishActivated(trialActivationSuccess(result.trial));
        return;
      }
      current.current = { resp: result.resp, at: Date.now() };
      setPhase({ kind: "ready", resp: result.resp });
      trackEvent("begin_checkout", { item_id: itemId, currency: "SAR", value: result.resp.quote.total / 100 });
    } finally {
      // one token per attempt: spent whatever the answer was
      if (captchaRequired) captcha.spend();
      inFlight.current = false;
    }
  }

  /**
   * l18 (LIVE-11): the code box stays on screen beside the open payment form.
   * Changing or removing the code there drops the held checkout, as a
   * refused payment does (needNewCheckout): the next «متابعة الدفع» makes a
   * new order with the new code, and the server closes the old one
   * (checkoutCore step 4, supersedeEarlierOrders).
   */
  function dropHeldCheckout() {
    if (!current.current) return;
    current.current = null;
    initialised.current = false;
    setPhase({ kind: "idle" });
    setNotice(COUPON_CHANGED_AR);
  }

  /**
   * v3 §8 rows 1–2 (owner package 12-11): the code box's code in the page's
   * `coupon=` (checkoutCouponUrl.ts) — an accepted code is written, so a
   * refresh previews it again (the server checks it again); a removed or used
   * one is taken out, so a refresh never brings it back. router.replace: the
   * same history entry; the form stays mounted (keyed on item and billing).
   */
  function keepCouponInUrl(code: string | null) {
    const href = checkoutHrefWithCoupon(`${window.location.pathname}${window.location.search}${window.location.hash}`, code);
    if (href) router.replace(href, { scroll: false });
  }

  async function onApplyCoupon(typed?: string) {
    const code = (typed ?? couponInput).trim().toUpperCase();
    if (!code || couponChecking || (phase.kind !== "idle" && phase.kind !== "ready")) return;
    setCouponChecking(true);
    setCouponMessage(null);
    setCouponLink(null);
    try {
      const checked = await checkCoupon(code, itemId, billing);
      if (activated.current) return;
      if (checked === "signed-out") {
        router.push(loginHref());
        return;
      }
      if (!checked.ok) {
        setCoupon(null);
        couponCode.current = null;
        setCouponMessage(checked.message);
        setCouponLink(checked.link ?? null);
        setGrantCode(checked.grantCode ? code : null);
        setCouponPricingHref(checked.pricingHref ?? null);
        return;
      }
      setGrantCode(null);
      setCouponPricingHref(null);
      setCoupon(checked.preview);
      // l11 O8: when the founder discount wins, the code is not sent — the
      // charge is the founder discount's, exactly the figures shown
      couponCode.current = checked.preview.founderWins ? null : checked.preview.code;
      // v3 §8.1: a refresh previews it again (only an accepted code is written)
      keepCouponInUrl(checked.preview.code);
      dropHeldCheckout();
    } finally {
      setCouponChecking(false);
    }
  }

  function onRemoveCoupon() {
    if (phase.kind === "starting") return;
    setGrantCode(null);
    setCoupon(null);
    couponCode.current = null;
    setCouponInput("");
    setCouponMessage(null);
    setCouponLink(null);
    // v3 §8.2: out of the address too, so a refresh does not bring it back
    keepCouponInUrl(null);
    dropHeldCheckout();
  }

  /** l18 (LIVE-13): activate a free-plan / points code from the checkout's own box. */
  async function onRedeemGrantCode() {
    // review I3: never while a checkout POST runs (its answer would race the activation)
    if (!grantCode || couponChecking || inFlight.current || activated.current) return;
    setCouponChecking(true);
    redeemInFlight.current = true;
    try {
      const result = await redeemCode(grantCode, itemId, billing);
      if (activated.current) return;
      if (result === "signed-out") {
        router.push(loginHref());
        return;
      }
      if (!result.ok) {
        setCouponMessage(result.message);
        setCouponLink(result.link ?? null);
        return;
      }
      setGrantCode(null);
      setCouponMessage(null);
      // D1 (DRASHRAF99, 2026-12-07): the code granted the item — the checkout
      // ends here. Before, only this green notice appeared and «متابعة الدفع»
      // stayed live: its click made order 7b98d78b and showed the Moyasar form.
      if (result.success) {
        finishActivated(result.success);
        return;
      }
      // points: added to the balance; the item itself is still to be bought
      setRedeemed({ message: result.message, receiptHref: result.receiptHref });
      router.refresh();
    } finally {
      redeemInFlight.current = false;
      setCouponChecking(false);
    }
  }

  const ready = phase.kind === "ready" ? phase.resp : null;

  useEffect(() => {
    if (!ready || initialised.current) return;
    // Once per checkout. No cancel-on-cleanup: under StrictMode the effect
    // runs, is cleaned up and runs again, and the second run sees the guard —
    // a cancelled first run would leave the form never initialised.
    initialised.current = true;

    // The intent to pay with: the one held, or a new checkout when it is near
    // its expiry. Null → on_initiating answers false (no payment now).
    async function initiate(): Promise<CheckoutResponse | null> {
      if (activated.current) return null;
      const held = current.current;
      if (!held) return null;
      if (!intentNeedsRefresh(held.resp, held.at, Date.now())) return held.resp;
      const spent = captchaNow.current;
      const fresh = await startCheckout(itemId, billing, couponCode.current, termsVersion.current, spent.token, seatCount, renewSeatId);
      if (captchaRequired) spent.spend();
      if (activated.current) return null;
      if (fresh === "signed-out") {
        router.push(loginHref());
        return null;
      }
      if (!fresh.ok) {
        // review m2: the item is already his (a free activation elsewhere) — final, with where to go
        if (fresh.entitled) {
          current.current = null;
          initialised.current = false;
          setPhase({ kind: "error", message: fresh.message, audience: false, entitled: true, link: fresh.link ?? null });
          return null;
        }
        setNotice(fresh.audience ? fresh.message : REFRESH_FAILED_AR);
        return null;
      }
      // l18: a refresh never turns into a free activation (the held checkout had money to pay)
      if (!("resp" in fresh)) {
        setNotice(REFRESH_FAILED_AR);
        return null;
      }
      current.current = { resp: fresh.resp, at: Date.now() };
      if (refreshDecision(held.resp, fresh.resp) === "confirm") {
        // Never charge a total the payer has not seen: show it, stop here.
        setPhase({ kind: "ready", resp: fresh.resp });
        moyasar.current?.setAmount?.(fresh.resp.amountHalalas);
        setNotice(TOTAL_CHANGED_AR);
        return null;
      }
      return fresh.resp;
    }

    // The form reported a failure: drop the intent; «متابعة الدفع» makes a new checkout
    // (the server closes this buyer's earlier unpaid orders for the item).
    // l18 (LIVE-14): the refusal's reason, in Arabic, when the report carries one.
    // review I3: a late Moyasar failure never sends an activated checkout back to idle
    function needNewCheckout(reported: unknown) {
      if (activated.current) return;
      current.current = null;
      initialised.current = false;
      setPhase({ kind: "idle" });
      setNotice(failureReason(reported) ? checkoutRefusalNoticeAr(reported) : NEW_CHECKOUT_AR);
    }

    (async () => {
      try {
        const [mod] = await Promise.all([
          import("moyasar-payment-form"),
          import("moyasar-payment-form/dist/moyasar.css"),
        ]);
        if (!document.querySelector(".mysr-form")) return; // left the page meanwhile
        // The package's `import` export is its UMD build: webpack may hand it
        // over as the default export or as the module itself.
        const loaded = mod as unknown as { default?: { init?: unknown }; init?: unknown };
        const Moyasar = (typeof loaded.default?.init === "function" ? loaded.default : loaded) as MoyasarApi;
        if (typeof Moyasar.init !== "function") throw new Error("moyasar-payment-form has no init");
        moyasar.current = Moyasar;
        Moyasar.init(
          moyasarInitConfig(ready, {
            element: ".mysr-form",
            applePayFlag: process.env.NEXT_PUBLIC_APPLE_PAY_ENABLED,
            initiate,
            onNeedsNewCheckout: needNewCheckout,
          }),
        );
      } catch (err) {
        console.error("[checkout] the Moyasar form could not be loaded:", err instanceof Error ? err.message : "unknown");
        setNotice(FORM_FAILED_AR);
      }
    })();
  }, [ready, itemId, billing, router, captchaRequired, seatCount, renewSeatId]);

  // Owner 18 Nov: card number, expiry and CVC typed on an Arabic keyboard
  // become Latin digits as they are typed (Moyasar's mask keeps 0-9 only and
  // would drop ٤; its CVC field has no mask and would send ٤٢١). One capture
  // listener on the surface runs before the form's own handlers; see
  // attachLatinDigitsCapture.
  useEffect(() => {
    const el = cardSurface.current;
    if (!ready || !el) return;
    return attachLatinDigitsCapture(el);
  }, [ready]);

  // v3 §8 row 7: the free activation's note is the server's answer for this account, not a blanket «فوراً»
  const freeNote = freeActivationNoteFor(coupon, freeActivationNotes);
  const couponBox = couponsEnabled ? (
    <div className="rounded-2xl border border-zinc-200 bg-white p-4 text-sm dark:border-zinc-700 dark:bg-zinc-900">
      <label htmlFor="nz-coupon" className="block font-semibold text-zinc-800 dark:text-zinc-200">
        كود الخصم
      </label>
      {coupon ? (
        <div className="mt-2 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <span className="font-bold text-[#0B3D2E] dark:text-[#C8A762]" dir="ltr">
              {coupon.code}
            </span>
            {phase.kind !== "starting" ? (
              <button
                type="button"
                onClick={onRemoveCoupon}
                className="text-xs font-semibold text-zinc-600 underline underline-offset-2 dark:text-zinc-400"
              >
                {phase.kind === "ready" ? "تغيير الكود أو إزالته" : "إزالة الكود"}
              </button>
            ) : null}
          </div>
          {/* l18 (LIVE-11): beside the open form the figures are the summary's below — the code alone here */}
          {phase.kind === "ready" ? null : (
          <dl className="space-y-1 text-zinc-700 dark:text-zinc-300">
            <div className="flex justify-between gap-4">
              <dt>السعر قبل الخصم</dt>
              <dd>{formatHalalas(coupon.listNet)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt>{coupon.founderWins ? FOUNDER_DISCOUNT_LABEL_AR : "الخصم"}</dt>
              <dd className="font-semibold text-emerald-700 dark:text-emerald-400">− {formatHalalas(coupon.discount)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt>{coupon.vat === 0 ? "المبلغ بعد الخصم" : "المبلغ قبل الضريبة بعد الخصم"}</dt>
              <dd>{formatHalalas(coupon.net)}</dd>
            </div>
          </dl>
          )}
          {coupon.founderWins || coupon.replacesFounder ? (
            <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
              {coupon.founderWins ? FOUNDER_BEATS_COUPON_AR : COUPON_REPLACES_FOUNDER_AR}
            </p>
          ) : null}
          {coupon.vat === 0 || phase.kind === "ready" ? null : (
            <p className="text-xs text-zinc-600 dark:text-zinc-400">تُحسب ضريبة القيمة المضافة على المبلغ بعد الخصم.</p>
          )}
        </div>
      ) : (
        <div className="mt-2 flex gap-2">
          <input
            id="nz-coupon"
            dir="ltr"
            value={couponInput}
            onChange={(e) => {
              setCouponInput(toLatinDigits(e.target.value));
              setGrantCode(null);
            }}
            maxLength={32}
            autoComplete="off"
            disabled={(phase.kind !== "idle" && phase.kind !== "ready") || couponChecking}
            className="min-w-0 flex-1 rounded-xl border border-zinc-300 bg-white px-3 py-2 uppercase text-zinc-900 dark:border-zinc-600 dark:bg-zinc-950 dark:text-zinc-100"
          />
          <button
            type="button"
            onClick={() => onApplyCoupon()}
            disabled={(phase.kind !== "idle" && phase.kind !== "ready") || couponChecking || couponInput.trim() === ""}
            className="shrink-0 rounded-xl border border-[#0B3D2E] px-4 py-2 font-bold text-[#0B3D2E] disabled:opacity-50 dark:border-[#C8A762] dark:text-[#C8A762]"
          >
            {couponChecking ? "جارٍ التحقق…" : "تطبيق"}
          </button>
        </div>
      )}
      {freeNote && phase.kind !== "ready" ? (
        <div className="mt-2 text-xs font-semibold">
          <p className={freeNote.now ? "text-emerald-800 dark:text-emerald-300" : "text-amber-800 dark:text-amber-300"}>{freeNote.text}</p>
          {freeNote.verifyHref ? (
            <Link href={freeNote.verifyHref} className="mt-1 inline-block font-bold text-[#0B3D2E] underline underline-offset-2 dark:text-[#C8A762]">
              إكمال توثيق الرخصة
            </Link>
          ) : null}
        </div>
      ) : null}
      {couponPricingHref ? (
        <Link href={couponPricingHref} className="mt-2 inline-block text-xs font-bold text-[#0B3D2E] underline underline-offset-2 dark:text-[#C8A762]">
          الباقات المناسبة لحسابك
        </Link>
      ) : null}
      {couponMessage ? (
        <p
          className={`mt-2 text-xs font-medium ${grantCode ? "text-zinc-700 dark:text-zinc-300" : "text-red-700 dark:text-red-400"}`}
          role="alert"
        >
          {couponMessage}
        </p>
      ) : null}
      {couponMessage && couponLink ? (
        <Link href={couponLink.href} className="mt-1 inline-block text-xs font-bold text-[#0B3D2E] underline underline-offset-2 dark:text-[#C8A762]">
          {couponLink.label}
        </Link>
      ) : null}
      {grantCode ? (
        <button
          type="button"
          onClick={onRedeemGrantCode}
          disabled={couponChecking || phase.kind === "starting"}
          className="mt-2 inline-flex items-center justify-center rounded-xl bg-[#0B3D2E] px-4 py-2 text-xs font-bold text-white disabled:opacity-60"
        >
          {couponChecking ? "جارٍ التفعيل…" : "تفعيل الكود"}
        </button>
      ) : null}
      {redeemed ? (
        <div className="mt-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300" role="status">
          <p>{redeemed.message}</p>
          {redeemed.receiptHref ? (
            <Link href={redeemed.receiptHref} className="mt-1 inline-block underline underline-offset-2">
              عرض إيصال التفعيل المجاني
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  ) : null;

  // D1: the plain success state — the title, what was activated, the receipt
  // number, «عرض الإيصال» and where to go next. No summary, no form, no button.
  if (phase.kind === "done") {
    const { success } = phase;
    return (
      <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-5 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200" role="status">
        <p className="font-bold leading-7">{success.titleAr}</p>
        {success.lines.map((line) => (
          <p key={line} className="mt-1 text-sm">{line}</p>
        ))}
        {success.receiptNumber ? (
          <p className="mt-1 text-sm">
            رقم الإيصال: <span dir="ltr">{success.receiptNumber}</span>
          </p>
        ) : null}
        <div className="mt-4 flex flex-wrap gap-3">
          {success.receiptHref ? (
            <Link
              href={success.receiptHref}
              className="inline-flex items-center justify-center rounded-xl border border-[#0B3D2E] px-5 py-2.5 text-sm font-bold text-[#0B3D2E] dark:border-[#C8A762] dark:text-[#C8A762]"
            >
              {ACTIVATION_RECEIPT_LINK_AR}
            </Link>
          ) : null}
          <Link
            href={success.destination.href}
            className="inline-flex items-center justify-center rounded-xl bg-[#0B3D2E] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#0E4D3A]"
          >
            {success.destination.labelAr}
          </Link>
        </div>
      </div>
    );
  }

  // review m1: the page's held-plan refusal — after the success card, before anything that pays
  if (refusedAr) {
    return (
      <div className="rounded-2xl border border-red-300 bg-red-50 p-5 text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200" role="alert">
        <p className="font-bold leading-7">{refusedAr}</p>
        <div className="mt-4">
          <Link
            href="/pricing"
            className="inline-flex items-center justify-center rounded-xl border border-[#0B3D2E] px-5 py-2.5 text-sm font-bold text-[#0B3D2E] dark:border-[#C8A762] dark:text-[#C8A762]"
          >
            العودة إلى الباقات
          </Link>
        </div>
      </div>
    );
  }

  if (phase.kind === "error") {
    const entitledTo = phase.entitled ? activationDestination(itemId) : null;
    return (
      <div className="rounded-2xl border border-red-300 bg-red-50 p-5 text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200" role="alert">
        <p className="font-bold leading-7">{phase.message}</p>
        <div className="mt-4 flex flex-wrap gap-3">
          {entitledTo ? (
            <Link
              href={entitledTo.href}
              className="inline-flex items-center justify-center rounded-xl bg-[#0B3D2E] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#0E4D3A]"
            >
              {entitledTo.labelAr}
            </Link>
          ) : null}
          {phase.link ? (
            <Link
              href={phase.link.href}
              className="inline-flex items-center justify-center rounded-xl border border-[#0B3D2E] px-5 py-2.5 text-sm font-bold text-[#0B3D2E] dark:border-[#C8A762] dark:text-[#C8A762]"
            >
              {phase.link.label}
            </Link>
          ) : null}
          {phase.pricingHref ? (
            <Link
              href={phase.pricingHref}
              className="inline-flex items-center justify-center rounded-xl bg-[#0B3D2E] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#0E4D3A]"
            >
              الباقات المناسبة لحسابك
            </Link>
          ) : null}
          {phase.verifyHref ? (
            <Link
              href={phase.verifyHref}
              className="inline-flex items-center justify-center rounded-xl bg-[#0B3D2E] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#0E4D3A]"
            >
              إكمال توثيق الرخصة
            </Link>
          ) : null}
          {phase.audience || phase.entitled ? (
            phase.audience ? (
              <Link
                href="/pricing"
                className="inline-flex items-center justify-center rounded-xl bg-[#0B3D2E] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#0E4D3A]"
              >
                العودة إلى الباقات
              </Link>
            ) : null
          ) : (
            <button
              type="button"
              onClick={() => setPhase({ kind: "idle" })}
              className="inline-flex items-center justify-center rounded-xl bg-[#0B3D2E] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#0E4D3A]"
            >
              حاول مرة أخرى
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="space-y-4">
        {couponBox}
        {notice ? (
          <p className={NOTICE_CLASS} role="alert">
            {notice}
          </p>
        ) : null}
        {needsTerms ? (
          <div className="rounded-2xl border border-zinc-200 bg-white p-4 text-sm leading-7 text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">
            <label htmlFor="nz-founder-terms" className="flex cursor-pointer items-start gap-3 font-semibold">
              <input
                id="nz-founder-terms"
                type="checkbox"
                checked={termsAccepted}
                onChange={(e) => onTermsChange(e.target.checked)}
                disabled={phase.kind === "starting"}
                className="mt-1.5 h-4 w-4 shrink-0 accent-[#0B3D2E] dark:accent-[#C8A762]"
              />
              <span>{FOUNDER_CONSENT_LABEL_AR}</span>
            </label>
            <a
              href={FOUNDER_TERMS_HREF}
              target="_blank"
              rel="noopener noreferrer"
              className="ms-7 inline-block text-xs font-bold text-[#0B3D2E] underline underline-offset-2 dark:text-[#C8A762]"
            >
              اقرأ شروط باقة المحامي المؤسس (تُفتح في نافذة جديدة)
            </a>
          </div>
        ) : null}
        {captchaRequired ? <TurnstileWidget control={captcha} isAr /> : null}
        <button
          type="button"
          onClick={onStart}
          disabled={phase.kind === "starting" || couponChecking || (needsTerms && !termsAccepted) || !captchaReady}
          className="inline-flex w-full items-center justify-center rounded-xl bg-[#0B3D2E] px-6 py-3.5 text-sm font-bold text-white transition-colors hover:bg-[#0E4D3A] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {phase.kind === "starting" ? "جارٍ تجهيز الدفع…" : coupon?.freeActivation ? FREE_ACTIVATION_BUTTON_AR : "متابعة الدفع"}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* l18 (LIVE-11): the code box stays visible while the payment form is open */}
      {couponBox}
      <dl className="divide-y divide-zinc-200 rounded-2xl border border-zinc-200 bg-white text-sm dark:divide-zinc-700 dark:border-zinc-700 dark:bg-zinc-900">
        {ready.quote.discount && ready.quote.listNet !== undefined ? (
          <>
            <div className="flex items-center justify-between gap-4 px-5 py-3">
              <dt className="text-zinc-600 dark:text-zinc-400">السعر قبل الخصم</dt>
              <dd className="font-semibold text-zinc-900 dark:text-zinc-100">{formatHalalas(ready.quote.listNet)}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 px-5 py-3">
              <dt className="text-zinc-600 dark:text-zinc-400">
                الخصم (<span dir="ltr">{ready.quote.couponCode}</span>)
              </dt>
              <dd className="font-semibold text-emerald-700 dark:text-emerald-400">− {formatHalalas(ready.quote.discount)}</dd>
            </div>
          </>
        ) : null}
        {/* l6-pay (F12 / Q511): the server's founder discount and upgrade credit, as it computed them. */}
        {(ready.quote.founderDiscount || ready.quote.annualDiscount || ready.quote.prorationCredit) && ready.quote.listNet !== undefined ? (
          <div className="flex items-center justify-between gap-4 px-5 py-3">
            <dt className="text-zinc-600 dark:text-zinc-400">السعر قبل الخصم</dt>
            <dd className="font-semibold text-zinc-900 dark:text-zinc-100">{formatHalalas(ready.quote.listNet)}</dd>
          </div>
        ) : null}
        {ready.quote.founderDiscount ? (
          <div className="flex items-center justify-between gap-4 px-5 py-3">
            <dt className="text-zinc-600 dark:text-zinc-400">{FOUNDER_DISCOUNT_LABEL_AR}</dt>
            <dd className="font-semibold text-emerald-700 dark:text-emerald-400">− {formatHalalas(ready.quote.founderDiscount)}</dd>
          </div>
        ) : null}
        {/* Owner v9 (16 Dec 2026, decision 12): the yearly subscriber's percent off a point pack. */}
        {ready.quote.annualDiscount ? (
          <div className="flex items-center justify-between gap-4 px-5 py-3">
            <dt className="text-zinc-600 dark:text-zinc-400">{ANNUAL_TOPUP_DISCOUNT_LABEL_AR}</dt>
            <dd className="font-semibold text-emerald-700 dark:text-emerald-400">− {formatHalalas(ready.quote.annualDiscount)}</dd>
          </div>
        ) : null}
        {ready.quote.prorationCredit ? (
          <div className="flex items-center justify-between gap-4 px-5 py-3">
            <dt className="text-zinc-600 dark:text-zinc-400">يُخصم المتبقي من باقتك الحالية</dt>
            <dd className="font-semibold text-emerald-700 dark:text-emerald-400">− {formatHalalas(ready.quote.prorationCredit)}</dd>
          </div>
        ) : null}
        {/* Owner ٣٠٣: while a launch price runs, the server's quote names the listed price too. */}
        {ready.quote.launchListNet !== undefined ? (
          <div className="flex items-center justify-between gap-4 px-5 py-3">
            <dt className="text-zinc-600 dark:text-zinc-400">السعر الأصلي (قبل سعر التدشين)</dt>
            <dd className="font-semibold text-zinc-500 line-through dark:text-zinc-400">{formatHalalas(ready.quote.launchListNet)}</dd>
          </div>
        ) : null}
        {/* l12 (owner Q88a): the points the server froze in this order — what the wallet gets. */}
        {typeof ready.quote.topupPoints === "number" ? (
          <div className="flex items-center justify-between gap-4 px-5 py-3">
            <dt className="text-zinc-600 dark:text-zinc-400">النقاط التي تُضاف إلى رصيدك</dt>
            <dd className="font-semibold text-zinc-900 dark:text-zinc-100">
              {ready.quote.topupPoints.toLocaleString("ar-SA")} نقطة
              {ready.quote.bonusPoints ? ` (منها ${ready.quote.bonusPoints.toLocaleString("ar-SA")} نقطة مكافأة)` : ""}
            </dd>
          </div>
        ) : null}
        {/* l16 (A-01): a quote with no VAT (no VAT number saved yet) has no VAT rows at all */}
        {ready.quote.vat > 0 ? (
          <>
            <div className="flex items-center justify-between gap-4 px-5 py-3">
              <dt className="text-zinc-600 dark:text-zinc-400">المبلغ قبل الضريبة</dt>
              <dd className="font-semibold text-zinc-900 dark:text-zinc-100">{formatHalalas(ready.quote.net)}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 px-5 py-3">
              <dt className="text-zinc-600 dark:text-zinc-400">ضريبة القيمة المضافة (١٥٪)</dt>
              <dd className="font-semibold text-zinc-900 dark:text-zinc-100">{formatHalalas(ready.quote.vat)}</dd>
            </div>
          </>
        ) : null}
        <div className="flex items-center justify-between gap-4 px-5 py-3">
          <dt className="font-bold text-zinc-900 dark:text-zinc-100">الإجمالي المستحق</dt>
          <dd className="text-base font-extrabold text-[#0B3D2E] dark:text-[#C8A762]">{formatHalalas(ready.quote.total)}</dd>
        </div>
      </dl>
      {/* l18 (LIVE-15): the VAT sentence is said once, beside the price on the page above — not again here. */}

      {notice ? (
        <p className={NOTICE_CLASS} role="alert">
          {notice}
        </p>
      ) : null}

      {/* The Moyasar form renders into this element and keeps its own light
          styling (black field text), so it sits on an always-light surface in
          both themes: white, dark text, color-scheme light, and the scoped
          .nz-moyasar-surface rules in globals.css that undo the site-wide
          dark input colours inside it. Only this area — the summary above
          follows the theme. */}
      <div
        ref={cardSurface}
        data-light-surface
        className="nz-moyasar-surface rounded-2xl bg-white p-4 text-zinc-900 shadow-sm ring-1 ring-zinc-200 [color-scheme:light] dark:ring-zinc-700"
        style={{ colorScheme: "light" }}
      >
        <div className="mysr-form" />
      </div>

      {/* S6b: a fresh token for the near-expiry refresh (a new checkout POST). */}
      {captchaRequired ? <TurnstileWidget control={captcha} isAr /> : null}
    </div>
  );
}
