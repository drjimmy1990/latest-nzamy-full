/**
 * integrationStatus.test.ts — «حالة الربط» (owner package v4.5, file 02 §3
 * step 4; batch l21): green / red per link with NO secret in the answer.
 *
 * NEGATIVE CONTROL: make integrationReport return `env` inside the report —
 * "the report never carries a value, URL or host" fails.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/integrationStatus.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { healthzUrl, integrationReport } from "./integrationStatus.ts";

const FULL = {
  N8N_AI_BASE_URL: "https://flows.example.invalid/webhook",
  NZAMY_AI_KEY: "secret-outbound-value",
  NZAMY_AI_CALLBACK_KEY: "secret-callback-value",
  LAWYER_LICENCE_AI: "on",
  GEMINI_API_KEY: "secret-gemini-value",
  ZERNIO_API_KEY: "secret-zernio-value",
  ZERNIO_WHATSAPP_ACCOUNT_ID: "acct-123",
  N8N_WEBHOOK_BASE_URL: "https://flows.example.invalid/webhook",
  N8N_WEBHOOK_SECRET: "secret-webhook-value",
};

test("everything configured: every check green, with the names it needs", () => {
  const r = integrationReport(FULL, { lastCallbackAt: "2026-12-01T09:00:00Z", pointsEnforcement: true, ping: "ok" });
  assert.deepEqual(r.checks.map((c) => [c.id, c.ok]), [
    ["ai_outbound", true], ["ai_callback", true], ["licence_ai", true], ["whatsapp", true], ["events", true], ["points", true],
  ]);
  assert.equal(r.lastCallbackAt, "2026-12-01T09:00:00Z");
  assert.equal(r.ping, "ok");
});

test("nothing configured: every check red and names what is missing", () => {
  const r = integrationReport({}, { lastCallbackAt: null, pointsEnforcement: false, ping: "not_checked" });
  for (const c of r.checks) assert.equal(c.ok, false, c.id);
  assert.deepEqual(r.checks.find((c) => c.id === "ai_outbound")?.missing, ["N8N_AI_BASE_URL", "NZAMY_AI_KEY"]);
  assert.deepEqual(r.checks.find((c) => c.id === "points")?.missing, ["points_enforcement"]);
  assert.equal(r.ping, "not_configured", "no base URL: nothing to ping");
});

test("the licence check needs LAWYER_LICENCE_AI=on exactly, not just set", () => {
  for (const v of ["off", "1", "true", "yes"]) {
    const r = integrationReport({ ...FULL, LAWYER_LICENCE_AI: v }, { lastCallbackAt: null, pointsEnforcement: true, ping: "ok" });
    const c = r.checks.find((x) => x.id === "licence_ai")!;
    assert.equal(c.ok, false, v);
    assert.ok(c.missing.includes("LAWYER_LICENCE_AI=on"), v);
  }
  assert.equal(integrationReport({ ...FULL, LAWYER_LICENCE_AI: " ON " }, { lastCallbackAt: null, pointsEnforcement: true, ping: "ok" })
    .checks.find((x) => x.id === "licence_ai")!.ok, true);
  // a blank value is not "set"
  assert.equal(integrationReport({ ...FULL, GEMINI_API_KEY: "   " }, { lastCallbackAt: null, pointsEnforcement: true, ping: "ok" })
    .checks.find((x) => x.id === "licence_ai")!.ok, false);
});

test("l24: with GEMINI_CHECKS_BACKEND=vertex the licence check needs the service account, not the AI Studio key", () => {
  const facts = { lastCallbackAt: null, pointsEnforcement: true, ping: "ok" as const };
  const { GEMINI_API_KEY: _key, ...noKey } = FULL;
  const vertex = integrationReport({ ...noKey, GEMINI_CHECKS_BACKEND: "vertex", VERTEX_SERVICE_ACCOUNT_JSON_B64: "c2VjcmV0" }, facts)
    .checks.find((x) => x.id === "licence_ai")!;
  assert.equal(vertex.ok, true);
  assert.deepEqual(vertex.envNames, ["LAWYER_LICENCE_AI", "VERTEX_SERVICE_ACCOUNT_JSON_B64"]);
  const noAccount = integrationReport({ ...FULL, GEMINI_CHECKS_BACKEND: "vertex" }, facts).checks.find((x) => x.id === "licence_ai")!;
  assert.equal(noAccount.ok, false, "the key does not stand in for the service account");
  assert.deepEqual(noAccount.missing, ["VERTEX_SERVICE_ACCOUNT_JSON_B64"]);
  // the service account alone, without the switch, is not the licence check's backend
  assert.equal(integrationReport({ ...noKey, VERTEX_SERVICE_ACCOUNT_JSON_B64: "c2VjcmV0" }, facts).checks.find((x) => x.id === "licence_ai")!.ok, false);
});

test("10 Dec 2026: with a Claude licence model the licence check needs the Anthropic key as well (the Google key still turns it on)", () => {
  const facts = { lastCallbackAt: null, pointsEnforcement: true, ping: "ok" as const };
  const withKey = integrationReport({ ...FULL, GEMINI_LICENCE_MODEL: "claude-haiku-5-5", ANTHROPIC_API_KEY: "secret-anthropic-value" }, facts)
    .checks.find((x) => x.id === "licence_ai")!;
  assert.equal(withKey.ok, true);
  assert.deepEqual(withKey.envNames, ["LAWYER_LICENCE_AI", "GEMINI_API_KEY", "ANTHROPIC_API_KEY"]);
  const noKey = integrationReport({ ...FULL, GEMINI_LICENCE_MODEL: "claude-haiku-5-5" }, facts).checks.find((x) => x.id === "licence_ai")!;
  assert.equal(noKey.ok, false);
  assert.deepEqual(noKey.missing, ["ANTHROPIC_API_KEY"]);
  // a Gemini licence model does not ask for it
  const gemini = integrationReport({ ...FULL, GEMINI_LICENCE_MODEL: "gemini-3.5-flash-lite" }, facts).checks.find((x) => x.id === "licence_ai")!;
  assert.equal(gemini.ok, true);
  assert.deepEqual(gemini.envNames, ["LAWYER_LICENCE_AI", "GEMINI_API_KEY"]);
  assert.doesNotMatch(JSON.stringify(withKey), /secret-anthropic-value/);
});

test("points: only an explicit true is green (unknown is red)", () => {
  for (const [v, ok] of [[true, true], [false, false], [null, false]] as const) {
    const r = integrationReport(FULL, { lastCallbackAt: null, pointsEnforcement: v, ping: "ok" });
    assert.equal(r.checks.find((c) => c.id === "points")!.ok, ok, String(v));
  }
});

test("the report never carries a value, URL or host", () => {
  const text = JSON.stringify(integrationReport(FULL, { lastCallbackAt: null, pointsEnforcement: true, ping: "ok" }));
  for (const v of Object.values(FULL)) assert.equal(text.includes(v), false, v);
  assert.equal(text.includes("example.invalid"), false);
  assert.equal(/https?:/i.test(text), false);
});

test("healthzUrl: the origin's /healthz only — never one of our paths", () => {
  assert.equal(healthzUrl("https://flows.example.invalid/webhook/nzamy-ai"), "https://flows.example.invalid/healthz");
  assert.equal(healthzUrl("http://10.0.0.1:5678/webhook"), "http://10.0.0.1:5678/healthz");
  for (const bad of [undefined, "", "  ", "ftp://x/y", "javascript:alert(1)", "not a url"]) assert.equal(healthzUrl(bad), null, String(bad));
});

test("the route is super admin only, no-store, and pings only on demand", () => {
  const src = readFileSync(join(import.meta.dirname, "..", "..", "app", "api", "v1", "admin", "integrations", "status", "route.ts"), "utf8");
  assert.ok(src.includes('await requireStaff("settings.write")'));
  assert.ok(src.includes('"Cache-Control": "private, no-store"'));
  assert.ok(src.includes('searchParams.get("ping") === "1"'));
  assert.ok(src.includes("healthzUrl(process.env.N8N_AI_BASE_URL)"));
  assert.equal(/process\.env\.[A-Z_]+\s*[,}]/.test(src.replace("process.env.N8N_AI_BASE_URL)", "")), false, "no env value is put in the answer");
});
