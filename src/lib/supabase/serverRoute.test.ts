/**
 * serverRoute.test.ts — the server's Supabase calls go to the host's own
 * gateway (SUPABASE_INTERNAL_URL) instead of out through Cloudflare and back,
 * while every URL a browser or n8n sees stays the public one.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/supabase/serverRoute.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  routeSupabaseUrl,
  supabaseInternalOrigin,
  supabaseServerFetch,
  supabaseServerOptions,
  supabaseServerUrl,
} from "./serverRoute.ts";

const PUBLIC = "https://auth.example.sa";
const ON = { NEXT_PUBLIC_SUPABASE_URL: PUBLIC, SUPABASE_INTERNAL_URL: "http://127.0.0.1:8000" };
const OFF = { NEXT_PUBLIC_SUPABASE_URL: PUBLIC };

test("the internal origin: an http(s) origin only, never a path, never the public one", () => {
  assert.equal(supabaseInternalOrigin(OFF), null);
  assert.equal(supabaseInternalOrigin({ ...OFF, SUPABASE_INTERNAL_URL: "" }), null);
  assert.equal(supabaseInternalOrigin({ ...OFF, SUPABASE_INTERNAL_URL: "  " }), null);
  assert.equal(supabaseInternalOrigin(ON), "http://127.0.0.1:8000");
  assert.equal(supabaseInternalOrigin({ ...OFF, SUPABASE_INTERNAL_URL: " http://127.0.0.1:8000/ " }), "http://127.0.0.1:8000");
  assert.equal(supabaseInternalOrigin({ ...OFF, SUPABASE_INTERNAL_URL: "http://127.0.0.1:8000/rest/v1" }), null, "a path would double up");
  assert.equal(supabaseInternalOrigin({ ...OFF, SUPABASE_INTERNAL_URL: "http://127.0.0.1:8000?x=1" }), null);
  assert.equal(supabaseInternalOrigin({ ...OFF, SUPABASE_INTERNAL_URL: "ftp://127.0.0.1:8000" }), null);
  assert.equal(supabaseInternalOrigin({ ...OFF, SUPABASE_INTERNAL_URL: "127.0.0.1:8000" }), null);
  assert.equal(supabaseInternalOrigin({ ...OFF, SUPABASE_INTERNAL_URL: "http://user:pw@127.0.0.1:8000" }), null);
  assert.equal(supabaseInternalOrigin({ ...OFF, SUPABASE_INTERNAL_URL: PUBLIC }), null, "the same origin is no change");
  assert.equal(supabaseInternalOrigin({ SUPABASE_INTERNAL_URL: "http://127.0.0.1:8000" }), null, "no public URL: nothing to route");
});

test("a request for the public origin goes to the internal one, path and query kept", () => {
  for (const path of [
    "/rest/v1/profiles?select=id&id=eq.1",
    "/rest/v1/rpc/library_read_quota",
    "/storage/v1/object/sign/documents/a%20b.pdf",
    "/storage/v1/object/documents/x.pdf",
    "/auth/v1/user",
    "/auth/v1/token?grant_type=refresh_token",
    "/auth/v1/token?grant_type=pkce",
    "/auth/v1/logout?scope=local",
    "/auth/v1/admin/users/0000",
    "/auth/v1/factors/abc/verify",
    "/functions/v1/x",
  ]) {
    assert.equal(routeSupabaseUrl(PUBLIC + path, ON), "http://127.0.0.1:8000" + path, path);
  }
});

test("the captcha-checked auth calls keep the public route (GoTrue sends the caller's address to Cloudflare's check)", () => {
  for (const path of [
    "/auth/v1/token?grant_type=password",
    "/auth/v1/token?grant_type=id_token",
    "/auth/v1/signup",
    "/auth/v1/signup?redirect_to=https%3A%2F%2Fexample.sa",
    "/auth/v1/recover",
    "/auth/v1/resend",
    "/auth/v1/otp",
    "/auth/v1/magiclink",
    "/auth/v1/sso",
  ]) {
    assert.equal(routeSupabaseUrl(PUBLIC + path, ON), PUBLIC + path, path);
  }
});

test("anything that is not exactly the public origin is left alone", () => {
  for (const url of [
    "https://api.moyasar.com/v1/payments",
    "https://auth.example.sa.evil.test/rest/v1/x",
    "http://auth.example.sa/rest/v1/x",
    "https://auth.example.sa:8443/rest/v1/x",
    "not a url",
  ]) {
    assert.equal(routeSupabaseUrl(url, ON), url, url);
  }
  // switched off: nothing changes
  assert.equal(routeSupabaseUrl(PUBLIC + "/rest/v1/x", OFF), PUBLIC + "/rest/v1/x");
});

test("supabaseServerUrl: the base for a server-side REST call — internal when set, else public; never when the public one is unset", () => {
  assert.equal(supabaseServerUrl(OFF), PUBLIC);
  assert.equal(supabaseServerUrl({ NEXT_PUBLIC_SUPABASE_URL: PUBLIC + "/" }), PUBLIC);
  assert.equal(supabaseServerUrl(ON), "http://127.0.0.1:8000");
  assert.equal(supabaseServerUrl({ SUPABASE_INTERNAL_URL: "http://127.0.0.1:8000" }), undefined);
  assert.equal(supabaseServerUrl({}), undefined);
});

test("supabaseServerFetch sends a string, a URL or a Request to the routed address, everything else as given", async () => {
  const seen: Array<{ url: string; method?: string; body?: string; auth?: string | null }> = [];
  const base = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (input instanceof Request) {
      seen.push({ url: input.url, method: input.method, body: await input.text(), auth: input.headers.get("authorization") });
    } else {
      seen.push({ url: String(input), method: init?.method, body: init?.body as string | undefined });
    }
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
  const f = supabaseServerFetch(ON, base);
  await f(PUBLIC + "/rest/v1/a?select=*", { method: "POST", body: "x" });
  await f(new URL(PUBLIC + "/storage/v1/object/b"));
  await f(new Request(PUBLIC + "/rest/v1/rpc/c", { method: "POST", body: "{}", headers: { Authorization: "Bearer k" } }));
  await f("https://api.moyasar.com/v1/p");
  await f(PUBLIC + "/auth/v1/token?grant_type=password", { method: "POST" });
  assert.deepEqual(seen.map((s) => s.url), [
    "http://127.0.0.1:8000/rest/v1/a?select=*",
    "http://127.0.0.1:8000/storage/v1/object/b",
    "http://127.0.0.1:8000/rest/v1/rpc/c",
    "https://api.moyasar.com/v1/p",
    PUBLIC + "/auth/v1/token?grant_type=password",
  ]);
  assert.equal(seen[0].method, "POST");
  assert.equal(seen[0].body, "x");
  assert.deepEqual({ method: seen[2].method, body: seen[2].body, auth: seen[2].auth }, { method: "POST", body: "{}", auth: "Bearer k" });
});

test("supabaseServerOptions: switched off, exactly what the clients spread before; on, a routed fetch beside the headers", async () => {
  assert.deepEqual(supabaseServerOptions(undefined, OFF), {}, "unset, no headers: nothing added");
  assert.deepEqual(supabaseServerOptions({ Authorization: "Bearer t" }, OFF), { global: { headers: { Authorization: "Bearer t" } } },
    "unset, a bearer token: the { global: { headers } } server.ts spread before");
  const on = supabaseServerOptions(undefined, ON);
  assert.deepEqual(Object.keys(on.global ?? {}), ["fetch"]);
  const both = supabaseServerOptions({ Authorization: "Bearer t" }, ON);
  assert.deepEqual(both.global?.headers, { Authorization: "Bearer t" });
  assert.equal(typeof both.global?.fetch, "function");
  // the fetch it carries is the routed one
  const seen: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => { seen.push(String(input)); return new Response("{}"); }) as typeof fetch;
  try {
    await on.global!.fetch!(PUBLIC + "/rest/v1/x");
  } finally {
    globalThis.fetch = real;
  }
  assert.deepEqual(seen, ["http://127.0.0.1:8000/rest/v1/x"]);
});
