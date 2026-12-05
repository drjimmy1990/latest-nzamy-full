import { NextResponse } from "next/server";
import { readLibraryCounter } from "@/lib/marketing/libraryCounterServer";

/**
 * GET /api/v1/public/library-counter → `{ library: { count } | null,
 * founder: { count, cap } | null }` — public (owner package v4.5, file 04 §1,
 * TC-19; batch l21).
 *
 * The numbers are public.library_counter_public() (20261220_40, service role
 * only): the rule, the stored 48-hour steps, the crossover and the
 * never-lower guarantee all live in SQL, so every visitor and every refresh
 * sees the same number. Only the two counts and the seat capacity leave the
 * server — never the real count, the offset or the steps.
 *
 * Cache (owner: 60–120 s): `public, max-age=60, s-maxage=120`, plus the
 * process's one in-memory copy for 60 s — l26: kept in libraryCounterServer.ts
 * and shared with the offers and «مساعد نظامي», so a burst of visitors and
 * every other surface make one database call a minute. A newer answer only
 * replaces the copy, and the SQL never answers lower, so a refresh never
 * shows a smaller number.
 *
 * Never an error status: before the migration runs, or on any failure, the
 * answer is `{ library: null, founder: null }` with 200 and no-store — the
 * band hides itself; no number is ever typed in here.
 *
 * `force-dynamic`: computed per request (no build-time bake).
 */
export const dynamic = "force-dynamic";

const OK_HEADERS = { "Cache-Control": "public, max-age=60, s-maxage=120" };
const FAIL_HEADERS = { "Cache-Control": "no-store" };

export async function GET() {
  const body = await readLibraryCounter();
  if (!body) {
    return NextResponse.json({ library: null, founder: null }, { status: 200, headers: FAIL_HEADERS });
  }
  return NextResponse.json(body, { status: 200, headers: OK_HEADERS });
}
