/**
 * refundEvidence.ts — reads the usage behind a refund verdict (batch l7,
 * decision 10) with the service client, for refundCore and nothing else.
 *
 *   - the founder credits of THIS order's seat that were spent and not
 *     restored: founder_seats.order_id → membership_credits →
 *     membership_credit_uses with restored_at null (one row per run paid
 *     with a credit; a failed run stamps restored_at and gets it back);
 *   - the buyer's AI runs since paid_at that did not fail;
 *   - the buyer's points debited since paid_at, net of the refunds of failed
 *     runs (points_ledger usage − usage_refund);
 *   - the order's own points lot(s), passed in (refundCore already read them);
 *   - batch l9 (register 14 items 16 / 44): the DISTINCT library documents
 *     the buyer opened in full text since paid_at, from the server-only log
 *     public.full_text_reads (20261129_40) — read only for an order whose
 *     plan includes the library (orderIncludesLibrary). A missing table →
 *     fullTextReads null (the verdict says the log is not available).
 *
 *   - release 30 review (18 Dec 2026): a firm bundle or an extra-seat order
 *     opened the library to its seats' named holders (library_seat_events
 *     holder_after). Their library-assistant runs, their use of the points
 *     the seats gave them (points_ledger credit ref «library_seat:<id>») and
 *     their full-text reads since paid_at are added. Before 20270119_60 runs
 *     (no table) there are no seats.
 *
 * A preview or a list is never written to that log, so it never counts.
 * Every read is independent; an error marks `readFailed` (the verdict is then
 * «تعذّر التحقق», never «مؤهل») and the other reads still run.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { LIBRARY_AI_TOOLS, MAX_REFUND_FULL_TEXT_READS, orderIncludesLibrary, type RefundEvidence } from "./refundEligibility.ts";
import { FIRM_BUNDLE_IDS } from "../pricing/librarySeats.ts";

export const AI_RUN_EVIDENCE_LIMIT = 200;
/** Rows read from full_text_reads (one per day and document): far past the 5-file rule. */
export const FULL_TEXT_READ_EVIDENCE_LIMIT = 500;
const MISSING_TABLE = new Set(["42P01", "PGRST205"]);
const RUN_STATUSES = ["running", "review", "succeeded"];

/** A firm bundle or an extra-seat order: it made named library seats. */
const orderMadeSeats = (order: { kind: string; item_id?: string | null }) =>
  order.kind === "seats" || (order.kind === "plan" && typeof order.item_id === "string" && FIRM_BUNDLE_IDS.includes(order.item_id));

export async function readRefundEvidence(
  admin: SupabaseClient,
  order: { id: string; user_id: string | null; kind: string; paid_at: string | null; item_id?: string | null },
  orderLots: { total: number; used: number; readFailed: boolean },
): Promise<RefundEvidence> {
  const evidence: RefundEvidence = { creditsUsed: {}, aiRuns: [], pointsDebited: 0, orderLotTotal: orderLots.total, orderLotUsed: orderLots.used, readFailed: orderLots.readFailed, fullTextReads: 0 };
  const paidAt = order.paid_at ? Date.parse(order.paid_at) : NaN;
  if (!Number.isFinite(paidAt)) { evidence.readFailed = true; return evidence; }
  // gt one millisecond earlier = "at or after paid_at"
  const since = new Date(paidAt - 1).toISOString();
  const fail = (what: string, code?: string) => { evidence.readFailed = true; console.error("[refund] evidence read failed:", what, code ?? "exception", order.id); };
  const docs = new Set<unknown>();
  let readsCapped = false;
  try {
    if (order.kind === "membership") {
      const seats = await admin.from("founder_seats").select("id").eq("order_id", order.id);
      if (seats.error) fail("founder_seats", seats.error.code);
      const seatIds = ((seats.data ?? []) as Array<{ id: string }>).map((s) => s.id);
      if (seatIds.length) {
        const credits = await admin.from("membership_credits").select("id,kind").in("seat_id", seatIds);
        if (credits.error) fail("membership_credits", credits.error.code);
        const kindOf = new Map(((credits.data ?? []) as Array<{ id: string; kind: string }>).map((c) => [c.id, c.kind]));
        if (kindOf.size) {
          const uses = await admin.from("membership_credit_uses").select("credit_id").in("credit_id", [...kindOf.keys()]).is("restored_at", null);
          if (uses.error) fail("membership_credit_uses", uses.error.code);
          for (const u of (uses.data ?? []) as Array<{ credit_id: string }>) {
            const kind = kindOf.get(u.credit_id) ?? "other";
            evidence.creditsUsed[kind] = (evidence.creditsUsed[kind] ?? 0) + 1;
          }
        }
      }
    }
    if (order.user_id) {
      // l8: a library order is judged on its own assistant — filtered in the query, so the row limit never hides one
      let runQuery = admin.from("ai_runs").select("tool,created_at").eq("user_id", order.user_id)
        .gt("created_at", since).in("status", RUN_STATUSES);
      if (order.kind === "library") runQuery = runQuery.in("tool", [...LIBRARY_AI_TOOLS]);
      const runs = await runQuery.order("created_at", { ascending: true }).limit(AI_RUN_EVIDENCE_LIMIT);
      if (runs.error) fail("ai_runs", runs.error.code);
      evidence.aiRuns = ((runs.data ?? []) as Array<{ tool: unknown; created_at: unknown }>)
        .filter((r) => typeof r.tool === "string" && typeof r.created_at === "string")
        .map((r) => ({ tool: r.tool as string, created_at: r.created_at as string }));
      const ledger = await admin.from("points_ledger").select("delta,reason").eq("user_id", order.user_id)
        .in("reason", ["usage", "usage_refund"]).gt("created_at", since).limit(10000);
      if (ledger.error) fail("points_ledger", ledger.error.code);
      let net = 0;
      for (const row of (ledger.data ?? []) as Array<{ delta: unknown }>) if (Number.isSafeInteger(row.delta)) net -= row.delta as number;
      evidence.pointsDebited = Math.max(0, net);
      if (orderIncludesLibrary(order)) {
        const reads = await admin.from("full_text_reads").select("doc_key").eq("user_id", order.user_id)
          .gt("opened_at", since).limit(FULL_TEXT_READ_EVIDENCE_LIMIT);
        if (reads.error) {
          if (MISSING_TABLE.has(reads.error.code ?? "")) evidence.fullTextReads = null;
          else fail("full_text_reads", reads.error.code);
        } else {
          for (const r of (reads.data ?? []) as Array<{ doc_key: unknown }>) if (typeof r.doc_key === "string") docs.add(r.doc_key);
          // A full page of rows with few distinct keys cannot prove ≤ 5: read as "more".
          if ((reads.data ?? []).length >= FULL_TEXT_READ_EVIDENCE_LIMIT) readsCapped = true;
          evidence.fullTextReads = readsCapped ? Math.max(docs.size, MAX_REFUND_FULL_TEXT_READS + 1) : docs.size;
        }
      }
    }
    if (orderMadeSeats(order)) await addSeatHolderUse(admin, order, since, evidence, fail, docs, readsCapped);
  } catch (err) {
    fail("exception", err instanceof Error ? err.message : undefined);
  }
  return evidence;
}

/** Release 30 review: the use of the named holders of the order's seats since paid_at. */
async function addSeatHolderUse(
  admin: SupabaseClient,
  order: { id: string; user_id: string | null; kind: string; item_id?: string | null },
  since: string,
  evidence: RefundEvidence,
  fail: (what: string, code?: string) => void,
  docs: Set<unknown>,
  buyerReadsCapped: boolean,
): Promise<void> {
  const seats = await admin.from("library_seats").select("id").eq("order_id", order.id);
  if (seats.error) {
    if (!MISSING_TABLE.has(seats.error.code ?? "")) fail("library_seats", seats.error.code);
    return;
  }
  const seatIds = ((seats.data ?? []) as Array<{ id: unknown }>).map((s) => s.id).filter((id): id is string => typeof id === "string");
  if (!seatIds.length) return;
  const events = await admin.from("library_seat_events").select("holder_after").in("seat_id", seatIds).not("holder_after", "is", null);
  if (events.error) { fail("library_seat_events", events.error.code); return; }
  const holders = [...new Set(((events.data ?? []) as Array<{ holder_after: unknown }>).map((e) => e.holder_after))]
    .filter((h): h is string => typeof h === "string" && h !== order.user_id);
  if (!holders.length) return;

  const runs = await admin.from("ai_runs").select("tool,created_at").in("user_id", holders)
    .gt("created_at", since).in("status", RUN_STATUSES).in("tool", [...LIBRARY_AI_TOOLS])
    .order("created_at", { ascending: true }).limit(AI_RUN_EVIDENCE_LIMIT);
  if (runs.error) fail("ai_runs (seat holders)", runs.error.code);
  for (const r of (runs.data ?? []) as Array<{ tool: unknown; created_at: unknown }>) {
    if (typeof r.tool === "string" && typeof r.created_at === "string") evidence.aiRuns.push({ tool: r.tool, created_at: r.created_at });
  }

  // the seats' points: the lots whose credit row names a seat of this order
  const credits = await admin.from("points_ledger").select("lot_id").in("ref", seatIds.map((id) => `library_seat:${id}`))
    .eq("reason", "credit").limit(1000);
  if (credits.error) fail("points_ledger (seat lots)", credits.error.code);
  const lotIds = [...new Set(((credits.data ?? []) as Array<{ lot_id: unknown }>).map((c) => c.lot_id))].filter((id): id is string => typeof id === "string");
  if (lotIds.length) {
    const used = await admin.from("points_ledger").select("delta,reason").in("lot_id", lotIds)
      .in("reason", ["usage", "usage_refund"]).gt("created_at", since).limit(10000);
    if (used.error) fail("points_ledger (seat use)", used.error.code);
    let net = 0;
    for (const row of (used.data ?? []) as Array<{ delta: unknown }>) if (Number.isSafeInteger(row.delta)) net -= row.delta as number;
    evidence.pointsDebited += Math.max(0, net);
  }

  if (evidence.fullTextReads === null) return;
  const reads = await admin.from("full_text_reads").select("doc_key").in("user_id", holders)
    .gt("opened_at", since).limit(FULL_TEXT_READ_EVIDENCE_LIMIT);
  if (reads.error) {
    if (MISSING_TABLE.has(reads.error.code ?? "")) evidence.fullTextReads = null;
    else fail("full_text_reads (seat holders)", reads.error.code);
    return;
  }
  for (const r of (reads.data ?? []) as Array<{ doc_key: unknown }>) if (typeof r.doc_key === "string") docs.add(r.doc_key);
  // the buyer's documents and the holders' together; a full page cannot prove ≤ 5
  const capped = buyerReadsCapped || (reads.data ?? []).length >= FULL_TEXT_READ_EVIDENCE_LIMIT;
  evidence.fullTextReads = capped ? Math.max(docs.size, MAX_REFUND_FULL_TEXT_READS + 1) : docs.size;
}
