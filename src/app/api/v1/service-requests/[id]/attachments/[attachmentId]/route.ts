import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { isAuthUnavailable, authUnavailableResponse } from "@/lib/auth/apiAuth";
import { mayDownloadRequestFiles } from "@/lib/requestFileAccess";
import { platformStaffStandingOf } from "@/lib/access-control";
import { STAFF_CHECK_UNAVAILABLE_AR } from "@/lib/auth/staffDecision";
import { fileFolderOwner, isPathInOwnerFolder } from "@/lib/storagePathOwnership";
import { openableLink } from "@/lib/attachments/inlineSafety";

/**
 * GET /api/v1/service-requests/[id]/attachments/[attachmentId]
 * Returns a short-lived signed URL for one of the order's attachments — an
 * intake document (contract, judgment, supporting file), NOT the deliverable
 * (see the sibling deliverable/route.ts for that; this route is its
 * counterpart for Task 9b, mirrored deliberately rather than diverging).
 * The caller must own the order, be its assignee, or be an admin.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; attachmentId: string }> },
) {
  const { id, attachmentId } = await params;

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (isAuthUnavailable(user, authError)) return authUnavailableResponse();
  if (!user) {
    return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  }

  const admin = await createServiceClient();

  const { data: order } = await admin
    .from("service_requests")
    .select("id, requester_user_id, assigned_to")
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

  // Every "you get nothing" branch below returns this exact 404 body — the
  // same unification deliverable/route.ts uses for its NO_DOCUMENT branches,
  // for the same reason: a caller who can influence/guess `attachmentId`
  // must not be able to distinguish "doesn't exist" from "exists but belongs
  // to a different order" from the response and use that to enumerate
  // `attachments` row existence. The branches stay distinguishable
  // server-side via differently worded console.error calls only.
  const NOT_FOUND = { error: "المرفق غير موجود" } as const;

  // attachments.id is a bigserial (plain integer). The route param is a
  // string with nothing upstream validating its shape — enforce it here
  // rather than letting a non-numeric value fail downstream as a PostgREST
  // accident (mirrors the same check in deliverable/route.ts).
  if (!/^\d+$/.test(attachmentId)) {
    console.error(
      `[attachments] non-integer attachmentId: order=${id} attachmentId=${attachmentId}`,
    );
    return NextResponse.json(NOT_FOUND, { status: 404 });
  }

  const { data: attachment } = await admin
    .from("attachments")
    .select("request_id, owner_user_id, folder_owner_id, storage_path, file_name")
    .eq("id", attachmentId)
    .maybeSingle();

  if (!attachment?.storage_path) {
    // Missing row / no storage_path is a genuine data-integrity bug — never
    // legitimate — distinct from a binding mismatch below, so it gets its
    // own log line.
    console.error(
      `[attachments] attachment row missing or has no storage_path: order=${id} attachmentId=${attachmentId}`,
    );
    return NextResponse.json(NOT_FOUND, { status: 404 });
  }

  // Bind attachmentId to THIS order before signing anything. A mismatch
  // means either tampering (attachmentId is a plain URL param, freely
  // client-chosen) or a bug upstream, and both are worth seeing in logs, but
  // the caller gets the identical "not found" response either way so a
  // mismatch can't be used to fingerprint who else's attachment that id
  // belongs to.
  if (attachment.request_id !== id) {
    console.error(
      `[attachments] attachment/order mismatch: order=${id} attachmentId=${attachmentId} attachment.request_id=${attachment.request_id}`,
    );
    return NextResponse.json(NOT_FOUND, { status: 404 });
  }

  // The file must sit in its uploader's own folder. The signing below uses
  // the service role, and before 20261026_65 a session could register a row
  // pointing at anybody's file (security review 2026-10-26, finding 1). Same
  // "not found" as above.
  if (!isPathInOwnerFolder(attachment.storage_path, fileFolderOwner(attachment.folder_owner_id, attachment.owner_user_id))) {
    console.error(
      `[attachments] storage_path outside the owner's folder: order=${id} attachmentId=${attachmentId}`,
    );
    return NextResponse.json(NOT_FOUND, { status: 404 });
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
    fileName: attachment.file_name ?? "document",
  });
}
