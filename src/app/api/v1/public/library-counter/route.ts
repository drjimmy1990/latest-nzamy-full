import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { parseLibraryCounter, type LibraryCounterReply } from "@/lib/marketing/libraryCounter";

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
 * Cache (owner: 60–120 s): `public, max-age=60, s-maxage=120`, plus one
 * in-process copy for 60 s (PM2 runs one instance, ecosystem.config.js), so a
 * burst of visitors makes one database call a minute. A newer answer only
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
const MEMO_MS = 60_000;

let memo: { at: number; body: LibraryCounterReply } | null = null;
let failureLogged = false;

export async function GET() {
  const now = Date.now();
  if (memo && now - memo.at < MEMO_MS) {
    return NextResponse.json(memo.body, { status: 200, headers: OK_HEADERS });
  }
  try {
    const supabase = await createServiceClient();
    const { data, error } = await supabase.rpc("library_counter_public");
    if (error) {
      if (!failureLogged) {
        failureLogged = true;
        console.error("[library-counter GET] library_counter_public failed:", error.code, error.message);
      }
      return NextResponse.json({ library: null, founder: null }, { status: 200, headers: FAIL_HEADERS });
    }
    const body = parseLibraryCounter(data);
    if (body.library === null && body.founder === null) {
      return NextResponse.json(body, { status: 200, headers: FAIL_HEADERS });
    }
    memo = { at: now, body };
    return NextResponse.json(body, { status: 200, headers: OK_HEADERS });
  } catch (err) {
    if (!failureLogged) {
      failureLogged = true;
      console.error("[library-counter GET] failed:", err instanceof Error ? err.message : err);
    }
    return NextResponse.json({ library: null, founder: null }, { status: 200, headers: FAIL_HEADERS });
  }
}
