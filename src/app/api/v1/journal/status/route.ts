import { NextResponse } from "next/server";
import { loadJournalStatus } from "@/lib/journal/journalServer";

/**
 * GET /api/v1/journal/status — is «المجلة التشريعية» open, and which is its
 * newest approved issue (batch l21-journal; delivery 30 Nov §1.5).
 *
 * Read by the places that show the journal only while its switch is on: the
 * top bar's «المعرفة القانونية» menu, the lawyer / business menu row
 * («المجلة التشريعية» in place of «راصد التشريعات») and the /laws card
 * «العدد الجديد». Nothing personal and nothing a visitor may not see (the
 * switch, an approved issue's id, title, month and cover), so it may be
 * cached publicly for a minute. Any failure → {enabled:false}: a doubt
 * never shows the journal.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const status = await loadJournalStatus();
    return NextResponse.json(status, { headers: { "Cache-Control": "public, max-age=60, s-maxage=60" } });
  } catch {
    return NextResponse.json({ enabled: false, latest: null }, { headers: { "Cache-Control": "no-store" } });
  }
}
