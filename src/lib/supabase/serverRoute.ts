/**
 * serverRoute.ts — the server's own Supabase calls stay on the host.
 *
 * The app and Supabase run on the same server: nginx serves the public
 * Supabase host by proxying it to the gateway on 127.0.0.1:8000. Without this
 * file every server-side call (the session check in the proxy on each page,
 * every query, every storage signing) still leaves the box: out to
 * Cloudflare, back in through nginx, about 110–160 ms a call instead of
 * about 4 ms. A dropped Cloudflare connection also failed long calls
 * ("fetch failed" / "terminated", the graph watchdog's outage until
 * 2026-12-05).
 *
 * SUPABASE_INTERNAL_URL (server-only, e.g. http://127.0.0.1:8000) turns it on.
 * Unset, nothing changes: supabaseServerOptions() adds nothing to a
 * client's options, and supabaseServerUrl() is the public URL.
 *
 * WHAT STAYS PUBLIC, BY DESIGN:
 *   * The clients keep the PUBLIC URL as their own. Only the requests travel
 *     the short way. So every URL handed to a browser or to n8n (signed and
 *     public storage links, OAuth links) keeps the public host. The auth
 *     cookie's name, which supabase-js takes from the client URL's host
 *     (sb-<first label>-auth-token), is unchanged, and so is every session.
 *   * The captcha-checked auth calls (sign-up, password sign-in, recovery,
 *     OTP, magic link, SSO) keep the public route. GoTrue sends the
 *     caller's address to Cloudflare's Turnstile check. Through Cloudflare
 *     that is the server's public address, as today; locally it would be a
 *     private one. These calls are rare, so the old route costs nothing.
 *
 * Pure, no "server-only": node --test loads it, and it holds no secret.
 */

type RouteEnv = {
  NEXT_PUBLIC_SUPABASE_URL?: string;
  SUPABASE_INTERNAL_URL?: string;
};

// The public URL as the build inlined it (the one every client is created
// with). The internal one is read at run time, so it takes effect on a
// restart, with no rebuild.
function currentEnv(): RouteEnv {
  return {
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_INTERNAL_URL: process.env.SUPABASE_INTERNAL_URL,
  };
}

function publicOrigin(env: RouteEnv): string | null {
  const raw = (env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

/**
 * The host's own gateway, or null: unset, not an http(s) origin (a path, a
 * query or credentials would be wrong here), the public origin itself, or no
 * public URL to route away from.
 */
export function supabaseInternalOrigin(env: RouteEnv = currentEnv()): string | null {
  const raw = (env.SUPABASE_INTERNAL_URL ?? "").trim();
  if (!raw) return null;
  const pub = publicOrigin(env);
  if (!pub) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (u.username || u.password) return null;
  if ((u.pathname !== "/" && u.pathname !== "") || u.search || u.hash) return null;
  if (u.origin === pub) return null;
  return u.origin;
}

// GoTrue's captcha-checked endpoints (with grant_type for /token).
const CAPTCHA_PATHS = new Set([
  "/auth/v1/signup",
  "/auth/v1/recover",
  "/auth/v1/resend",
  "/auth/v1/otp",
  "/auth/v1/magiclink",
  "/auth/v1/sso",
]);
const CAPTCHA_TOKEN_GRANTS = new Set(["password", "id_token"]);

function keepsPublicRoute(u: URL): boolean {
  const path = u.pathname.replace(/\/+$/, "");
  if (CAPTCHA_PATHS.has(path)) return true;
  return path === "/auth/v1/token" && CAPTCHA_TOKEN_GRANTS.has(u.searchParams.get("grant_type") ?? "");
}

/**
 * The address to send a request to: the same path and query on the internal
 * origin when it is for exactly the public Supabase origin (and is not a
 * captcha-checked auth call); anything else exactly as given.
 */
export function routeSupabaseUrl(url: string, env: RouteEnv = currentEnv()): string {
  const internal = supabaseInternalOrigin(env);
  if (!internal) return url;
  const pub = publicOrigin(env) as string;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  if (u.origin !== pub || keepsPublicRoute(u)) return url;
  // the caller's own spelling of path and query when it can be kept
  const rest = url.startsWith(pub) ? url.slice(pub.length) : u.pathname + u.search + u.hash;
  return internal + rest;
}

/**
 * The base URL for a server-side REST / RPC call built by hand: the internal
 * origin when set, else the public URL (trailing slashes dropped). Undefined
 * when the public URL is unset, so "not configured" stays "not configured".
 * NEVER for a link a browser or n8n opens.
 */
export function supabaseServerUrl(env: RouteEnv = currentEnv()): string | undefined {
  const pub = (env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
  if (!pub) return undefined;
  return supabaseInternalOrigin(env) ?? pub;
}

const globalFetch: typeof fetch = (input, init) => globalThis.fetch(input, init);

/** A fetch that sends each Supabase request on the route above. */
export function supabaseServerFetch(env: RouteEnv = currentEnv(), base: typeof fetch = globalFetch): typeof fetch {
  return (input, init) => {
    if (typeof input === "string") return base(routeSupabaseUrl(input, env), init);
    if (input instanceof URL) return base(routeSupabaseUrl(input.href, env), init);
    if (typeof Request !== "undefined" && input instanceof Request) {
      const to = routeSupabaseUrl(input.url, env);
      return base(to === input.url ? input : new Request(to, input), init);
    }
    return base(input, init);
  };
}

export type SupabaseServerOptions = { global?: { fetch?: typeof fetch; headers?: Record<string, string> } };

/**
 * The part of a server-side client's options that routes it, spread into
 * the options literal: `{ cookies: { … }, ...supabaseServerOptions() }`.
 * (A spread, not a wrapper around the literal, so the literal stays the
 * direct argument of the overloaded createServerClient and its callbacks
 * keep their types.) `headers`: the client's own global headers (server.ts
 * passes a native app's bearer token), kept beside the fetch.
 * Switched off it adds exactly what the clients had: nothing, or
 * `{ global: { headers } }`.
 */
export function supabaseServerOptions(headers?: Record<string, string>, env: RouteEnv = currentEnv()): SupabaseServerOptions {
  const routed = supabaseInternalOrigin(env) ? supabaseServerFetch(env) : undefined;
  if (!routed && !headers) return {};
  return { global: { ...(routed ? { fetch: routed } : {}), ...(headers ? { headers } : {}) } };
}
