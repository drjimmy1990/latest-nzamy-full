/**
 * Named library seats as one more way into the full library (release 30,
 * track B; owner v9, 16 Dec 2026: decision 3 / OWN16-08 / OWN16-15).
 *
 * A seat an entity bought opens the library to the ONE person it names, as
 * the library pass it stands for (lib-q1 / lib-q2 / lib-annual). The database
 * decides it (public.library_seat_plan_refs, 20270119_60: paid order, inside
 * the period, not closed, the holder still an eligible member); this file only
 * reads that answer and adds it to the grants. Nothing that opened the library
 * before changes.
 *
 * Pure (no "@/…" imports) so node --test loads it.
 */

/** The passes a seat can stand for. */
export const SEAT_PLAN_REFS = Object.freeze(["lib-q1", "lib-q2", "lib-annual"] as const);

const KNOWN: ReadonlySet<string> = new Set(SEAT_PLAN_REFS);

/** The RPC's answer (text[]): only the three known passes, once each; anything else is no seat. */
export function parseSeatPlanRefs(data: unknown): string[] {
  if (!Array.isArray(data)) return [];
  const out: string[] = [];
  for (const r of data) if (typeof r === "string" && KNOWN.has(r) && !out.includes(r)) out.push(r);
  return out;
}

/**
 * The grants' plan refs with the seats' added. `grants` null = the grant read
 * failed (callers treat it as no grant); it stays null unless a seat answers.
 * `seats` null = the seat read failed: no seat, the grants answer alone.
 */
export function mergeSeatPlanRefs(grants: string[] | null, seats: string[] | null): string[] | null {
  const extra = seats ?? [];
  if (grants === null) return extra.length > 0 ? [...extra] : null;
  const out = [...grants];
  for (const r of extra) if (!out.includes(r)) out.push(r);
  return out;
}
