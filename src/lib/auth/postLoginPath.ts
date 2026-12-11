/**
 * Where /login sends someone after a successful sign-in when the URL carries
 * `?next=` (e.g. /laws/subscribe sends a guest to
 * `/login?next=/laws/subscribe?plan=lib-q1`).
 *
 * The value goes through safeLocalPath (same-origin only, no control
 * characters or backslashes). Pages of the sign-in flow itself are refused:
 * /login would loop through the page's own "already signed in" redirect, and
 * /register, /auth and /onboarding are not places to land after signing in
 * (the proxy sends an unfinished account to /onboarding on its own).
 *
 * Relative `.ts` import, no `@/`: `node --test` loads this file
 * (postLoginPath.test.ts).
 */
import { safeLocalPath } from "./safeLocalPath.ts";

const SIGN_IN_FLOW = ["/login", "/register", "/auth", "/onboarding"];

/**
 * L-26 (owner package 12-10): under /register but not a sign-up page — the
 * licence verify page of a signed-in lawyer (LICENCE_VERIFY_PATH in
 * src/lib/lawyerSignup/afterVerify.ts). Its «تسجيل الدخول» link sends
 * /login?next=/register/provider/verify?next=…; refused, the lawyer landed on
 * his dashboard and lost the page and its `next` (/laws-offer). Exact path
 * only; the proxy does not send a signed-in visitor away from it.
 */
const AFTER_SIGN_IN_PAGES = ["/register/provider/verify"];

export function postLoginPath(next: string | null | undefined, fallback: string): string {
  const path = safeLocalPath(next, "");
  if (!path) return fallback;
  if (AFTER_SIGN_IN_PAGES.includes(path.split(/[?#]/)[0])) return path;
  const pathname = path.split(/[?#]/)[0].toLowerCase();
  if (SIGN_IN_FLOW.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return fallback;
  return path;
}

/**
 * The `?from=` the proxy writes when it sends an anonymous visitor of a
 * protected page to /login: the path AND its query (l24, owner ١٦). It used
 * to be the path alone, so a link such as /dashboard/lawyer/cases/<id>?tab=graph
 * opened in a browser with no live session came back to the case's overview,
 * not its map. postLoginPath still vets the value on the way back; the hash
 * never reaches the server.
 */
export function signInReturnPath(pathname: string, search: string | null | undefined): string {
  if (!search || search === "?") return pathname;
  return `${pathname}${search.startsWith("?") ? search : `?${search}`}`;
}
