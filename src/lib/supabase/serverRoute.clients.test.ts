/**
 * serverRoute.clients.test.ts — the REAL supabase-js and @supabase/ssr
 * clients, made the way the server makes them (public URL + the spread):
 * their calls go to the internal gateway, the captcha-checked sign-in keeps
 * the public route, a signed storage link keeps the public host, and the
 * auth cookie's name (the storage key) is the same switched on or off.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/supabase/serverRoute.clients.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { supabaseServerOptions } from "./serverRoute.ts";

const PUBLIC = "https://auth.example.sa";
const INTERNAL = "http://127.0.0.1:8000";
const ON = { NEXT_PUBLIC_SUPABASE_URL: PUBLIC, SUPABASE_INTERNAL_URL: INTERNAL };
const OFF = { NEXT_PUBLIC_SUPABASE_URL: PUBLIC };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

// A stand-in for the network: records every address, answers each API.
async function withFakeNetwork(run: (seen: string[]) => Promise<void>) {
  const seen: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input);
    seen.push(url);
    const path = new URL(url).pathname;
    if (path.startsWith("/rest/v1/")) return json([]);
    if (path === "/auth/v1/user") {
      return json({ id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" });
    }
    if (path.startsWith("/storage/v1/object/sign/")) return json({ signedURL: "/object/sign/b/x.pdf?token=t" });
    return json({ error: "invalid_grant", error_description: "nope" }, 400);
  }) as typeof fetch;
  try {
    await run(seen);
  } finally {
    globalThis.fetch = real;
  }
}

const noCookies = { getAll: () => [], setAll: () => {} };

test("supabase-js (service/anon clients): REST, auth/user and storage go to the gateway; password sign-in and the signed link stay public", async () => {
  await withFakeNetwork(async (seen) => {
    const c = createClient(PUBLIC, "anon-key", {
      auth: { autoRefreshToken: false, persistSession: false },
      ...supabaseServerOptions(undefined, ON),
    });
    await c.from("t").select();
    await c.auth.getUser("jwt");
    const signed = await c.storage.from("b").createSignedUrl("x.pdf", 60);
    await c.auth.signInWithPassword({ email: "a@example.test", password: "x", options: { captchaToken: "t" } });

    assert.ok(seen.length >= 4, seen.join("\n"));
    const [rest, user, sign, password] = seen;
    assert.ok(rest.startsWith(INTERNAL + "/rest/v1/t"), rest);
    assert.equal(user, INTERNAL + "/auth/v1/user");
    assert.ok(sign.startsWith(INTERNAL + "/storage/v1/object/sign/b/x.pdf"), sign);
    assert.equal(password, PUBLIC + "/auth/v1/token?grant_type=password");
    assert.ok(signed.data?.signedUrl.startsWith(PUBLIC + "/storage/v1/object/sign/b/x.pdf"), signed.data?.signedUrl);
  });
});

test("@supabase/ssr (the cookie client in server.ts and the proxy): the session check goes to the gateway", async () => {
  await withFakeNetwork(async (seen) => {
    const c = createServerClient(PUBLIC, "anon-key", { cookies: noCookies, ...supabaseServerOptions(undefined, ON) });
    const { data } = await c.auth.getUser("jwt");
    assert.equal(data.user?.id, "00000000-0000-0000-0000-000000000001");
    assert.deepEqual(seen, [INTERNAL + "/auth/v1/user"]);
  });
});

test("the bearer header travels with the routed fetch", async () => {
  const auth: Array<string | null> = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    auth.push(new Headers(init?.headers).get("authorization"));
    return json([]);
  }) as typeof fetch;
  try {
    const c = createServerClient(PUBLIC, "anon-key", {
      cookies: noCookies,
      ...supabaseServerOptions({ Authorization: "Bearer native-token" }, ON),
    });
    await c.from("t").select();
  } finally {
    globalThis.fetch = real;
  }
  assert.deepEqual(auth, ["Bearer native-token"]);
});

test("the auth cookie's name is the same switched on and off (taken from the PUBLIC host)", () => {
  const key = (o: object) => (o as { auth: { storageKey: string } }).auth.storageKey;
  const js = (env: typeof ON | typeof OFF) =>
    createClient(PUBLIC, "anon-key", { auth: { autoRefreshToken: false, persistSession: false }, ...supabaseServerOptions(undefined, env) });
  const ssr = (env: typeof ON | typeof OFF) => createServerClient(PUBLIC, "anon-key", { cookies: noCookies, ...supabaseServerOptions(undefined, env) });
  assert.equal(key(js(ON)), "sb-auth-auth-token");
  assert.equal(key(js(OFF)), "sb-auth-auth-token");
  assert.equal(key(ssr(ON)), "sb-auth-auth-token");
  assert.equal(key(ssr(OFF)), "sb-auth-auth-token");
});
