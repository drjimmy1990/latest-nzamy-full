/**
 * requestAiContextWithdraw.test.ts — owner v3 (09 item 3), what release 7 left:
 * the individual withdraws the AI summary he attached to his own request
 * (metadata.ai_context), after sending it.
 *
 * The route DELETE /api/v1/service-requests/<id>/ai-context runs for real
 * (../ai/routeHarness.test-helper.ts): it calls the definer function
 * withdraw_service_request_ai_context with the SESSION client (the function
 * checks the requester itself — 20270111_10), never the service role, and maps
 * its answers to Arabic. The client's request window offers the button only
 * when his request carries a summary.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/services/requestAiContextWithdraw.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { callRoute, fakeSupabase, loadRoute, type FakeAnswer } from "../ai/routeHarness.test-helper.ts";
import {
  AI_CONTEXT_NONE_AR,
  AI_CONTEXT_WITHDRAWN_AR,
  AI_CONTEXT_WITHDRAW_UNAVAILABLE_AR,
  withdrawAiContextReply,
} from "./requestAiContext.ts";

const ROOT = join(import.meta.dirname, "../../..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const ORIGIN = "https://nezamy.test";
const ID = "req-ind-1";
const REQUESTER = { id: "aaaaaaaa-0000-4000-8000-0000000000a1" };
const ROUTE = "app/api/v1/service-requests/[id]/ai-context/route.ts";

async function withdraw(user: { id: string } | null, answer: FakeAnswer) {
  const route = await loadRoute(ROUTE);
  const { log } = fakeSupabase(user, answer);
  const res = await callRoute(route, "DELETE", `${ORIGIN}/api/v1/service-requests/${ID}/ai-context`, { params: { id: ID } });
  return { ...res, log };
}

test("the requester withdraws it: one call to the definer function, with the session, and a plain Arabic answer", async () => {
  const { status, body, log } = await withdraw(REQUESTER, (q) => (q.op === "rpc" ? { data: true } : { data: null }));
  assert.equal(status, 200);
  assert.deepEqual(body, { removed: true, message: AI_CONTEXT_WITHDRAWN_AR });
  const rpcs = log.filter((q) => q.op === "rpc");
  assert.equal(rpcs.length, 1);
  assert.equal(rpcs[0].table, "withdraw_service_request_ai_context");
  assert.deepEqual(rpcs[0].payload, { p_request_id: ID });
  assert.equal(rpcs[0].client, "session", "the function checks the requester itself — never the service role");
  assert.equal(log.some((q) => q.client === "service"), false);
  assert.equal(log.some((q) => q.op === "update"), false, "no read-then-write of metadata from the server");
});

test("nothing attached → 200 and says so; a second withdraw is the same", async () => {
  const { status, body } = await withdraw(REQUESTER, (q) => (q.op === "rpc" ? { data: false } : { data: null }));
  assert.equal(status, 200);
  assert.deepEqual(body, { removed: false, message: AI_CONTEXT_NONE_AR });
});

test("not his request → 403; an unknown id → 404; the SQL not run yet → 503; anything else → 500", async () => {
  for (const [message, code, want] of [
    ["not_owner", "P0001", 403],
    ["not_found", "P0001", 404],
    ["Could not find the function", "PGRST202", 503],
    ["function does not exist", "42883", 503],
    ["boom", "XX000", 500],
  ] as const) {
    const { status, body } = await withdraw(REQUESTER, (q) => (q.op === "rpc" ? { error: { message, code } } : { data: null }));
    assert.equal(status, want, `${message} → ${want}`);
    assert.equal(typeof body.error, "string");
    assert.doesNotMatch(String(body.error), /not_owner|not_found|PGRST|42883|function/, "Arabic only, no database words");
  }
  const missing = withdrawAiContextReply({ data: null, error: { message: "x", code: "PGRST202" } });
  assert.deepEqual(missing, { status: 503, body: { error: AI_CONTEXT_WITHDRAW_UNAVAILABLE_AR } });
});

test("signed out → 401 and no call", async () => {
  const { status, log } = await withdraw(null, () => ({ data: true }));
  assert.equal(status, 401);
  assert.equal(log.some((q) => q.op === "rpc"), false);
});

test("the client's request window offers it only on a request that carries a summary, asks once, then reloads", () => {
  const page = read("src/app/dashboard/client/requests/page.tsx");
  assert.match(page, /carriesAiContext\(req\.metadata\)/, "shown only when the request carries a summary");
  assert.match(page, /`\/api\/v1\/service-requests\/\$\{encodeURIComponent\(req\.id\)\}\/ai-context`, \{ method: "DELETE" \}/);
  assert.match(page, /\{AI_CONTEXT_WITHDRAW_CONFIRM_AR\}/, "asks once before it withdraws");
  assert.match(page, /onAiContextWithdrawn\(\)/, "the list reloads so the summary is gone from the window");
});
