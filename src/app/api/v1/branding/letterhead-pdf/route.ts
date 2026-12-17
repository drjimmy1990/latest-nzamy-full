import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { BRANDING_FILES_BUCKET } from "@/lib/branding/brandingAssets";
import { readVaultForPrint, resolveBrandingCaller } from "@/lib/branding/brandingServer";
import { LETTERHEAD_PDF_FAILED_AR, letterheadPdfAnswer, type LetterheadPdfAnswer } from "@/lib/branding/letterheadPdfExport";
import { letterheadPrinterReady, printSeeThrough } from "@/lib/branding/letterheadPdfServer";
import { rateLimit } from "@/lib/rateLimit";

/**
 * POST /api/v1/branding/letterhead-pdf?scope=lawyer|firm   { blocks: DocBlock[] }
 * (W-11, owner v9 decision 4, 16 Dec 2026): the document as a PDF on the
 * office's own uploaded letterhead, between the margins it chose.
 *
 * The same gate as every letterhead print: `letterhead.print`, then the session
 * read of the vault; the service role downloads only the path that read vouched
 * for. The text is printed and returned: never stored, never logged, never
 * cached. letterheadPdfExport.ts holds the decision.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const NO_STORE = { "Cache-Control": "no-store" };
/** 400,000 characters of Arabic as UTF-8 JSON, with room for the envelope. */
const MAX_BODY_BYTES = 1_200_000;

function refuse(status: number, error: string, headers: Record<string, string> = {}) {
  return NextResponse.json({ error }, { status, headers: { ...NO_STORE, ...headers } });
}

export async function POST(request: NextRequest) {
  const caller = await resolveBrandingCaller(request.nextUrl.searchParams.get("scope"), "letterhead.print");
  if (!caller.ok) return caller.response;
  const { supabase, user, owner } = caller;

  const limit = rateLimit(`letterhead-pdf:${user.id}`, { limit: 10, windowMs: 60_000 });
  if (!limit.ok) return refuse(429, "طلبات كثيرة. أعد المحاولة بعد دقيقة.", { "Retry-After": String(limit.retryAfterSec) });

  const rawLength = (request.headers.get("content-length") ?? "").trim();
  if (!/^\d+$/.test(rawLength)) return refuse(411, "حجم الطلب غير معروف");
  if (Number(rawLength) > MAX_BODY_BYTES) return refuse(413, "المستند أطول من المسموح به في ملف واحد.");
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return refuse(400, "طلب غير صالح");
  }

  let answer: LetterheadPdfAnswer;
  try {
    answer = await letterheadPdfAnswer(owner, body, {
      read: () => readVaultForPrint(supabase, owner),
      download: async (path) => {
        const service = await createServiceClient();
        const { data, error } = await service.storage.from(BRANDING_FILES_BUCKET).download(path);
        return error || !data ? null : new Uint8Array(await data.arrayBuffer());
      },
      ready: letterheadPrinterReady,
      render: printSeeThrough,
    });
  } catch (err) {
    console.error("[branding/letterhead-pdf] export failed:", err instanceof Error ? err.name : "error");
    return refuse(500, LETTERHEAD_PDF_FAILED_AR);
  }
  if (answer.status !== 200) return refuse(answer.status, answer.error);

  return new NextResponse(new Blob([answer.bytes as BlobPart], { type: "application/pdf" }), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="document.pdf"',
      "X-Content-Type-Options": "nosniff",
      ...NO_STORE,
    },
  });
}
