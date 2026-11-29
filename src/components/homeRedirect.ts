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
 * Only a plain left click marks (`isPlainPrimaryClick`): Ctrl/Cmd/Shift/Alt
 * or a middle click opens another tab or window and leaves this one where it
 * is, so it sets nothing. Once taken, the mark is also written into this
 * history entry (`withPublicHomeState`, read by `historyAsksPublicHome`), so a
 * reload or Back/Forward to the same entry keeps the home page — as the old
 * `?noredirect=true` address did. A new visit to `/` is a new entry, without it.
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

/** The click fields that tell a plain left click from a new-tab/window one. */
export interface ClickLike {
  button: number;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** A plain left click: the link opens in this tab (the only click that marks). */
export function isPlainPrimaryClick(e: ClickLike): boolean {
  return e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey;
}

/** The key this module adds to `history.state` (the router keeps its own keys there). */
export const PUBLIC_HOME_HISTORY_KEY = "nzPublicHome";

/** Did this history entry already ask for the home page (a reload, Back/Forward)? */
export function historyAsksPublicHome(state: unknown): boolean {
  return typeof state === "object" && state !== null && (state as Record<string, unknown>)[PUBLIC_HOME_HISTORY_KEY] === 1;
}

/** `history.state` with the home-page answer added; every existing key is kept. */
export function withPublicHomeState(state: unknown): Record<string, unknown> {
  const base = typeof state === "object" && state !== null && !Array.isArray(state) ? (state as Record<string, unknown>) : {};
  return { ...base, [PUBLIC_HOME_HISTORY_KEY]: 1 };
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
