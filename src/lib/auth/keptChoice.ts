/**
 * keptChoice.ts — the visitor's choice (`next`, see signupNext.ts) kept in
 * localStorage, for when the journey is interrupted (owner 11-Dec: «اختبار
 * المسار كاملًا … بما يشمل التوثيق والانقطاع وإعادة المحاولة»).
 *
 * `next` rides in the URL from hop to hop; that is enough while the tab stays
 * open. It is lost when the tab is closed before the WhatsApp code, or when
 * the e-mail confirmation opens in another tab (sessionStorage — pendingPlan —
 * is per tab). So the sign-up pages also keep it here, and /login (a sign-in
 * whose URL names no next) and /verify-phone (likewise) pick it up, once.
 *
 * Best-effort, like pendingPlan.ts: no storage or a storage that throws keeps
 * and reads nothing. A value is vetted on the way in and again on the way out
 * (carriedNext: this site only, never a sign-in page; and a CHOICE — a
 * checkout, the lawyers' offer or a library plan, CHOICE_PATHS — not any page
 * a sign-in returns to), and expires after KEPT_CHOICE_TTL_MS.
 *
 * Relative `.ts` imports only: `node --test` loads it (keptChoice.test.ts).
 */
import { carriedNext } from "./signupNext.ts";

export const KEPT_CHOICE_KEY = "nzamy.keptChoice";

/** A day: an e-mail confirmation, or a return the same day after closing the tab. */
export const KEPT_CHOICE_TTL_MS = 24 * 60 * 60 * 1000;

/** /login's line while a kept choice waits (the sign-in lands on it). */
export const KEPT_CHOICE_NOTICE_AR = "لديك اختيار لم يكتمل، وسنكمله بعد تسجيل الدخول.";
export const KEPT_CHOICE_NOTICE_EN = "You have an unfinished choice; we will continue it after you sign in.";
export const KEPT_CHOICE_FORGET_AR = "تجاهله";
export const KEPT_CHOICE_FORGET_EN = "Dismiss";

/**
 * The pages a choice is made on or finished at (owner 11-Dec 01 §2: item,
 * billing, code, offer). A sign-in back to the dashboard or Settings is not a
 * choice: it still rides in the URL, but is not kept across an interruption.
 * L-31 owner update (11 Dec): /redeem too — a code given at sign-up with no
 * plan, resolved once the account exists (src/app/redeem/page.tsx).
 */
const CHOICE_PATHS: ReadonlySet<string> = new Set(["/checkout", "/laws-offer", "/laws/subscribe", "/redeem"]);

/** carriedNext, and only when it opens one of CHOICE_PATHS. */
function choiceNext(next: string | null | undefined): string | null {
  const path = carriedNext(next);
  if (!path) return null;
  const pathname = (path.split(/[?#]/, 1)[0] ?? "").replace(/\/+$/, "").toLowerCase();
  return CHOICE_PATHS.has(pathname) ? path : null;
}

/** The slice of the Web Storage API used here. */
export interface ChoiceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** This browser's localStorage, or null when there is none or it cannot be reached. */
export function localStorageOrNull(): ChoiceStorage | null {
  try {
    return (globalThis as { localStorage?: ChoiceStorage }).localStorage ?? null;
  } catch {
    return null;
  }
}

/** Keeps `next` when it is worth carrying. Returns whether it was kept. */
export function keepChoice(storage: ChoiceStorage | null | undefined, next: string | null | undefined, now: number = Date.now()): boolean {
  const path = choiceNext(next);
  if (!storage || !path) return false;
  try {
    storage.setItem(KEPT_CHOICE_KEY, JSON.stringify({ next: path, at: now }));
    return true;
  } catch {
    return false;
  }
}

/** The kept `next`, or null (none, malformed, foreign, expired). */
export function readKeptChoice(storage: ChoiceStorage | null | undefined, now: number = Date.now()): string | null {
  if (!storage) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(KEPT_CHOICE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const { next, at } = parsed as { next?: unknown; at?: unknown };
  if (typeof next !== "string" || typeof at !== "number" || !Number.isFinite(at)) return null;
  if (now < at || now - at > KEPT_CHOICE_TTL_MS) return null;
  return choiceNext(next);
}

export function forgetKeptChoice(storage: ChoiceStorage | null | undefined): void {
  try {
    storage?.removeItem(KEPT_CHOICE_KEY);
  } catch {
    // A value that cannot be removed cannot be read back either.
  }
}

/** Forgets the kept choice once the visitor is sent to that very path (and only then). */
export function forgetKeptChoiceAt(storage: ChoiceStorage | null | undefined, landedOn: string | null | undefined): void {
  if (landedOn && readKeptChoice(storage) === landedOn) forgetKeptChoice(storage);
}
