/**
 * requestAiContext.test.ts — owner v3 (09 item 3): the invitation carries the
 * individual's context ONLY with his consent, and never to a lawyer who was
 * not assigned. Requests ARE listed to every verified lawyer before assignment
 * (marketplace_open_requests: type, city and an AI summary written from the
 * DESCRIPTION), so the summary never goes in the description: it lives in
 * `metadata.ai_context`, which no pre-assignment surface reads, and is shown
 * only in the assignee's own list.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/services/requestAiContext.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  AI_CONTEXT_ANSWER_MAX,
  AI_CONTEXT_CONSENT_AR,
  AI_CONTEXT_KEY,
  aiContextForAssignee,
  aiContextForRequest,
  sanitizeAiContext,
} from "./requestAiContext.ts";
import { persistedRequestMetadata } from "./intakeGuard.ts";
import { toOpenRequestItem } from "./openRequestsView.ts";
import { buildWebhookPayload } from "../n8n/payload.ts";

const ROOT = join(import.meta.dirname, "../../..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const RUN = "11111111-2222-4333-8444-555555555555";
const LEAK = /\[S\d|【S|\/laws\/|rent__art|citations|sid/;
const SHOWN_RUN = { id: RUN, tool: "quick-answer", question: "هل يحق لي فسخ عقد الإيجار؟", answer: "نعم، بعد إنذار المستأجر [S1] كتابةً." };

test("the checkbox's words are the brief's, and it starts unticked on the form", () => {
  assert.equal(AI_CONTEXT_CONSENT_AR, "أرفق ملخص سؤالي وإجابته بطلبي ليطّلع عليه المحامي");
  const form = read("src/app/dashboard/client/requests/new/page.tsx");
  assert.match(form, /const \[attachAiContext, setAttachAiContext\] = useState\(false\);/);
  assert.match(form, /\{AI_CONTEXT_CONSENT_AR\}/);
});

test("not ticked → no summary on the request; ticked → the question and the practical answer, no citations", () => {
  assert.equal(aiContextForRequest(false, SHOWN_RUN), null);
  assert.equal(aiContextForRequest(true, null), null);
  assert.equal(aiContextForRequest(true, { ...SHOWN_RUN, answer: "" }), null, "no answer, nothing to attach");
  const ctx = aiContextForRequest(true, { ...SHOWN_RUN, citations: [{ sid: "S1", url: "/laws/rent#rent__art-12" }] } as never);
  assert.deepEqual(ctx, { question: SHOWN_RUN.question, answer: "نعم، بعد إنذار المستأجر كتابةً.", tool: "quick-answer", run_id: RUN });
  assert.doesNotMatch(JSON.stringify(ctx), LEAK);
  const form = read("src/app/dashboard/client/requests/new/page.tsx");
  assert.match(form, /\.\.\.\(attachAiContext && aiContext \? \{ \[AI_CONTEXT_KEY\]: aiContext \} : \{\}\)/, "sent only when ticked");
  assert.match(form, /const aiContext = aiContextForRequest\(attachAiContext, fromRun\);/);
  assert.doesNotMatch(form, /description: .*aiContext/, "never in the description");
});

test("the server keeps only the four plain fields, strips markers and clips; anything else is dropped", () => {
  const long = "أ".repeat(AI_CONTEXT_ANSWER_MAX + 50);
  const s = sanitizeAiContext({ question: " سؤال ", answer: `${long} [S2]`, tool: "floating", run_id: RUN, citations: [{ sid: "S1" }], extra: "x" });
  assert.deepEqual(Object.keys(s!).sort(), ["answer", "question", "run_id", "tool"]);
  assert.equal(s!.question, "سؤال");
  assert.ok(s!.answer.length <= AI_CONTEXT_ANSWER_MAX + 1);
  assert.doesNotMatch(s!.answer, /\[S/);
  assert.equal(sanitizeAiContext({ question: "س", answer: "ج", tool: { x: 1 }, run_id: "not-a-run" })!.run_id, null);
  for (const bad of [null, "text", [], { question: "", answer: "" }, { question: { a: 1 }, answer: "x" }]) {
    assert.equal(sanitizeAiContext(bad), null, JSON.stringify(bad));
  }
  const stored = persistedRequestMetadata({ service: "general", [AI_CONTEXT_KEY]: { question: "س [S1]", answer: "ج", sources: [1] } }) as Record<string, unknown>;
  assert.deepEqual(stored[AI_CONTEXT_KEY], { question: "س", answer: "ج", tool: null, run_id: null });
  const dropped = persistedRequestMetadata({ service: "general", [AI_CONTEXT_KEY]: "free text" }) as Record<string, unknown>;
  assert.equal(AI_CONTEXT_KEY in dropped, false);
  const none = persistedRequestMetadata({ service: "general" }) as Record<string, unknown>;
  assert.equal(AI_CONTEXT_KEY in none, false, "not ticked: no key at all");
});

test("a lawyer who is not assigned cannot read it: no pre-assignment surface carries metadata", () => {
  const meta = { service: "general", [AI_CONTEXT_KEY]: { question: "سؤال سري", answer: "إجابة", tool: "floating", run_id: RUN } };
  // The open-request card every verified lawyer sees.
  const card = toOpenRequestItem({ id: "r", type: "service", city: "riyadh", public_summary: "طلب", created_at: null, metadata: meta } as never);
  assert.doesNotMatch(JSON.stringify(card), /سؤال سري|ai_context/);
  // The market listing function returns no metadata (its latest definition).
  const sql = read("supabase/migrations/20261208_90_l18_firm_open_requests.sql");
  const returns = sql.slice(sql.indexOf("returns table ("), sql.indexOf(")", sql.indexOf("returns table (")));
  assert.doesNotMatch(returns, /metadata|description|title/);
  // The AI summary lawyers see is written from the type, description, title and names — not metadata.
  const route = read("src/app/api/v1/service-requests/route.ts");
  const call = route.slice(route.indexOf("await writeRequestPublicSummary("), route.indexOf("});", route.indexOf("await writeRequestPublicSummary(")));
  assert.doesNotMatch(call, /metadata|ai_context/);
  // His asks' cards are read without metadata; only the assigned rows' read has it.
  const market = read("src/app/api/v1/lawyer/market-requests/route.ts");
  assert.match(market, /\.select\("id, type, city, public_summary, created_at, marketplace_category"\)/);
  assert.match(market, /\.select\("id, type, title, description, city, public_summary, status, created_at, requester_user_id, metadata"\)\s*\.eq\("assigned_to", user\.id\)/);
  assert.match(market, /aiContext: aiContextForAssignee\(r\.metadata\)/);
  // The n8n "new request" push of this form's requests (receiver ai_workspace) keeps three metadata keys only.
  const payload = buildWebhookPayload({
    event: "service_request.created",
    timestamp: "2026-12-12T00:00:00.000Z",
    request: { id: "r", type: "service", status: "pending_assignment", receiver: "ai_workspace", metadata: meta },
    actor: null,
  } as never);
  assert.doesNotMatch(JSON.stringify(payload), /سؤال سري|ai_context/);
});

test("the assignee reads the summary from the stored metadata; a missing or bad one is nothing", () => {
  assert.deepEqual(aiContextForAssignee({ [AI_CONTEXT_KEY]: { question: "س", answer: "ج", tool: "floating", run_id: RUN } }), { question: "س", answer: "ج" });
  assert.equal(aiContextForAssignee({}), null);
  assert.equal(aiContextForAssignee(null), null);
  assert.equal(aiContextForAssignee({ [AI_CONTEXT_KEY]: "x" }), null);
  const list = read("src/components/marketplace/OpenRequestsList.tsx");
  assert.match(list, /\{r\.aiContext && \(/);
});
