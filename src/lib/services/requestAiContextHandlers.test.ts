/**
 * requestAiContextHandlers.test.ts — G1 of the individual-answer fix pass, at
 * the handler: the JSON both service-requests GETs return carries the AI
 * summary an individual attached (metadata.ai_context) to him and to his
 * assigned lawyer, and never to a company reader the row reached (a company
 * member of a business-stamped row, or anyone else RLS let through). The real
 * handlers run (../ai/routeHarness.test-helper.ts).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/services/requestAiContextHandlers.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { callRoute, fakeSupabase, loadRoute, type FakeAnswer } from "../ai/routeHarness.test-helper.ts";

const ORIGIN = "https://nezamy.test";
const REQUEST_ID = "req-ind-1";
const REQUESTER = { id: "aaaaaaaa-0000-4000-8000-0000000000a1" };
const ASSIGNEE = { id: "aaaaaaaa-0000-4000-8000-0000000000b2" };
const COMPANY_OWNER = { id: "aaaaaaaa-0000-4000-8000-0000000000c3" };
const SUMMARY = { question: "سؤال شخصي عن فصلي من العمل", answer: "إجابة عملية", tool: "floating", run_id: null };

function requestRow(businessId: string | null) {
  return {
    id: REQUEST_ID,
    type: "service",
    title: "طلب عام",
    description: "وصف",
    status: "in_progress",
    receiver: "ai_workspace",
    requester_user_id: REQUESTER.id,
    assigned_to: ASSIGNEE.id,
    business_id: businessId,
    firm_id: null,
    source_path: "/dashboard/client/requests/new",
    created_at: "2026-12-12T10:00:00.000Z",
    metadata: { service: "general", ai_context: SUMMARY },
  };
}

function db(viewerType: string, businessId: string | null): FakeAnswer {
  return (q) => {
    if (q.table === "service_requests") {
      const single = q.calls.some(([m]) => m === "single" || m === "maybeSingle");
      return { data: single ? requestRow(businessId) : [requestRow(businessId)] };
    }
    if (q.table === "profiles") {
      return q.columns === "user_type" ? { data: { user_type: viewerType } } : { data: [] };
    }
    if (q.table === "request_events" || q.table === "activity_events" || q.table === "attachments") return { data: [] };
    return { data: null };
  };
}

async function detailMetadata(viewer: { id: string }, viewerType: string, businessId: string | null) {
  const route = await loadRoute("app/api/v1/service-requests/[id]/route.ts");
  fakeSupabase(viewer, db(viewerType, businessId));
  const { status, body } = await callRoute(route, "GET", `${ORIGIN}/api/v1/service-requests/${REQUEST_ID}`, { params: { id: REQUEST_ID } });
  assert.equal(status, 200);
  return (body.data as Record<string, unknown>).metadata as Record<string, unknown>;
}

async function listMetadata(viewer: { id: string }, viewerType: string, businessId: string | null) {
  const route = await loadRoute("app/api/v1/service-requests/route.ts");
  fakeSupabase(viewer, db(viewerType, businessId));
  const { status, body } = await callRoute(route, "GET", `${ORIGIN}/api/v1/service-requests`);
  assert.equal(status, 200);
  const rows = body.data as Array<Record<string, unknown>>;
  assert.equal(rows.length, 1);
  return rows[0].metadata as Record<string, unknown>;
}

for (const [label, businessId] of [
  ["a personal request", null],
  ["a business-stamped request", "biz-1"],
] as const) {
  test(`GET /service-requests/<id>: a company reader of ${label} never gets the summary`, async () => {
    const m = await detailMetadata(COMPANY_OWNER, "corporate", businessId);
    assert.equal("ai_context" in m, false);
    assert.equal(m.service, "general", "the rest of the metadata is kept");
  });

  test(`GET /service-requests (list): a company reader of ${label} never gets the summary`, async () => {
    const m = await listMetadata(COMPANY_OWNER, "corporate", businessId);
    assert.equal("ai_context" in m, false);
    assert.equal(m.service, "general");
  });
}

test("GET /service-requests/<id>: the requester and the assigned lawyer still get it", async () => {
  assert.deepEqual((await detailMetadata(REQUESTER, "individual", null)).ai_context, SUMMARY);
  assert.deepEqual((await detailMetadata(ASSIGNEE, "lawyer", null)).ai_context, SUMMARY);
});

test("GET /service-requests (list): the requester and the assigned lawyer still get it", async () => {
  assert.deepEqual((await listMetadata(REQUESTER, "individual", null)).ai_context, SUMMARY);
  assert.deepEqual((await listMetadata(ASSIGNEE, "lawyer", null)).ai_context, SUMMARY);
});
