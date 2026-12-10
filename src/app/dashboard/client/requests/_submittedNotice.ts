/**
 * _submittedNotice.ts — «تم استلام طلبك» on «طلباتي» (profile audit
 * 2026-12-10, C-15).
 *
 * The request form sends the client here with `?success=1&id=<request id>`
 * once the server has stored the request (requests/new/page.tsx). The list
 * read neither, so the client landed on an unchanged list with no word that
 * the request had arrived.
 *
 * Pure and free of "@/" imports so `node --test` can load it.
 */

/** A request id as this app mints them (REQ-…, a uuid): letters, digits, "-" and "_". */
const REQUEST_ID = /^[A-Za-z0-9_-]{1,100}$/;

/**
 * The id of the request the form just sent, or null. Only with the form's
 * own marker (`success=1`) and an id of the shape above — anything else in
 * the address announces nothing.
 */
export function submittedRequestFrom(search: string): string | null {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return null;
  }
  if (params.get("success") !== "1") return null;
  const id = params.get("id");
  return id && REQUEST_ID.test(id) ? id : null;
}
