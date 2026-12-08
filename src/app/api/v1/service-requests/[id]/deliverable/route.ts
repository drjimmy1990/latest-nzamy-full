import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { isAuthUnavailable, authUnavailableResponse } from "@/lib/auth/apiAuth";
import { mayDownloadRequestFiles } from "@/lib/requestFileAccess";
import { platformStaffStandingOf } from "@/lib/access-control";
import { STAFF_CHECK_UNAVAILABLE_AR } from "@/lib/auth/staffDecision";
import { fileFolderOwner, isPathInOwnerFolder } from "@/lib/storagePathOwnership";
import { openableLink } from "@/lib/attachments/inlineSafety";

/**
 * GET /api/v1/service-requests/[id]/deliverable
 * Returns a short-lived signed URL for the order's deliverable.
 * The caller must own the order, be its assignee, or be an admin.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (isAuthUnavailable(user, authError)) return authUnavailableResponse();
  if (!user) {
    return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  }

  const admin = await createServiceClient();

  const { data: order } = await admin
    .from("service_requests")
    .select("id, requester_user_id, assigned_to, metadata")
    .eq("id", id)
    .maybeSingle();

  if (!order) return NextResponse.json({ error: "الطلب غير موجود" }, { status: 404 });

  const { data: profile } = await admin
    .from("profiles").select("user_type").eq("id", user.id).single();

  // requester / assignee / platform staff — shared with the ZIP route
  // (attachments/zip) so the two answers cannot drift apart. Marketing role
  // unlock: an admin is staff here only through the shared check, so a
  // `marketing` account is refused like any stranger; an unread role is a 503.
  const standing = await platformStaffStandingOf(user.id, profile?.user_type as string | undefined);
  const allowed = mayDownloadRequestFiles(order, user.id, standing === "staff");

  if (!allowed) {
    if (standing === "unavailable") return NextResponse.json({ error: STAFF_CHECK_UNAVAILABLE_AR }, { status: 503 });
    return NextResponse.json({ error: "غير مصرح" }, { status: 403 });
  }

  const deliverable = (order.metadata as Record<string, unknown> | null)?.deliverable as
    | { documentId?: string; fileName?: string }
    | undefined;

  // Every "you get nothing" branch below returns this exact 404 body. Do not give
  // any of them a distinct message: distinguishable responses would let a caller
  // who can influence `documentId` (the PATCH route has no column allowlist yet)
  // enumerate `attachments` row existence/ownership without ever getting a signed
  // URL. The branches stay distinguishable server-side via differently worded
  // console.error calls, because each represents a different failure mode worth
  // separating in logs (data-integrity bug vs. tampering vs. a malformed value).
  const NO_DOCUMENT = { error: "لا يوجد مستند بعد" } as const;

  if (!deliverable?.documentId) {
    return NextResponse.json(NO_DOCUMENT, { status: 404 });
  }

  // attachments.id is a bigserial (plain integer). `documentId` is typed as a
  // string but nothing upstream validates its shape — enforce it here rather
  // than letting a non-numeric value fail downstream as a PostgREST accident.
  if (!/^\d+$/.test(deliverable.documentId)) {
    console.error(
      `[deliverable] non-integer documentId: order=${id} documentId=${deliverable.documentId}`,
    );
    return NextResponse.json(NO_DOCUMENT, { status: 404 });
  }

  const { data: attachment } = await admin
    .from("attachments")
    .select("request_id, owner_user_id, folder_owner_id, storage_path, file_name")
    .eq("id", deliverable.documentId)
    .maybeSingle();

  if (!attachment?.storage_path) {
    // A deliverable pointing at an attachment row that doesn't exist (or has no
    // storage_path) is a genuine data-integrity bug — never legitimate — distinct
    // from a binding mismatch below, so it gets its own log line.
    console.error(
      `[deliverable] attachment row missing or has no storage_path: order=${id} documentId=${deliverable.documentId}`,
    );
    return NextResponse.json(NO_DOCUMENT, { status: 404 });
  }

  // Never trust `deliverable.documentId` as a free-floating pointer: it can be
  // client-tampered via the generic PATCH route (no column allowlist there yet).
  // Bind it to THIS order before signing anything — a mismatch means either
  // tampering or a bug upstream, and both are worth seeing in logs, but the
  // caller gets the identical "no document yet" response either way so a
  // mismatch can't be used to fingerprint who else's document that id belongs to.
  if (attachment.request_id !== id) {
    console.error(
      `[deliverable] attachment/order mismatch: order=${id} documentId=${deliverable.documentId} attachment.request_id=${attachment.request_id}`,
    );
    return NextResponse.json(NO_DOCUMENT, { status: 404 });
  }

  // The file must sit in its uploader's own folder — see the same check in
  // attachments/[attachmentId]/route.ts (security review 2026-10-26, finding 1).
  if (!isPathInOwnerFolder(attachment.storage_path, fileFolderOwner(attachment.folder_owner_id, attachment.owner_user_id))) {
    console.error(
      `[deliverable] storage_path outside the owner's folder: order=${id} documentId=${deliverable.documentId}`,
    );
    return NextResponse.json(NO_DOCUMENT, { status: 404 });
  }

  const { data: signed, error: signErr } = await admin.storage
    .from("documents").createSignedUrl(attachment.storage_path as string, 300);

  if (signErr || !signed?.signedUrl) {
    return NextResponse.json({ error: "تعذّر إنشاء رابط التحميل" }, { status: 500 });
  }
  // Inline only for a PDF or an image the stored object really is; anything
  // else is handed over as a download (inlineSafety.ts, batch l13 vault).
  const url = await openableLink(signed.signedUrl, () =>
    admin.storage.from("documents").createSignedUrl(attachment.storage_path as string, 300, { download: true }));
  if (!url) {
    return NextResponse.json({ error: "تعذّر إنشاء رابط التحميل" }, { status: 500 });
  }

  return NextResponse.json({
    url,
    fileName: deliverable.fileName ?? attachment.file_name ?? "document",
  });
}
