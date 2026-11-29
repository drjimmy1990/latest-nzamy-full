/**
 * homeRedirect.ts — when the home page sends a signed-in visitor on to his
 * dashboard (HomeRedirectGuard), and when it does not.
 *
 * Typing the address, a bookmark or a search result: a signed-in visitor is
 * taken to his dashboard, as before. A click on the navbar's logo or its
 * «الرئيسية» link: he asked for the home page itself, so it stays. That
 * click used to say so in the address (`/?noredirect=true`, a second address
 * for the same page); it now marks this tab (sessionStorage) and links to `/`.
 * The old `?noredirect=true` / `?public=true` addresses keep working.
 *
 * The mark is read ONCE per page view and removed (`takePublicHomeMark`), so
 * a later visit to `/` in the same tab redirects again. The guard's effect
 * runs twice — while the session loads, then when it resolves — so it keeps
 * the answer of the first read (a ref), never reads again.
 *
 * Pure apart from the Storage it is handed, so `node --test` loads it.
 */

export const PUBLIC_HOME_MARK_KEY = "nzamy_home_public";

/** The paths that are the home page (the logo's and «الرئيسية»'s href). */
export function isHomeHref(href: string): boolean {
  return href === "/" || href.startsWith("/?") || href.startsWith("/#");
}

/** Minimal Storage shape, so tests can pass a Map-backed fake. */
export interface MarkStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Called on a click on a home link: the next home view in this tab stays public. */
export function markPublicHomeVisit(storage: MarkStorage | null | undefined): void {
  try {
    storage?.setItem(PUBLIC_HOME_MARK_KEY, "1");
  } catch {
    /* private mode / blocked storage: the visit may redirect, as without a mark */
  }
}

/** Reads the mark and removes it (one page view). false when none or unreadable. */
export function takePublicHomeMark(storage: MarkStorage | null | undefined): boolean {
  if (!storage) return false;
  try {
    const marked = storage.getItem(PUBLIC_HOME_MARK_KEY) === "1";
    if (marked) storage.removeItem(PUBLIC_HOME_MARK_KEY);
    return marked;
  } catch {
    return false;
  }
}

/** The old addresses that ask for the public home page. */
export function searchAsksPublicHome(search: string): boolean {
  const params = new URLSearchParams(search);
  return params.get("noredirect") === "true" || params.get("public") === "true";
}

/**
 * Does the home page send this visitor on? Only a resolved, signed-in session
 * with a type, and only when this page view did not ask for the home page.
 */
export function shouldRedirectHome(input: {
  isLoggedIn: boolean;
  userType: string | null | undefined;
  askedPublic: boolean;
}): boolean {
  return !input.askedPublic && input.isLoggedIn && !!input.userType;
}
