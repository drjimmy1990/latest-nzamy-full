/**
 * zipWiring.test.ts — run with: node --test src/components/attachments/zipWiring.test.ts
 *
 * «تحميل الكل (ZIP)» (owner ٢٥٦, plan D3) is one route behind many screens.
 * These checks read the sources: each surface renders the button with the
 * scope whose access rule matches that screen's reader (a client page never
 * asks for the lawyer's `contract` scope, and vice versa), the button builds
 * its link through zipHref and hides below two files, and the route keeps its
 * gate, its soft-delete filter, its caps and its headers.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { staffDecision } from "../../lib/auth/staffDecision.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8").replace(/\r\n/g, "\n");

const SURFACES: Array<{ file: string; scope: string; component: "ZipDownloadButton" | "RequestZipDownloadButton" }> = [
  { file: "src/app/dashboard/lawyer/cases/[id]/page.tsx", scope: "case", component: "ZipDownloadButton" },
  { file: "src/app/dashboard/firm/cases/[id]/page.tsx", scope: "case", component: "ZipDownloadButton" },
  { file: "src/app/dashboard/client/cases/[id]/page.tsx", scope: "case", component: "ZipDownloadButton" },
  { file: "src/app/dashboard/business/cases/[id]/page.tsx", scope: "case", component: "ZipDownloadButton" },
  { file: "src/app/ai/orders/[id]/page.tsx", scope: "request", component: "ZipDownloadButton" },
  { file: "src/app/dashboard/lawyer/_components/consultations/ConsultationDetail.tsx", scope: "consultation", component: "RequestZipDownloadButton" },
  { file: "src/app/dashboard/client/consultation/[id]/page.tsx", scope: "consultation", component: "RequestZipDownloadButton" },
  { file: "src/app/dashboard/lawyer/_components/contracts/ContractDetail.tsx", scope: "contract", component: "ZipDownloadButton" },
  { file: "src/app/dashboard/client/contracts/page.tsx", scope: "client_contract", component: "ZipDownloadButton" },
  { file: "src/app/dashboard/micro/contracts/page.tsx", scope: "client_contract", component: "ZipDownloadButton" },
];

for (const s of SURFACES) {
  test(`${s.file}: «تحميل الكل (ZIP)» with scope="${s.scope}"`, () => {
    const src = read(s.file);
    assert.match(src, /from ["']@\/components\/attachments\/ZipDownloadButton["']/, "imports the shared button");
    const uses = [...src.matchAll(new RegExp(`<${s.component}\\b[^>]*?scope="([a-z_]+)"`, "g"))].map((m) => m[1]);
    assert.ok(uses.length >= 1, `renders <${s.component}>`);
    for (const scope of uses) assert.equal(scope, s.scope, "every button on this screen uses its own scope");
    // No hand-built link to the route that could skip zipHref.
    assert.doesNotMatch(src, /\/api\/v1\/attachments\/zip/);
  });
}

test("client screens never use a lawyer-side scope", () => {
  for (const s of SURFACES.filter((x) => /dashboard\/(client|micro|business)\/|ai\/orders/.test(x.file))) {
    assert.doesNotMatch(read(s.file), /scope="contract"/, s.file);
  }
});

test("the lawyer / firm consultation pages render ConsultationDetail (which carries the button)", () => {
  for (const f of ["src/app/dashboard/lawyer/consultations/[id]/page.tsx", "src/app/dashboard/firm/consultations/[id]/page.tsx"]) {
    assert.match(read(f), /ConsultationDetail/, f);
  }
  assert.match(read("src/app/dashboard/firm/contracts/[id]/page.tsx"), /ContractDetail/);
});

test("the button: a link built by zipHref, hidden below ZIP_MIN_FILES_FOR_BUTTON, caps checked, no invisible text colours", () => {
  const src = read("src/components/attachments/ZipDownloadButton.tsx");
  assert.match(src, /href=\{zipHref\(scope, id\)\}/);
  assert.match(src, /sizes\.length < ZIP_MIN_FILES_FOR_BUTTON\) return null/);
  assert.match(src, /checkZipCaps\(sizes\)/);
  assert.match(src, /تحميل الكل \(ZIP\)/);
  // Dark-mode trap (globals.css turns gray-50/100/200 into surfaces).
  assert.doesNotMatch(src, /text-(gray|zinc|slate)-(100|200)\b/);
});

test("the route: request gate shared with the per-file routes, soft-delete filter, caps before streaming, headers", () => {
  const route = read("src/app/api/v1/attachments/zip/route.ts");
  assert.match(route, /mayDownloadRequestFiles\(order, user\.id/);
  assert.match(route, /\.is\("deleted_at", null\)/);
  assert.match(route, /visibleRequestFiles\(rows, requestId\)/);
  assert.match(route, /assertRole\(\["lawyer", "firm"\]\)/);
  // client_contract (owner #4, l9-secleak): the client's own NON-DRAFT contract, read
  // through the definer function / its whitelisted fallback — never the RLS tables directly.
  assert.match(route, /clientContractVersions\(auth\.supabase, auth\.user\.id, contractId\)/);
  const clientRead = read("src/app/api/v1/client/contracts/_clientRead.ts");
  assert.match(clientRead, /supabase\.rpc\("client_contract_versions", \{ p_contract: contractId \}\)/);
  assert.match(clientRead, /\.eq\("client_user_id", userId\)\s*\.neq\("status", CLIENT_HIDDEN_STATUS\)/);
  assert.match(route, /visibleContractFiles\(rows, contractId\)/);
  const caps = route.indexOf("checkZipCaps(");
  const stream = route.indexOf("buildZipStream(\n");
  assert.ok(caps > 0 && stream > caps, "caps are checked before the stream is built");
  assert.match(route, /status: 413/);
  assert.match(route, /zipContentDisposition\(archiveFileName\(scope, id\)\)/);
  assert.match(route, /\.\.\.ZIP_RESPONSE_HEADERS/);
  assert.doesNotMatch(route, /\.remove\(|\.delete\(|\.upload\(/, "the ZIP route only reads");

  for (const f of [
    "src/app/api/v1/service-requests/[id]/attachments/[attachmentId]/route.ts",
    "src/app/api/v1/service-requests/[id]/deliverable/route.ts",
  ]) {
    assert.match(read(f), /mayDownloadRequestFiles\(order, user\.id/, `${f} uses the same gate`);
  }
});

test("the route: streams each file, at most two archives per account in flight, admins listed with the service client", () => {
  const route = read("src/app/api/v1/attachments/zip/route.ts");
  // storage-js's plain download() buffers the whole file into a Blob.
  assert.match(route, /\.download\(file\.storagePath, undefined, \{ signal: request\.signal \}\)\s*\.asStream\(\)/);
  assert.doesNotMatch(route, /data\.stream\(\)/);
  assert.match(route, /createInFlightLimiter\(ZIP_MAX_IN_FLIGHT_PER_USER\)/);
  assert.match(route, /inFlight\.acquire\(userId\)/);
  assert.match(route, /status: 429/);
  assert.match(route, /onSettled: release/);
  assert.match(route, /export function HEAD\(\) \{\s*return new Response\(null, \{ status: 405/, "HEAD never runs GET");
  assert.match(route, /finally \{[\s\S]*release\?\.\(\)/, "every early exit frees the slot");
  assert.match(route, /userType === "admin" && !isParty \? admin : supabase/);
  // the uploader and folder columns the own-folder filter needs (20261026_72)
  assert.match(route, /select\("request_id, owner_user_id, folder_owner_id, file_name, storage_path, size_bytes, deleted_at"\)/);
  assert.match(route, /size_bytes, uploaded_by, folder_owner_id"\)/);
});

test("the route (review I1): an admin who is not a party needs the staff `read` — marketing is refused, every other role keeps today's access", () => {
  const route = read("src/app/api/v1/attachments/zip/route.ts");
  const fn = route.slice(route.indexOf("async function listRequestFiles("), route.indexOf("async function readContractVersions("));
  const gateAt = fn.indexOf("const staff = await readStaffRole(user.id);");
  assert.ok(gateAt > -1, "the same role read requireStaff uses");
  assert.match(fn, /if \(userType === "admin" && !isParty\) \{\s*const staff = await readStaffRole\(user\.id\);/);
  assert.match(fn, /const decision = staffDecision\(\{ isAdmin: true, \.\.\.staff \}, "read"\);/);
  assert.match(fn, /if \(!decision\.allowed\) \{\s*return \{ response: NextResponse\.json\(\{ error: decision\.error \}, \{ status: decision\.status \}\) \};/);
  assert.ok(gateAt < fn.indexOf('.from("attachments")'), "before the files are listed");
  assert.match(read("src/lib/access-control.ts"), /export async function readStaffRole\(/, "requireStaff's own role read, exported");

  // The decision the route applies, executed.
  const base = { isAdmin: true, tableMissing: false, readFailed: false };
  const marketing = staffDecision({ ...base, role: "marketing" }, "read");
  assert.equal(marketing.allowed, false, "a marketing account is refused");
  assert.equal(!marketing.allowed && marketing.status, 403);
  for (const role of ["super_admin", "auditor", "partner_ops", null]) {
    assert.equal(staffDecision({ ...base, role }, "read").allowed, true, `${role ?? "no row (auditor)"} keeps today's access`);
  }
  assert.equal(staffDecision({ ...base, tableMissing: true, role: null }, "read").allowed, true, "table missing: today's rule");
  const failed = staffDecision({ ...base, readFailed: true, role: null }, "read");
  assert.equal(!failed.allowed && failed.status, 503, "an unread role is a 503, never the files");
});

test("the routes that SERVE a file check the folder it was written in, so a document 20261026_70 moved to the firm owner is still served (20261026_72)", () => {
  for (const [f, call] of [
    ["src/app/api/v1/service-requests/[id]/attachments/[attachmentId]/route.ts", "fileFolderOwner(attachment.folder_owner_id, attachment.owner_user_id)"],
    ["src/app/api/v1/service-requests/[id]/deliverable/route.ts", "fileFolderOwner(attachment.folder_owner_id, attachment.owner_user_id)"],
    ["src/app/api/v1/lawyer/contracts/[id]/versions/[vid]/url/route.ts", "fileFolderOwner(row.folder_owner_id, row.uploaded_by)"],
    ["src/app/api/v1/client/contracts/[id]/versions/[vid]/url/route.ts", "fileFolderOwner(version.folder_owner_id, version.uploaded_by)"],
    ["src/app/api/v1/share/route.ts", "fileFolderOwner(attachment.folder_owner_id, attachment.owner_user_id)"],
    ["src/app/api/v1/documents/[id]/copy/route.ts", "fileFolderOwner(source.folder_owner_id, source.owner_user_id)"],
  ] as const) {
    const src = read(f);
    assert.ok(src.includes(call), `${f} checks ${call}`);
    if (f.startsWith("src/app/api/v1/client/contracts/")) {
      // owner #4 (l9-secleak): the client's versions come from _clientRead.ts — the
      // definer function's columns and the fallback's whitelist both carry folder_owner_id.
      const clientRead = read("src/app/api/v1/client/contracts/_clientRead.ts");
      assert.match(src, /clientContractVersions\(supabase, user\.id, id\)/, `${f} reads through _clientRead.ts`);
      assert.match(clientRead, /CLIENT_VERSION_COLUMNS =\s*"[^"]*folder_owner_id[^"]*"/, "the client whitelist carries folder_owner_id");
      assert.match(clientRead, /\.select\(CLIENT_VERSION_COLUMNS\)/);
      assert.match(read("supabase/migrations/20261129_20_secleak_contracts_shares_licences.sql"), /v\.uploaded_by, v\.folder_owner_id, v\.created_at/);
      continue;
    }
    assert.match(src, /\.select\("[^"]*folder_owner_id[^"]*"\)/, `${f} selects folder_owner_id`);
  }
  assert.match(read("src/app/api/v1/share/[token]/verify/route.ts"), /select\("id, owner_user_id, folder_owner_id, storage_path, deleted_at"\)/);
});

test("every route that signs a documents path with the service role checks the uploader's folder (security review, finding 1)", () => {
  // [file, the owner the path is checked against, the service-role use that must come after]
  for (const [f, owner, use] of [
    ["src/app/api/v1/service-requests/[id]/attachments/[attachmentId]/route.ts", "attachment.owner_user_id", /createSignedUrl\(/],
    ["src/app/api/v1/service-requests/[id]/deliverable/route.ts", "attachment.owner_user_id", /createSignedUrl\(/],
    ["src/app/api/v1/lawyer/contracts/[id]/versions/[vid]/url/route.ts", "row.uploaded_by", /createSignedUrl\(/],
    ["src/app/api/v1/client/contracts/[id]/versions/[vid]/url/route.ts", "version.uploaded_by", /createSignedUrl\(/],
    ["src/app/api/v1/share/route.ts", "attachment.owner_user_id", /from\("document_shares"\)/],
    ["src/app/api/v1/library/notes/audio-url/route.ts", "user.id", /createSignedUrl\(/],
    // copy and remove: the service role reading into the caller's folder, or destroying an object
    ["src/app/api/v1/documents/[id]/copy/route.ts", "source.owner_user_id", /\.copy\(/],
    ["src/app/api/v1/documents/[id]/route.ts", "doc.owner_user_id", /\.remove\(/],
    ["src/app/api/v1/lawyer/contracts/[id]/versions/[vid]/route.ts", "deletedRow.uploaded_by", /\.remove\(/],
    ["src/app/api/v1/cron/deadlines/route.ts", "row.owner_user_id", /\.remove\(\[row\.storage_path\]\)/],
  ] as const) {
    const src = read(f);
    // The three delete paths check the folder the file was written in
    // (isRemovableWithRow, falling back to the writer below): storageDeletePaths.wiring.test.ts.
    const check = src.search(/isPathInOwnerFolder\(|isRemovableWithRow\(/);
    assert.ok(check > 0, `${f} calls isPathInOwnerFolder / isRemovableWithRow`);
    assert.ok(src.includes(`, ${owner})`), `${f} checks against ${owner}`);
    const at = src.search(use);
    assert.ok(at > check, `${f} checks before ${use}`);
  }
});

test("the share link and the licence queue check the stored path before signing it (security review, finding 1; 20261026_66)", () => {
  for (const [f, check] of [
    // a share row's document_path: a live attachment of the share's owner, in his folder
    ["src/app/api/v1/share/[token]/verify/route.ts", "isShareServable(share, attachment)"],
    // a licence image: licences/<that lawyer>/…
    ["src/app/api/v1/admin/verifications/route.ts", "isOwnLicencePath(path, lawyerUserId)"],
  ] as const) {
    const src = read(f);
    const at = src.indexOf(check);
    assert.ok(at > 0, `${f} calls ${check}`);
    assert.ok(src.search(/createSignedUrl\(/) > at, `${f} checks before createSignedUrl`);
  }
});

test("the proxy rate-limits the ZIP route in its own bucket", () => {
  const proxy = read("src/proxy.ts");
  assert.match(proxy, /isAttachmentsZipRoute\(method, pathname\)/);
  assert.match(proxy, /rateLimiter\.check\("attachments-zip", key, ATTACHMENTS_ZIP_RATE_LIMIT\)/);
  assert.match(proxy, /rateLimiter\.check\("attachments-zip-ip", ip, ATTACHMENTS_ZIP_IP_RATE_LIMIT\)/);
});
