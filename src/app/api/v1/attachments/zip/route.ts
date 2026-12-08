import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { isAuthUnavailable, authUnavailableResponse } from "@/lib/auth/apiAuth";
import { assertRole } from "@/lib/auth/assertRole";
import { mayDownloadRequestFiles } from "@/lib/requestFileAccess";
import { checkZipCaps, isZipScope, type ZipScope } from "@/lib/attachmentsZipShared";
import { staffMfaGate } from "@/lib/auth/staffMfaServer";
import { platformStaffStandingOf } from "@/lib/access-control";
import { STAFF_CHECK_UNAVAILABLE_AR } from "@/lib/auth/staffDecision";
import type { PlatformStaffStanding } from "@/lib/auth/platformStaff";
import { clientContractVersions } from "../../client/contracts/_clientRead";
import {
  archiveFileName,
  buildZipStream,
  createInFlightLimiter,
  visibleContractFiles,
  visibleRequestFiles,
  zipContentDisposition,
  ZIP_BUSY_AR,
  ZIP_MAX_IN_FLIGHT_PER_USER,
  ZIP_RESPONSE_HEADERS,
  type ZipSourceFile,
} from "@/lib/attachmentsZip";

/**
 * GET /api/v1/attachments/zip?scope=<scope>&id=<id> — «تحميل الكل (ZIP)»
 * (owner answer ٢٥٦, plan D3). ONE route for every surface, the scope saying
 * which: case · request · consultation (a service_requests id) · contract
 * (lawyer / firm side) · client_contract (the client's own share). See
 * src/lib/attachmentsZipShared.ts for the scope table.
 *
 * WHO SEES WHAT — no new rule. Each scope runs the access check of the route
 * that already serves ONE of those files, plus the list rule of the screen
 * that lists them:
 *   case / request / consultation
 *     gate  = service-requests/[id]/attachments/[attachmentId]/route.ts — the
 *             order read with the service client, then requester / assignee /
 *             admin (mayDownloadRequestFiles, now shared with that route and
 *             with deliverable/route.ts); 404 for no order, 403 otherwise.
 *     files = service-requests/[id]/route.ts's attachments list — the caller's
 *             own RLS client, `request_id = id`, `deleted_at is null` — then
 *             visibleRequestFiles() re-checks both on every row. An admin who
 *             is not a party has no attachments SELECT policy of his own, so
 *             he is listed with the service client, same filters, same row
 *             checks. The gate AND
 *             the list, never one alone: the list alone would let a case
 *             supervisor's «archived documents» SELECT policy (20261025_51)
 *             through if the filter were ever dropped; the gate alone would
 *             skip RLS.
 *   contract
 *     = lawyer/contracts/[id]/versions/[vid]/url/route.ts — assertRole(lawyer,
 *       firm), then the versions the caller's RLS client can read
 *       (`can_access_contract`), bound to this contract.
 *   client_contract
 *     = client/contracts/[id]/versions/[vid]/url/route.ts — assertRole(), then
 *       the versions of a NON-DRAFT contract with `client_user_id = auth.uid()`
 *       through public.client_contract_versions() (owner #4, 20261129_20: the
 *       client reads no contract table through RLS any more; whitelisted
 *       fallback while the function is missing — client/contracts/_clientRead.ts).
 *
 * OWN FOLDER ONLY — a row goes in only when its file sits in its uploader's
 * folder (`owner_user_id/…`; contract versions `uploaded_by/…`;
 * src/lib/storagePathOwnership.ts, the twin of 20261026_65). The bytes are
 * read with the service role, and before 65 a session could register a row
 * pointing at anybody's file.
 *
 * Deleted documents never go in: the soft-deleted ones by the filter above;
 * a hard-deleted contract version has no row. Bytes are read with the service
 * client, exactly as every per-file route signs with it (Storage RLS on
 * `documents` only lets a session read its own folder); this route reads and
 * never writes or removes anything, so the storage guard
 * storage_object_is_case_document (DELETE / UPDATE) is untouched.
 *
 * CAPS — at most 200 files and 500 MB of listed sizes, refused with an Arabic
 * 413 before a byte is sent; sizes the tables do not know are counted while
 * streaming and the stream errors past 500 MB. Rate-limited in src/proxy.ts
 * (isAttachmentsZipRoute, src/lib/rateLimitRoutes.ts). At most
 * ZIP_MAX_IN_FLIGHT_PER_USER archives stream at once per account and server
 * process (Arabic 429 beyond that); the slot is freed when the stream closes,
 * errors or is cancelled, and on every exit before the stream starts.
 *
 * The response streams (attachmentsZip.ts buildZipStream): one file at a time,
 * stored not deflated, never the whole archive in memory — and each file is
 * read as a stream too (`download().asStream()`, storage-js 2.107; a plain
 * `download()` buffers the whole file into a Blob first).
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const BAD_REQUEST = { error: "طلب غير صالح" } as const;
const NO_FILES = { error: "لا توجد مرفقات لتحميلها" } as const;
// Every id this route takes is a uuid or a short reference (REQ-…); anything
// else is refused before it reaches a query.
const ID_SHAPE = /^[A-Za-z0-9_-]{1,100}$/;

type Listing = { files: ZipSourceFile[]; userId: string } | { response: NextResponse };

const inFlight = createInFlightLimiter(ZIP_MAX_IN_FLIGHT_PER_USER);

/** case / request / consultation — see the header. */
async function listRequestFiles(requestId: string): Promise<Listing> {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (isAuthUnavailable(user, authError)) return { response: authUnavailableResponse() };
  if (!user) return { response: NextResponse.json({ error: "غير مصرح" }, { status: 401 }) };

  const admin = await createServiceClient();
  const { data: order } = await admin
    .from("service_requests")
    .select("id, requester_user_id, assigned_to")
    .eq("id", requestId)
    .maybeSingle();
  if (!order) return { response: NextResponse.json({ error: "الطلب غير موجود" }, { status: 404 }) };

  const { data: profile } = await admin
    .from("profiles").select("user_type").eq("id", user.id).single();
  const userType = profile?.user_type as string | undefined;
  // Owner item 18 (l7): an admin session that fails the two-step rule is refused.
  if (userType === "admin") {
    const mfa = await staffMfaGate(supabase, user);
    if (!mfa.ok) return { response: NextResponse.json({ error: mfa.error, code: mfa.code }, { status: 403 }) };
  }
  const isParty = order.requester_user_id === user.id || order.assigned_to === user.id;
  // Review I1 / marketing role unlock: the admin path (not a party) is the
  // shared platform-staff check (access-control's platformStaffStandingOf),
  // the same answer the single-file and deliverable routes give. A marketing
  // account is refused like any stranger; super_admin, operations, auditor and
  // partner_ops keep today's access; an unread role is a 503, never the files.
  const standing: PlatformStaffStanding = userType === "admin" ? await platformStaffStandingOf(user.id, "admin") : "not_staff";
  if (!mayDownloadRequestFiles(order, user.id, standing === "staff")) {
    if (standing === "unavailable") return { response: NextResponse.json({ error: STAFF_CHECK_UNAVAILABLE_AR }, { status: 503 }) };
    return { response: NextResponse.json({ error: "غير مصرح" }, { status: 403 }) };
  }
  const lister = standing === "staff" && !isParty ? admin : supabase;
  const { data: rows, error } = await lister
    .from("attachments")
    .select("request_id, owner_user_id, folder_owner_id, file_name, storage_path, size_bytes, deleted_at")
    .eq("request_id", requestId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });
  if (error) {
    console.error("[attachments/zip] attachments read failed:", error.message, error.code);
    return { response: NextResponse.json({ error: "تعذّرت قراءة المرفقات. حاول مرة أخرى." }, { status: 500 }) };
  }
  return { files: visibleRequestFiles(rows, requestId), userId: user.id };
}

async function readContractVersions(supabase: SupabaseClient, contractId: string, userId: string): Promise<Listing> {
  const { data: rows, error } = await supabase
    .from("contract_versions")
    .select("contract_id, version_no, file_name, storage_path, size_bytes, uploaded_by, folder_owner_id")
    .eq("contract_id", contractId)
    .order("version_no", { ascending: false });
  if (error) {
    console.error("[attachments/zip] contract_versions read failed:", error.message, error.code);
    return { response: NextResponse.json({ error: "تعذّر تحميل نسخ العقد." }, { status: 500 }) };
  }
  return { files: visibleContractFiles(rows, contractId), userId };
}

/** contract — the lawyer / firm side, see the header. */
async function listLawyerContractFiles(contractId: string): Promise<Listing> {
  const auth = await assertRole(["lawyer", "firm"]);
  if (!auth.ok) return { response: auth.response };
  return readContractVersions(auth.supabase, contractId, auth.user.id);
}

/** client_contract — the client's own share, never a draft (owner #4), see the header. */
async function listClientContractFiles(contractId: string): Promise<Listing> {
  const auth = await assertRole();
  if (!auth.ok) return { response: auth.response };
  const read = await clientContractVersions(auth.supabase, auth.user.id, contractId);
  if (!read.ok) return { response: NextResponse.json({ error: "تعذّر تحميل نسخ العقد." }, { status: 500 }) };
  if (read.data.length === 0) return { response: NextResponse.json({ error: "العقد غير موجود" }, { status: 404 }) };
  return { files: visibleContractFiles(read.data, contractId), userId: auth.user.id };
}

function listFiles(scope: ZipScope, id: string): Promise<Listing> {
  switch (scope) {
    case "case":
    case "request":
    case "consultation":
      return listRequestFiles(id);
    case "contract":
      return listLawyerContractFiles(id);
    case "client_contract":
      return listClientContractFiles(id);
  }
}

/**
 * HEAD is refused rather than left to Next, which answers it by running GET:
 * that would take an in-flight slot and open storage reads for a body nobody
 * reads. The button is a plain <a download> (no prefetch); this closes the
 * other way in.
 */
export function HEAD() {
  return new Response(null, { status: 405, headers: { Allow: "GET" } });
}

export async function GET(request: NextRequest) {
  // The in-flight slot, until the stream takes it over (onSettled).
  let release: (() => void) | null = null;
  try {
    const params = request.nextUrl.searchParams;
    const scope = params.get("scope");
    const id = (params.get("id") ?? "").trim();
    if (!isZipScope(scope) || !ID_SHAPE.test(id)) {
      return NextResponse.json(BAD_REQUEST, { status: 400 });
    }

    const listing = await listFiles(scope, id);
    if ("response" in listing) return listing.response;
    const { files, userId } = listing;

    if (files.length === 0) return NextResponse.json(NO_FILES, { status: 404 });
    const caps = checkZipCaps(files.map((f) => f.size));
    if (!caps.ok) return NextResponse.json({ error: caps.message, reason: caps.reason }, { status: 413 });

    release = inFlight.acquire(userId);
    if (!release) return NextResponse.json({ error: ZIP_BUSY_AR }, { status: 429 });

    const service = await createServiceClient();
    const stream = buildZipStream(
      files,
      async (file) => {
        // The response body as it arrives — not a Blob of the whole file.
        // The request's signal reaches the storage fetch.
        const { data, error } = await service.storage
          .from("documents")
          .download(file.storagePath, undefined, { signal: request.signal })
          .asStream();
        if (error || !data) {
          console.error("[attachments/zip] storage download failed:", file.storagePath, error?.message);
          return null;
        }
        return data as ReadableStream<Uint8Array>;
      },
      {
        signal: request.signal,
        onFileError: (file, err) => console.error("[attachments/zip] file read failed:", file.storagePath, err),
        onSettled: release,
      },
    );

    const response = new Response(stream, {
      status: 200,
      headers: {
        ...ZIP_RESPONSE_HEADERS,
        "Content-Disposition": zipContentDisposition(archiveFileName(scope, id)),
      },
    });
    release = null; // the stream owns the slot now
    return response;
  } catch (err) {
    console.error("[attachments/zip GET] Unexpected error:", err);
    return NextResponse.json({ error: "خطأ غير متوقع" }, { status: 500 });
  } finally {
    // Any exit before the stream took the slot over gives it back.
    release?.();
  }
}
