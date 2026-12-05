/**
 * libraryCounterServer.ts — l26 (review): the app's ONE reader of
 * public.library_counter_public() (20261220_40, service role only).
 *
 * The SQL is volatile: every call ticks both counters (an advisory lock, a
 * count across several tables, maybe a stored step, an UPDATE). So the public
 * route (GET /api/v1/public/library-counter), the offers (offersServer.ts) and
 * «مساعد نظامي» (feedServer.ts) all read this one cached copy: one database
 * call a minute per server process (PM2 runs one instance,
 * ecosystem.config.js), and every surface shows the same number.
 *
 * A failure is logged once per process and read as null; the callers hide the
 * number (the route answers nulls with no-store). Display only: no seat is
 * ever decided from this number.
 */

import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { createLibraryCounterReader, type LibraryCounterReply } from "@/lib/marketing/libraryCounter";

let failureLogged = false;

function failureDetail(reason: unknown): string {
  if (reason instanceof Error) return reason.message;
  if (typeof reason === "object" && reason !== null) {
    const r = reason as { code?: unknown; message?: unknown };
    return `${String(r.code ?? "")} ${String(r.message ?? "")}`.trim();
  }
  return String(reason);
}

export const readLibraryCounter = createLibraryCounterReader({
  call: async () => {
    const db = await createServiceClient();
    return db.rpc("library_counter_public");
  },
  onFailure: (reason) => {
    if (failureLogged) return;
    failureLogged = true;
    console.error("[library-counter] library_counter_public failed:", failureDetail(reason));
  },
});

/** The founder counter from that one copy; null when it cannot be read. */
export async function readFounderCounter(): Promise<LibraryCounterReply["founder"]> {
  return (await readLibraryCounter())?.founder ?? null;
}
