/**
 * A redirect from a route handler with a RELATIVE Location.
 *
 * Behind nginx, a route handler's req.url is built from the server's own
 * hostname and port, not from the address the browser used, so
 * `NextResponse.redirect(new URL(path, req.url))` sent people to
 * localhost:3055 (owner package v3, 11-Dec). A relative Location is resolved
 * by the browser against the address it actually used (RFC 9110 §10.2.2).
 *
 * Only a site path is accepted: one leading "/" not followed by "/" or "\".
 * Anything else (an absolute or protocol-relative address, an empty string)
 * goes to the home page, so this can never become an open redirect.
 */
export function relativeRedirect(path: string, status: 302 | 303 | 307 | 308 = 307): Response {
  const safe = /^\/(?![/\\])/.test(path) ? path : "/";
  return new Response(null, { status, headers: { Location: safe } });
}
