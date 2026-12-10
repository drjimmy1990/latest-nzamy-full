/**
 * A-03 (profile audit 2026-12-10): a consultation the lawyer booked himself
 * (a walk-in — the requester is the lawyer) shows the client typed into the
 * booking (`service_requests.requester`), never the lawyer's own name, email
 * or phone. Applied after `hydrateConsultations`, which prefers the
 * requester's profile.
 *
 * For a walk-in the three fields come from the booking alone: a field the
 * booking did not carry, or a booking that could not be read, gives the
 * generic name and no contact — never the profile values.
 *
 * `walkInClientFields` is pure (relative imports only) so `node --test` loads it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { GENERIC_CLIENT_NAME, isWalkInConsultation } from "./[id]/convert/convertConsultationCore.ts";
import type { ConsultationExtras, ConsultationRow } from "./_shared";

export interface WalkInClientFields {
  clientName: string;
  clientEmail: string | null;
  clientPhone: string | null;
}

/** The client of a walk-in, from the booking's `requester` jsonb (null when unreadable). */
export function walkInClientFields(requester: unknown): WalkInClientFields {
  const r = requester && typeof requester === "object" ? (requester as Record<string, unknown>) : {};
  const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
  return {
    clientName: text(r.name) ?? GENERIC_CLIENT_NAME,
    clientEmail: text(r.email),
    clientPhone: text(r.phone),
  };
}

/** Rows whose client must be read from the booking, not the requester's profile. */
export function walkInRows<T extends Pick<ConsultationRow, "requester_user_id" | "lawyer_user_id">>(rows: readonly T[]): T[] {
  return rows.filter((r) => isWalkInConsultation({ requesterUserId: r.requester_user_id, lawyerUserId: r.lawyer_user_id }));
}

/**
 * Overrides the client fields of every walk-in row in `extras` (in place, and
 * returned) with the booking's typed client. One RLS-scoped read, only when
 * the page holds a walk-in.
 */
export async function withWalkInClients(
  supabase: SupabaseClient,
  rows: readonly ConsultationRow[],
  extras: Map<string, ConsultationExtras>,
): Promise<Map<string, ConsultationExtras>> {
  const walkIns = walkInRows(rows);
  if (walkIns.length === 0) return extras;
  const requestIds = [...new Set(walkIns.map((r) => r.request_id))];
  const { data, error } = await supabase.from("service_requests").select("id, requester").in("id", requestIds);
  if (error) {
    console.error("[lawyer/consultations/_walkInClient] booking read failed:", error.message, error.code);
  }
  const requesterById = new Map<string, unknown>();
  for (const r of (error ? [] : data ?? []) as Array<{ id: string; requester: unknown }>) {
    requesterById.set(r.id, r.requester);
  }
  for (const row of walkIns) {
    extras.set(row.id, { ...(extras.get(row.id) ?? {}), ...walkInClientFields(requesterById.get(row.request_id) ?? null) });
  }
  return extras;
}
