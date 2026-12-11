/**
 * signupNext.ts — the visitor's choice across sign-in, sign-up and the
 * WhatsApp code (owner 11-Dec: «يُحفظ العرض والمنتج والمدة والكود طوال
 * التسجيل والدخول والتوثيق، ثم يعود لإكمال نفس الاختيار»).
 *
 * The choice is one local path, `next` — usually the checkout a guest was
 * sent away from (`/checkout?item=…&billing=…&coupon=…`, see
 * src/app/checkout/page.tsx), else /laws/subscribe?plan=…, /laws-offer….
 * It used to be dropped at the first hop: /login's «إنشاء حساب» was a bare
 * /register, the chooser's cards bare forms, and /register/client never read
 * it. Every hop now carries it, and every hop reads it through carriedNext:
 *
 *   - postLoginPath: a path on this site (safeLocalPath — no other origin, no
 *     control character or backslash) and not a sign-in / sign-up page;
 *   - and not /verify-phone, which is the code page itself.
 *
 * The form is picked only when the price book decides it alone
 * (signupFormForNext): a checkout of an item sold to exactly one account type.
 * Anything else carries `next` and lets the visitor choose. Only the type is
 * added, never `plan` / `billing`: `next` stays the one source of the choice.
 *
 * Pure, relative `.ts` imports only: `node --test` loads it
 * (signupNext.test.ts) and client pages import it.
 */
import { postLoginPath } from "./postLoginPath.ts";
import { bookEntry } from "../pricing/priceBook.ts";
import { pendingPlanHref } from "../pricing/signupPlan.ts";
import { LIBRARY_TRIAL_COUPON } from "../campaigns/libraryTrialOffer.ts";

const BASE = "https://same-origin.invalid";
const VERIFY_PHONE_PATH = "/verify-phone";

/** A `next` worth carrying to the next hop, or null. */
export function carriedNext(raw: string | null | undefined): string | null {
  const path = postLoginPath(raw, "");
  if (!path) return null;
  const pathname = path.split(/[?#]/)[0].toLowerCase();
  if (pathname === VERIFY_PHONE_PATH || pathname.startsWith(`${VERIFY_PHONE_PATH}/`)) return null;
  return path;
}

/** `?next=` of a query string (or the proxy's `?from=`; next wins), vetted. */
export function nextFromSearch(search: string | null | undefined): string | null {
  if (!search) return null;
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return null;
  }
  return carriedNext(params.get("next") ?? params.get("from"));
}

/** `href` with `next` added once, encoded; unchanged when there is none. */
export function withNext(href: string, next: string | null): string {
  if (!next) return href;
  return `${href}${href.includes("?") ? "&" : "?"}next=${encodeURIComponent(next)}`;
}

export type SignupForm =
  | { form: "client"; type: "individual" | "company" | "micro" | "government" | "ngo" }
  | { form: "provider"; type: "lawyer" | "firm" };

/** profiles.user_type → the card of a sign-up form. `provider` has four cards: none. */
const FORM_BY_BUYER: Readonly<Record<string, SignupForm>> = Object.freeze({
  individual: { form: "client", type: "individual" },
  corporate: { form: "client", type: "company" },
  micro: { form: "client", type: "micro" },
  government: { form: "client", type: "government" },
  ngo: { form: "client", type: "ngo" },
  lawyer: { form: "provider", type: "lawyer" },
  firm: { form: "provider", type: "firm" },
});

/**
 * The sign-up form (and card) a `next` belongs to, or null. Only a /checkout
 * whose item the price book sells to exactly one account type decides it
 * (lawyer-pro → the lawyer card, firm-basic → the firm card, ind-ai → the
 * individual card). Several buyers (the library, consultant-independent, the
 * professional top-ups), an unknown item or any other page: null — except
 * the LAWYER30 link (owner 11-Dec: «رابط حملة مثل LAWYER30 … تحديد نوع الحساب
 * تلقائياً»): the lawyers' library month, whose checkout gate admits a
 * practising lawyer only, names the lawyer card the item (lib-m1) alone does not.
 */
export function signupFormForNext(next: string | null | undefined): SignupForm | null {
  if (!next) return null;
  let url: URL;
  try {
    url = new URL(next, BASE);
  } catch {
    return null;
  }
  if (url.origin !== BASE || url.pathname.toLowerCase().replace(/\/$/, "") !== "/checkout") return null;
  const item = url.searchParams.get("item");
  const entry = item ? bookEntry(item) : undefined;
  if (!entry) return null;
  if (entry.buyers !== "any" && entry.buyers.length === 1) {
    return Object.hasOwn(FORM_BY_BUYER, entry.buyers[0]) ? FORM_BY_BUYER[entry.buyers[0]] : null;
  }
  const coupon = (url.searchParams.get("coupon") ?? "").trim().toUpperCase();
  if (coupon === LIBRARY_TRIAL_COUPON && (entry.buyers === "any" || entry.buyers.includes("lawyer"))) return FORM_BY_BUYER.lawyer;
  return null;
}

/** /login's «إنشاء حساب»: the decided form (with its card), else the chooser — next on both. */
export function signupHrefForNext(next: string | null): string {
  const form = signupFormForNext(next);
  return withNext(form ? `/register/${form.form}?type=${form.type}` : "/register", next);
}

/** The chooser's two cards: next on both, the card's type on the decided one. */
export function chooserHrefs(next: string | null): { client: string; provider: string } {
  const form = signupFormForNext(next);
  return {
    client: withNext(form?.form === "client" ? `/register/client?type=${form.type}` : "/register/client", next),
    provider: withNext(form?.form === "provider" ? `/register/provider?type=${form.type}` : "/register/provider", next),
  };
}

/**
 * A sign-up form opened from /pricing names a plan (`?plan=` / `?billing=`),
 * not a next. Its «سجّل دخولك» link (a visitor who already has an account)
 * used to lose it: the plan's checkout is that link's next. pendingPlanHref
 * with the gateway taken as on — the checkout page itself says when payment
 * is off. null for the free card, an unknown id, or no plan.
 */
export function nextForPlan(plan: string | null | undefined, billing: string | null | undefined): string | null {
  const id = typeof plan === "string" ? plan.trim() : "";
  if (!id) return null;
  const href = pendingPlanHref({ plan: id, billing: billing ?? null }, true);
  return href && href.startsWith("/checkout?") ? href : null;
}

/** A sign-up page's «سجّل دخولك». */
export function signInHrefForNext(next: string | null): string {
  return withNext("/login", next);
}

/** Where a new account goes for its WhatsApp code; /verify-phone sends next on (safePhoneNext). */
export function verifyPhoneHrefForNext(next: string | null): string {
  return withNext(VERIFY_PHONE_PATH, next);
}
