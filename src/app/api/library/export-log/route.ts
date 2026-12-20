import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { parseExportLogBody } from "@/lib/library/exportLog";
import { recordLibraryExport } from "@/lib/library/exportLogServer";

/**
 * POST /api/library/export-log — owner v10 (19 Dec 2026), R30 Q22: a copy,
 * print, download or shared image the reader just took from the library.
 * Body: { kind, source, ref, items, chars } and nothing else (exportLog.ts):
 * counts and the document's address name, never its text.
 *
 * The account is the session's. A guest, a body that is not the five fields and
 * a log that cannot be written all get the same quiet 204: the reader's copy
 * already happened, and this call must never disturb it.
 */

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const entry = parseExportLogBody(await request.json().catch(() => null));
    if (entry) {
      const supabase = await createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (user) await recordLibraryExport(user.id, entry);
    }
  } catch (err) {
    console.error("[library-export-log] threw:", err instanceof Error ? err.name : "error");
  }
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "private, no-store" } });
}
