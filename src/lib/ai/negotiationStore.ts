/**
 * negotiationStore.ts — the negotiations of «مفاوض العقود» as their page reads, saves and deletes them, behind
 * /api/v1/ai/negotiations. One row of contract_negotiations (20270123_10) each, whose id is also the
 * conversation its rounds run in (ai_runs).
 *
 * Every query carries the session's own user id: another's negotiation is the same 404 as none. A write names
 * the version it was made on, so an old tab changes nothing. Never throws, never logs a text.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { AI_RUN_HIDE_CLEARS } from "./aiHistory.ts";
import { readStaffRoleSafe } from "./sayeghV2Platform.ts";
import { checkSheet, isNegotiationInput, NEGOTIATION_OPEN, ROUNDS_MAX, type Sheet } from "../contracts/negotiation.ts";

export const NEGOTIATIONS_MAX = 30;
export const NEGOTIATION_TOOL = "contract-negotiator";
export const STORE_COPY = {
  notFound: "غير موجود",
  notReady: "المفاوضات غير متاحة بعد على هذه المنصة",
  loadFailed: "تعذّر تحميل المفاوضة — حاول بعد قليل",
  saveFailed: "تعذّر الحفظ الآن — حاول بعد قليل",
  deleteFailed: "تعذّر الحذف — حاول مرة أخرى",
  stale: "عُدّلت هذه المفاوضة في نافذة أخرى — حدّث الصفحة لترى آخر نسخة",
  gone: "لم تعد هذه المفاوضة محفوظة — حدّث الصفحة",
  full: `لديك ${NEGOTIATIONS_MAX.toLocaleString("ar-SA")} مفاوضة، وهي أقصى ما يُحفظ — احذف واحدة انتهت`,
  working: "جولة من هذه المفاوضة قيد التجهيز — احذفها بعد اكتمالها",
  invalid: "طلب غير صالح",
} as const;

type Fields = Record<string, unknown>;
export interface StoreReply<B = Fields> { status: number; body: B | { error: string; code?: string } }
export interface NegotiationLine { id: string; party: string; other: string; contract_type: string; updatedAt: string; open: number; agreed: number; total: number }
export interface NegotiationRound { runId: string; round: number; asked: Array<{ id: string; title: string; theirs: string }>; output: Fields; citations: unknown[] }
export interface NegotiationView {
  id: string;
  sheet: Sheet;
  rev: number;
  rounds: NegotiationRound[];
  running: { runId: string; round: number } | null;
  nextRound: number;
}

const TABLE = "contract_negotiations";
const MISSING_TABLE = new Set(["42P01", "PGRST205"]);
type DbError = { code?: string } | null;

function failed(what: string, error: DbError, copy: string): { status: number; body: { error: string; code?: string } } {
  if (error?.code && MISSING_TABLE.has(error.code)) return { status: 503, body: { error: STORE_COPY.notReady, code: "not_ready" } };
  console.error(`[ai/negotiations] ${what} failed:`, error?.code ?? "error");
  return { status: 503, body: { error: copy } };
}
const refused = (status: number, error: string, code?: string) => ({ status, body: { error, ...(code ? { code } : {}) } });
const rowsOf = (data: unknown): Fields[] => (Array.isArray(data) ? (data as Fields[]) : data ? [data as Fields] : []);

/** Until the owner opens it (NEGOTIATION_OPEN), the super admin alone. */
export const mayNegotiate = async (admin: SupabaseClient, userId: string): Promise<boolean> =>
  NEGOTIATION_OPEN || (await readStaffRoleSafe(admin, userId)) === "super_admin";

export async function listNegotiations(admin: SupabaseClient, userId: string): Promise<StoreReply<{ negotiations: NegotiationLine[] }>> {
  const { data, error } = await admin.from(TABLE).select("id, sheet, updated_at").eq("user_id", userId).order("updated_at", { ascending: false }).limit(NEGOTIATIONS_MAX);
  if (error) return failed("list", error, STORE_COPY.loadFailed);
  const negotiations = rowsOf(data).map((r): NegotiationLine => {
    const sheet = r.sheet as Sheet;
    const count = (status: string) => sheet.issues.filter((i) => i.status === status).length;
    return { id: String(r.id), party: sheet.party, other: sheet.other, contract_type: sheet.contract_type, updatedAt: String(r.updated_at), open: count("open"), agreed: count("agreed"), total: sheet.issues.length };
  });
  return { status: 200, body: { negotiations } };
}

export async function createNegotiation(admin: SupabaseClient, userId: string, body: unknown): Promise<StoreReply<{ id: string; rev: number }>> {
  const checked = checkSheet((body as Fields | null)?.sheet);
  if (!checked.ok) return refused(422, checked.error);
  const kept = await admin.from(TABLE).select("id").eq("user_id", userId).limit(NEGOTIATIONS_MAX);
  if (kept.error) return failed("count", kept.error, STORE_COPY.saveFailed);
  if (rowsOf(kept.data).length >= NEGOTIATIONS_MAX) return refused(409, STORE_COPY.full, "full");
  const { data, error } = await admin.from(TABLE).insert({ user_id: userId, sheet: checked.sheet }).select("id, rev").single();
  const [row] = rowsOf(data);
  if (error || !row) return failed("create", error, STORE_COPY.saveFailed);
  return { status: 201, body: { id: String(row.id), rev: Number(row.rev) } };
}

/** The negotiation with its rounds. A round that cannot be read is a failure, never «no round yet»: the first one is paid. */
export async function readNegotiation(admin: SupabaseClient, userId: string, id: string): Promise<StoreReply<NegotiationView>> {
  const [kept, runs] = await Promise.all([
    admin.from(TABLE).select("id, sheet, rev").eq("user_id", userId).eq("id", id).limit(1),
    admin.from("ai_runs").select("id, status, input, output, citations").eq("user_id", userId).eq("tool", NEGOTIATION_TOOL).eq("conversation_id", id)
      .in("status", ["running", "review", "succeeded"]).order("created_at", { ascending: true }).limit(ROUNDS_MAX + 1),
  ]);
  if (kept.error || runs.error) return failed("read", kept.error ?? runs.error, STORE_COPY.loadFailed);
  const [row] = rowsOf(kept.data);
  if (!row) return refused(404, STORE_COPY.notFound);
  const mine = rowsOf(runs.data).flatMap((r) => (isNegotiationInput(r.input) ? [{ ...r, input: r.input }] : [])) as Array<Fields & { input: Fields }>;
  const rounds = mine.filter((r) => r.status === "succeeded").map((r): NegotiationRound => ({
    runId: String(r.id),
    round: Number(r.input.round),
    asked: (r.input.issues as Array<{ id: string; title: string; theirs: string }>).map(({ id: issue, title, theirs }) => ({ id: issue, title, theirs })),
    output: (r.output ?? {}) as Fields,
    citations: Array.isArray(r.citations) ? r.citations : [],
  }));
  const working = mine.find((r) => r.status !== "succeeded");
  return {
    status: 200,
    body: {
      id, sheet: row.sheet as Sheet, rev: Number(row.rev), rounds,
      running: working ? { runId: String(working.id), round: Number(working.input.round) } : null,
      nextRound: rounds.length + 1,
    },
  };
}

export async function saveNegotiation(admin: SupabaseClient, userId: string, id: string, body: unknown): Promise<StoreReply<{ rev: number }>> {
  const { sheet, rev } = (body ?? {}) as Fields;
  if (!Number.isInteger(rev)) return refused(422, STORE_COPY.invalid);
  const checked = checkSheet(sheet);
  if (!checked.ok) return refused(422, checked.error);
  const next = (rev as number) + 1;
  const { data, error } = await admin.from(TABLE).update({ sheet: checked.sheet, rev: next, updated_at: new Date().toISOString() }).eq("user_id", userId).eq("id", id).eq("rev", rev).select("id");
  if (error) return failed("save", error, STORE_COPY.saveFailed);
  if (rowsOf(data).length > 0) return { status: 200, body: { rev: next } };
  const there = await admin.from(TABLE).select("id").eq("user_id", userId).eq("id", id).limit(1);
  if (there.error) return failed("save", there.error, STORE_COPY.saveFailed);
  return rowsOf(there.data).length > 0 ? refused(409, STORE_COPY.stale, "stale") : refused(404, STORE_COPY.gone, "stale");
}

/** The sheet of a conversation whose runs are being deleted. True when it is gone, or never was. */
export async function deleteSheet(admin: SupabaseClient, userId: string, id: string): Promise<boolean> {
  const { error } = await admin.from(TABLE).delete().eq("user_id", userId).eq("id", id);
  if (!error || (error.code && MISSING_TABLE.has(error.code))) return true;
  console.error("[ai/negotiations] delete failed:", error.code);
  return false;
}

/** The sheet first: if clearing the runs then fails, their line in «سجلّي» is still there to delete. */
export async function deleteNegotiation(admin: SupabaseClient, userId: string, id: string): Promise<StoreReply<{ ok: true }>> {
  const [kept, working] = await Promise.all([
    admin.from(TABLE).select("id").eq("user_id", userId).eq("id", id).limit(1),
    admin.from("ai_runs").select("id").eq("user_id", userId).eq("tool", NEGOTIATION_TOOL).eq("conversation_id", id).in("status", ["running", "review"]).limit(1),
  ]);
  if (kept.error || working.error) return failed("read before delete", kept.error ?? working.error, STORE_COPY.deleteFailed);
  if (rowsOf(kept.data).length === 0) return refused(404, STORE_COPY.notFound);
  if (rowsOf(working.data).length > 0) return refused(409, STORE_COPY.working, "working");
  if (!(await deleteSheet(admin, userId, id))) return refused(503, STORE_COPY.deleteFailed);
  const { error } = await admin.from("ai_runs").update({ user_hidden_at: new Date().toISOString(), ...AI_RUN_HIDE_CLEARS })
    .eq("user_id", userId).eq("tool", NEGOTIATION_TOOL).eq("conversation_id", id).neq("status", "running").is("user_hidden_at", null);
  return error ? failed("clearing its rounds", error, STORE_COPY.deleteFailed) : { status: 200, body: { ok: true } };
}
