/**
 * exportLogClient.ts — the browser half of the library's export log (owner
 * v10, 19 Dec 2026, R30 Q22). Every copy, download and share button of the
 * library calls logLibraryExport once with what it took; the readers watch the
 * print command and selected text through watchReaderExports (PrintWatermark).
 * Only counts and the document's address name leave the browser. It never
 * waits, never throws and never stops the action; the server ignores a guest.
 */
import { exportDocFromPath, type LibraryExportKind, type LibraryExportSource } from "@/lib/library/exportLog";

export function logLibraryExport(
  kind: LibraryExportKind,
  took: { chars?: number; items?: number; source?: LibraryExportSource } = {},
): void {
  try {
    const doc = took.source ? { source: took.source, ref: "" } : exportDocFromPath(window.location.pathname);
    void fetch("/api/library/export-log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, ...doc, items: took.items ?? 1, chars: took.chars ?? 0 }),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // the log is never worth a failed copy
  }
}

/** Typed text (a note, a search box) is the reader's own, not the library's. */
function inOwnText(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("input, textarea, [contenteditable='true']") !== null;
}

/** Print (the button or the keyboard) and selected text, on a reader page. Returns the clean-up. */
export function watchReaderExports(): () => void {
  let lastPrint = 0;
  const onPrint = () => {
    // Some browsers announce one print twice.
    if (Date.now() - lastPrint < 2_000) return;
    lastPrint = Date.now();
    logLibraryExport("print");
  };
  const onCopy = (e: ClipboardEvent) => {
    if (inOwnText(e.target)) return;
    const chars = window.getSelection()?.toString().trim().length ?? 0;
    if (chars > 0) logLibraryExport("selection", { chars });
  };
  window.addEventListener("beforeprint", onPrint);
  document.addEventListener("copy", onCopy);
  return () => {
    window.removeEventListener("beforeprint", onPrint);
    document.removeEventListener("copy", onCopy);
  };
}
