/**
 * api.test.ts — the outreach page's API helper: owner's note 3 (2026-12-08).
 * A 502 on the first «تحديث الحالات» and on the campaign's page was the app
 * restarting behind nginx (its HTML error page, no JSON from our route). The
 * idempotent calls (the campaign read, the status refresh) are asked again
 * after short waits; every call shows a clear Arabic message instead of the
 * gateway's code. A create (not idempotent) is never retried.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/admin/outreach/api.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GATEWAY_ERROR_AR, IDEMPOTENT_RETRY_WAITS_MS, callIdempotentWith, callWith, isGatewayFailure } from "./api.ts";

type Reply = { status: number; json?: unknown } | "network";

function fakeFetch(replies: Reply[]) {
  const calls: { url: string; method: string }[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? "GET" });
    const r = replies[Math.min(calls.length - 1, replies.length - 1)];
    if (r === "network") throw new TypeError("Failed to fetch");
    return {
      ok: r.status >= 200 && r.status < 300,
      status: r.status,
      json: async () => {
        if (r.json === undefined) throw new SyntaxError("Unexpected token <"); // nginx's HTML page
        return r.json;
      },
    } as Response;
  }) as typeof fetch;
  return { fetchImpl, calls };
}

test("isGatewayFailure: a 502 / 503 / 504 without our route's error, or no answer at all", () => {
  for (const s of [502, 503, 504]) {
    assert.equal(isGatewayFailure(s, null), true, String(s));
    assert.equal(isGatewayFailure(s, { error: "" }), true, `${s} with an empty error`);
  }
  assert.equal(isGatewayFailure(0, null), true, "no answer (network)");
  assert.equal(isGatewayFailure(503, { error: "لم يُضبط حساب واتساب (Zernio) على الخادم بعد." }), false, "our own 503 says why");
  assert.equal(isGatewayFailure(502, { error: "تعذّر التحقق من القالب لدى Zernio. أعد المحاولة." }), false);
  for (const s of [400, 401, 403, 404, 429, 500]) assert.equal(isGatewayFailure(s, null), false, String(s));
});

test("a gateway error shows the clear Arabic message, never «رمز 502»", async () => {
  const f = fakeFetch([{ status: 502 }]);
  const r = await callWith(f.fetchImpl, "campaigns/x");
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.error, GATEWAY_ERROR_AR);
  assert.equal(GATEWAY_ERROR_AR.includes("502"), false);
  const ours = await callWith(fakeFetch([{ status: 503, json: { error: "لم يُضبط حساب واتساب (Zernio) على الخادم بعد." } }]).fetchImpl, "x");
  assert.equal(!ours.ok && ours.error, "لم يُضبط حساب واتساب (Zernio) على الخادم بعد.", "the route's own words win");
});

test("an idempotent call is asked again after a gateway error (the app restarting) and then succeeds", async () => {
  const slept: number[] = [];
  const f = fakeFetch([{ status: 502 }, "network", { status: 200, json: { checked: 1 } }]);
  const r = await callIdempotentWith(f.fetchImpl, async (ms) => void slept.push(ms), "campaigns/x/refresh-status", { method: "POST" });
  assert.equal(f.calls.length, 3);
  assert.ok(r.ok && (r.body as { checked: number }).checked === 1);
  assert.deepEqual(slept, [...IDEMPOTENT_RETRY_WAITS_MS]);
  assert.ok(IDEMPOTENT_RETRY_WAITS_MS.reduce((a, b) => a + b, 0) >= 2500, "longer than the ~2 s restart seen in the logs");
});

test("bounded: three gateway errors end with the clear message; a real answer (400, our 503) is never retried", async () => {
  const f = fakeFetch([{ status: 502 }]);
  const r = await callIdempotentWith(f.fetchImpl, async () => {}, "campaigns/x");
  assert.equal(f.calls.length, 1 + IDEMPOTENT_RETRY_WAITS_MS.length);
  assert.equal(!r.ok && r.error, GATEWAY_ERROR_AR);

  for (const reply of [{ status: 400, json: { error: "معرّف غير صالح" } }, { status: 503, json: { error: "لم يُضبط" } }, { status: 500 }]) {
    const g = fakeFetch([reply, { status: 200, json: {} }]);
    await callIdempotentWith(g.fetchImpl, async () => {}, "x");
    assert.equal(g.calls.length, 1, `${reply.status} is an answer, not a gateway hiccup`);
  }
});

test("only the campaign read and the status refresh are retried; the create never is", () => {
  const detail = readFileSync(new URL("./CampaignDetail.tsx", import.meta.url), "utf8");
  assert.ok(/callIdempotent<CampaignDetailData>\(`campaigns\/\$\{encodeURIComponent\(id\)\}`\)/.test(detail), "GET campaigns/[id]");
  assert.ok(/callIdempotent<[^>]*>\(\s*`campaigns\/\$\{encodeURIComponent\(c\.id\)\}\/refresh-status`/.test(detail), "POST refresh-status");
  assert.ok(/await call<[^>]*>\(\s*`campaigns\/\$\{encodeURIComponent\(c\.id\)\}\/cancel`/.test(detail), "cancel stays a single call");
  const create = readFileSync(new URL("./CampaignCreate.tsx", import.meta.url), "utf8");
  assert.match(create, /await call<\{ campaign: Campaign; skipped\?: CreateSkipped \}>\(\s*"campaigns"/, "a create has no idempotency key: never retried");
  // note 4: the confirmation's dryRun writes nothing, so it alone may be repeated
  assert.equal((create.match(/callIdempotent</g) ?? []).length, 1);
  assert.match(create, /callIdempotent<[^(]*\(\s*"campaigns",\s*jsonInit\("POST", \{ \.\.\.body, dryRun: true/);
});
