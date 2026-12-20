/**
 * exportLogServer.ts — writes one library copy / print / download to
 * public.library_export_log (20270122_30) with the service client. FAILS OPEN:
 * a missing function (the migration not applied yet) or any error loses that
 * count and nothing else; it never throws and logs the error code only.
 */
import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { isMigrationMissing } from "@/lib/library/securityLockAdmin";
import { isSupabaseMode } from "@/lib/runtimeMode";
import type { LibraryExportEntry } from "@/lib/library/exportLog";

const TIMEOUT_MS = 4_000;
let missingLogged = false;

export async function recordLibraryExport(userId: string, entry: LibraryExportEntry): Promise<void> {
  if (!isSupabaseMode) return;
  try {
    const service = await createServiceClient();
    const { error } = await service
      .rpc("library_export_record", {
        p_user: userId,
        p_kind: entry.kind,
        p_source: entry.source,
        p_ref: entry.ref,
        p_items: entry.items,
        p_chars: entry.chars,
      })
      .abortSignal(AbortSignal.timeout(TIMEOUT_MS));
    if (!error) return;
    if (isMigrationMissing(error.code)) {
      if (!missingLogged) console.warn("[library-export-log] 20270122_30 is not applied; exports are not recorded");
      missingLogged = true;
      return;
    }
    console.error("[library-export-log] record failed:", error.code);
  } catch (err) {
    console.error("[library-export-log] record threw:", err instanceof Error ? err.name : "error");
  }
}
