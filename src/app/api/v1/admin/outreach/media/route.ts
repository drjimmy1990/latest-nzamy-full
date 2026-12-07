import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { OUTREACH_IMAGE_MAX_BYTES, sniffOutreachImage } from "@/lib/outreach/zernioOutreach";
import { OUTREACH_MEDIA_BUCKET, logOutreachDbError } from "@/lib/outreach/campaignCore";

/**
 * POST /api/v1/admin/outreach/media — multipart `file`: a campaign's header
 * image. JPEG or PNG by its BYTES (never its name or Content-Type), ≤ 5 MB
 * (WhatsApp's image limit). Stored in the public bucket `outreach-media` at
 * headers/<uuid>.<ext>; answers { url } — the public link sent with each
 * message as headerMedia.link (Meta fetches it, so it must be public).
 *
 * outreach.manage; audited (no file name: it may carry a person's name).
 */

export const dynamic = "force-dynamic";

/** Multipart framing around the file. */
const MULTIPART_ALLOWANCE = 64 * 1024;
const TOO_BIG_AR = "حجم الصورة يتجاوز ٥ ميجابايت";

export async function POST(request: NextRequest) {
  try {
    const gate = await requireStaff("outreach.manage");
    if (!gate.ok) return gate.response;

    // Refuse an oversized or undeclared body before buffering it.
    const rawLength = (request.headers.get("content-length") ?? "").trim();
    if (!/^\d+$/.test(rawLength)) return NextResponse.json({ error: "حجم الطلب غير معروف" }, { status: 411 });
    if (Number(rawLength) > OUTREACH_IMAGE_MAX_BYTES + MULTIPART_ALLOWANCE) {
      return NextResponse.json({ error: TOO_BIG_AR }, { status: 413 });
    }

    let file: File | null = null;
    try {
      const form = await request.formData();
      const value = form.get("file");
      file = value instanceof File ? value : null;
    } catch {
      return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 });
    }
    if (!file) return NextResponse.json({ error: "لم يُرفق ملف" }, { status: 400 });
    if (file.size > OUTREACH_IMAGE_MAX_BYTES) return NextResponse.json({ error: TOO_BIG_AR }, { status: 413 });
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.byteLength === 0) return NextResponse.json({ error: "الملف فارغ" }, { status: 400 });
    if (bytes.byteLength > OUTREACH_IMAGE_MAX_BYTES) return NextResponse.json({ error: TOO_BIG_AR }, { status: 413 });
    const kind = sniffOutreachImage(bytes);
    if (!kind) return NextResponse.json({ error: "الصورة يجب أن تكون JPEG أو PNG" }, { status: 415 });

    const path = `headers/${randomUUID()}.${kind.ext}`;
    const admin = await createServiceClient();
    const up = await admin.storage
      .from(OUTREACH_MEDIA_BUCKET)
      .upload(path, bytes, { contentType: kind.mime, upsert: false, cacheControl: "31536000" });
    if (up.error) {
      logOutreachDbError("admin/outreach/media POST", up.error);
      return NextResponse.json({ error: "تعذّر رفع الصورة. أعد المحاولة." }, { status: 500 });
    }
    const url = admin.storage.from(OUTREACH_MEDIA_BUCKET).getPublicUrl(path).data.publicUrl;

    await logAdminAction({
      actorId: gate.userId,
      action: "outreach_media_uploaded",
      targetType: "outreach_media",
      targetId: path,
      after: { bytes: bytes.byteLength, mime: kind.mime },
    });

    return NextResponse.json({ url }, { status: 201 });
  } catch (err) {
    console.error("[admin/outreach/media POST] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر رفع الصورة." }, { status: 500 });
  }
}
