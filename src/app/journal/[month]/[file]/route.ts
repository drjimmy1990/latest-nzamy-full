import { NextRequest, NextResponse } from "next/server";
import { mimeForMediaKey, storageKeyForSegments } from "@/lib/journal/journalAgent";
import { downloadJournalMedia } from "@/lib/journal/journalAgentServer";

/**
 * GET /journal/<YYYY-MM>/<file> — a journal picture the owner's agent
 * uploaded (batch l22). Files shipped with the site under public/journal/
 * are served by Next before this route runs (a public file wins), and the
 * static segment /journal/issues/… wins over [month]; so this route only
 * sees names that are not site files, and reads them from the private
 * Storage bucket journal-media.
 *
 * Both segments must form a path the database accepts
 * (/journal/<YYYY-MM>/<[a-z0-9_]{1,80}>.(webp|png|jpg)); anything else is a
 * 404. Names carry the hash of their bytes, so a found picture is cached for
 * a year; a miss is never cached (it may be uploaded a minute later).
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function notFound() {
  return new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" } });
}

export async function GET(_request: NextRequest, { params }: { params: Promise<{ month: string; file: string }> }) {
  const { month, file } = await params;
  const key = storageKeyForSegments(month, file);
  const mime = key ? mimeForMediaKey(key) : null;
  if (!key || !mime) return notFound();
  const got = await downloadJournalMedia(key);
  if (!got || got.mime !== mime) return notFound();
  return new NextResponse(Buffer.from(got.bytes), {
    status: 200,
    headers: {
      "Content-Type": mime,
      "Content-Length": String(got.bytes.byteLength),
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
