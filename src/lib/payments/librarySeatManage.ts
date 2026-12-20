/**
 * librarySeatManage.ts — the «مقاعد المكتبة» screen's server half (release 30,
 * track B; owner v9, 16 Dec 2026: decision 3, file 08, OWN16-15).
 *
 *   - the entity's manager (the owner account, or a firm's active managing
 *     partner: library_seat_managed_entity) reads the seats, their holders,
 *     their end dates and the members a seat may go to;
 *   - assigns, replaces or withdraws a holder. Every rule (one holder per
 *     seat, one seat per person per entity at a time, two changes of holder
 *     per period, who may hold one) is decided by the database functions of 20270119_60 under
 *     the entity's lock, with the session user as the actor — never by the
 *     browser;
 *   - reads beside them which price more seats take (owner v10, 19 Dec 2026):
 *     `seatRate` "firm_bundle" | "ladder", the checkout's own answer, or null
 *     when it could not be read — the screen then shows no price;
 *   - and, for the account that buys, the extra seats due for renewal with the
 *     price the checkout will charge (release 33; owner v10, R30 Q9): `renewals`,
 *     null when it could not be read;
 *   - staff read any entity owner's seats (payments.read).
 *
 * Before 20270119_60 runs every answer is «not available yet» (503); any other
 * failure is a 503 too, logged. Never a 500, never a write on a guess.
 * Relative imports only: `node --test` loads it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { readFirmOnRunningBundle } from "./librarySeatCheckout.ts";
import { readSeatRenewals, seatRenewalPriceSar } from "./librarySeatRenewal.ts";

export const SEATS_UNAVAILABLE_AR = "صفحة مقاعد المكتبة غير متاحة الآن، حاول مرة أخرى بعد قليل";
export const SEATS_NOT_MANAGER_AR = "إدارة مقاعد المكتبة لمدير الجهة وحده";
export const SEATS_BAD_REQUEST_AR = "الطلب غير صالح";

const SEAT_ERRORS_AR: Readonly<Record<string, { status: number; error: string }>> = Object.freeze({
  not_found: { status: 404, error: "لم نجد هذا المقعد" },
  not_manager: { status: 403, error: SEATS_NOT_MANAGER_AR },
  closed: { status: 409, error: "انتهت مدة هذا المقعد أو أُغلق، فلا يُسند لأحد" },
  not_eligible: {
    status: 409,
    error: "لا يُسند المقعد لهذا الحساب: يُسند لعضو نشط قَبِل دعوة الجهة، محامٍ أو مستشار قانوني أو من إدارتها القانونية الموثّقة، أو لحساب المكتب نفسه في مكتب المحاماة",
  },
  already_holds: { status: 409, error: "يحمل هذا العضو مقعداً آخر في الجهة نفسها خلال المدة نفسها" },
  limit: { status: 409, error: "استُنفد تغيير صاحب هذا المقعد (مرتان خلال مدته)" },
});

const MISSING = new Set(["PGRST202", "42883", "PGRST205", "42P01"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SeatReply = { status: number; body: Record<string, unknown> };

const unavailable = (): SeatReply => ({ status: 503, body: { error: SEATS_UNAVAILABLE_AR } });

function logFailure(step: string, error: { code?: string } | null | undefined): SeatReply {
  if (!MISSING.has(error?.code ?? "")) console.error(`[library-seats] ${step} failed:`, error?.code ?? "unknown");
  return unavailable();
}

async function overviewOf(admin: SupabaseClient, kind: string, entityId: string): Promise<SeatReply> {
  const { data, error } = await admin.rpc("library_seats_overview", { p_kind: kind, p_entity: entityId });
  if (error) return logFailure("library_seats_overview", error);
  if (!data || typeof data !== "object") return logFailure("library_seats_overview shape", null);
  return { status: 200, body: { overview: data } };
}

/** The entity the actor manages, or null (not a manager); a failure → the reply to send. */
async function managedEntity(admin: SupabaseClient, actorId: string): Promise<{ kind: string; id: string; ownerId: string | null } | null | SeatReply> {
  const { data, error } = await admin.rpc("library_seat_managed_entity", { p_actor: actorId });
  if (error) return logFailure("library_seat_managed_entity", error);
  const row = (Array.isArray(data) ? data[0] : data) as { entity_kind?: unknown; entity_id?: unknown; owner_user_id?: unknown } | null | undefined;
  if (!row) return null;
  if (typeof row.entity_kind !== "string" || typeof row.entity_id !== "string") return logFailure("library_seat_managed_entity shape", null);
  return { kind: row.entity_kind, id: row.entity_id, ownerId: typeof row.owner_user_id === "string" ? row.owner_user_id : null };
}

const isReply = (v: unknown): v is SeatReply => typeof v === "object" && v !== null && "status" in v && "body" in v;

/** `testMode`: the gateway is in test mode, where a test-mode bundle counts (readFirmOnRunningBundle). */
export type SeatPriceCtx = { testMode: boolean };

/** The extra seats due for renewal and their price; [] before 20270122_11 runs, null when they cannot be read. */
async function dueRenewals(admin: SupabaseClient, entity: { kind: string; id: string }, onBundle: boolean | null) {
  const read = await readSeatRenewals(admin, entity);
  if (!read.ok) return read.missing ? [] : null;
  const due = read.seats.filter((s) => s.state === "due" || s.state === "no_price");
  if (due.length > 0 && onBundle === null) return null;
  return due.map((s) => ({ seatId: s.seatId, priceSar: seatRenewalPriceSar(s, onBundle === true), closesOn: s.closesOn }));
}

/** GET: the manager's seats, holders and eligible members. */
export async function readManagedSeats(admin: SupabaseClient, actorId: string, ctx: SeatPriceCtx = { testMode: false }): Promise<SeatReply> {
  try {
    const entity = await managedEntity(admin, actorId);
    if (isReply(entity)) return entity;
    if (!entity) return { status: 403, body: { error: SEATS_NOT_MANAGER_AR } };
    const reply = await overviewOf(admin, entity.kind, entity.id);
    // review (release 30): checkout sells seats to the entity's own account only, so a
    // firm's managing partner manages the seats and is told who buys more
    if (reply.status !== 200) return reply;
    const onBundle = await readFirmOnRunningBundle(admin, entity, ctx);
    const seatRate = onBundle === null ? null : onBundle ? "firm_bundle" : "ladder";
    const canBuy = entity.ownerId === actorId;
    return { status: 200, body: { ...reply.body, canBuy, seatRate, renewals: canBuy ? await dueRenewals(admin, entity, onBundle) : [] } };
  } catch (err) {
    console.error("[library-seats] read threw:", err instanceof Error ? err.name : "unknown");
    return unavailable();
  }
}

/** POST {action: "assign", seatId, holderUserId} | {action: "withdraw", seatId}: then the fresh overview. */
export async function changeSeat(admin: SupabaseClient, actorId: string, raw: unknown, ctx: SeatPriceCtx = { testMode: false }): Promise<SeatReply> {
  const body = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const { action, seatId, holderUserId } = body;
  if (typeof seatId !== "string" || !UUID.test(seatId)) return { status: 400, body: { error: SEATS_BAD_REQUEST_AR } };
  if (action === "assign" && (typeof holderUserId !== "string" || !UUID.test(holderUserId))) {
    return { status: 400, body: { error: SEATS_BAD_REQUEST_AR } };
  }
  if (action !== "assign" && action !== "withdraw") return { status: 400, body: { error: SEATS_BAD_REQUEST_AR } };
  try {
    const call = action === "assign"
      ? await admin.rpc("library_seat_assign", { p_actor: actorId, p_seat: seatId, p_holder: holderUserId })
      : await admin.rpc("library_seat_withdraw", { p_actor: actorId, p_seat: seatId });
    if (call.error) return logFailure(`library_seat_${action}`, call.error);
    const answer = (call.data ?? {}) as { ok?: unknown; error?: unknown };
    if (answer.ok !== true) {
      const known = typeof answer.error === "string" && Object.hasOwn(SEAT_ERRORS_AR, answer.error) ? SEAT_ERRORS_AR[answer.error] : null;
      if (!known) return logFailure(`library_seat_${action} answer`, null);
      return { status: known.status, body: { error: known.error } };
    }
    const fresh = await readManagedSeats(admin, actorId, ctx);
    return fresh.status === 200 ? { status: 200, body: { ...fresh.body, done: action } } : { status: 200, body: { done: action } };
  } catch (err) {
    console.error("[library-seats] change threw:", err instanceof Error ? err.name : "unknown");
    return unavailable();
  }
}

/** Staff: the seats of the entity a user owns (library_seat_entity_of); 404 when they own none. */
export async function readSeatsAsStaff(admin: SupabaseClient, ownerUserId: unknown): Promise<SeatReply> {
  if (typeof ownerUserId !== "string" || !UUID.test(ownerUserId)) return { status: 400, body: { error: SEATS_BAD_REQUEST_AR } };
  try {
    const { data, error } = await admin.rpc("library_seat_entity_of", { p_owner: ownerUserId });
    if (error) return logFailure("library_seat_entity_of", error);
    const row = (Array.isArray(data) ? data[0] : data) as { entity_kind?: unknown; entity_id?: unknown } | null | undefined;
    if (!row) return { status: 404, body: { error: "لا يملك هذا الحساب جهة لها مقاعد مكتبة" } };
    if (typeof row.entity_kind !== "string" || typeof row.entity_id !== "string") return logFailure("library_seat_entity_of shape", null);
    return await overviewOf(admin, row.entity_kind, row.entity_id);
  } catch (err) {
    console.error("[library-seats] staff read threw:", err instanceof Error ? err.name : "unknown");
    return unavailable();
  }
}
