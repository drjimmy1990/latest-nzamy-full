/**
 * _mergeConsultations.test.ts — one card per booked consultation.
 * Run with:
 *   node --test src/app/dashboard/client/consultation/_mergeConsultations.test.ts
 *
 * Audit 2026-12-10 C-01: every booking has a service_requests row AND a
 * consultations row (trigger, 20260905). The rows have different ids, so the
 * old dedup-by-id never matched: each consultation was listed twice, and the
 * second card linked to a page that said «الاستشارة غير موجودة».
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mergeConsultationSources, type MergeableConsultCard } from "./_mergeConsultations.ts";

const WAITING = "بانتظار تعيين المحامي";
const ASSIGNED = "محامٍ معيَّن";

function card(over: Partial<MergeableConsultCard> & { id: string }): MergeableConsultCard {
  return { status: "upcoming", requestStatusLabel: "بانتظار التعيين", scheduledDate: "", provider: WAITING, providerName: null, channel: "video", ...over };
}

test("the consultations row of a booked request folds onto its card — one card, not two", () => {
  const merged = mergeConsultationSources(
    [card({ id: "CON-1" })],
    [card({ id: "CON-1", scheduledDate: "١٢ ديسمبر ٢٠٢٦ — ١٠:٠٠ (توقيت الرياض)", provider: ASSIGNED })],
  );
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, "CON-1");
  assert.equal(merged[0].scheduledDate, "١٢ ديسمبر ٢٠٢٦ — ١٠:٠٠ (توقيت الرياض)");
  assert.equal(merged[0].provider, ASSIGNED);
});

test("a lawyer named on the request is never replaced by the generic «محامٍ معيَّن»", () => {
  const merged = mergeConsultationSources(
    [card({ id: "CON-2", provider: "أ. سارة", providerName: "أ. سارة" })],
    [card({ id: "CON-2", provider: ASSIGNED })],
  );
  assert.equal(merged[0].provider, "أ. سارة");
});

test("an AI consultation keeps its own provider line", () => {
  const merged = mergeConsultationSources(
    [card({ id: "AIC-1", channel: "ai", provider: "ذكاء نظامي" })],
    [card({ id: "AIC-1", provider: ASSIGNED })],
  );
  assert.equal(merged[0].provider, "ذكاء نظامي");
});

test("the request card's own channel and date win; the facet only fills gaps", () => {
  const merged = mergeConsultationSources(
    [card({ id: "CON-3", channel: "voice", scheduledDate: "موعد الطلب" })],
    [card({ id: "CON-3", channel: "text", scheduledDate: "موعد آخر" })],
  );
  assert.equal(merged[0].channel, "voice");
  assert.equal(merged[0].scheduledDate, "موعد الطلب");
});

test("a session completed or cancelled under a request still open shows its outcome", () => {
  const done = mergeConsultationSources(
    [card({ id: "CON-6" })],
    [card({ id: "CON-6", status: "completed", requestStatusLabel: "مكتملة" })],
  );
  assert.equal(done[0].status, "completed");
  assert.equal(done[0].requestStatusLabel, "مكتملة");
  const off = mergeConsultationSources([card({ id: "CON-7" })], [card({ id: "CON-7", status: "cancelled", requestStatusLabel: "ملغاة" })]);
  assert.equal(off[0].status, "cancelled");
});

test("a request already closed keeps its own status", () => {
  const merged = mergeConsultationSources(
    [card({ id: "CON-8", status: "cancelled", requestStatusLabel: "ملغى" })],
    [card({ id: "CON-8", status: "completed", requestStatusLabel: "مكتملة" })],
  );
  assert.equal(merged[0].status, "cancelled");
  assert.equal(merged[0].requestStatusLabel, "ملغى");
});

test("when the request list could not be read, the consultations rows still show (once each)", () => {
  const merged = mergeConsultationSources([], [card({ id: "CON-4" }), card({ id: "CON-4" }), card({ id: "CON-5" })]);
  assert.deepEqual(merged.map((c) => c.id), ["CON-4", "CON-5"]);
});

test("request cards keep their order and are not doubled", () => {
  const merged = mergeConsultationSources([card({ id: "A" }), card({ id: "B" }), card({ id: "A" })], []);
  assert.deepEqual(merged.map((c) => c.id), ["A", "B"]);
});

// ── the page ─────────────────────────────────────────────────────────────────
const pageSrc = readFileSync(join(import.meta.dirname, "page.tsx"), "utf8");

test("a consultations row's card is keyed by its request id, so it links to a page that exists", () => {
  assert.match(pageSrc, /id: sc\.request_id \?\? sc\.id/);
});

test("the consultations row is read through its real columns", () => {
  assert.match(pageSrc, /sc\.lawyer_user_id/);
  assert.doesNotMatch(pageSrc, /sc\.lawyer_id\b/);
  assert.doesNotMatch(pageSrc, /sc\.topic\b/);
});

test("the list is built by mergeConsultationSources", () => {
  assert.match(pageSrc, /mergeConsultationSources\(itemsOf\(workflowRead\), itemsOf\(serviceRead\)\)/);
});
