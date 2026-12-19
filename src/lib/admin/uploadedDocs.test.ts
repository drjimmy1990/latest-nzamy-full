/**
 * uploadedDocs.test.ts — release 32 (owner v10, 19 Dec 2026): the verification queue
 * names only the documents that were really uploaded; otherwise «لا مستندات مرفوعة».
 * The real route runs here (routeHarness).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { callRoute, fakeSupabase, loadRoute, type FakeQuery } from "../ai/routeHarness.test-helper.ts";
import { LICENCE_DOC_AR, LICENCE_PHOTO_UNREAD_DOC_AR, typedLicenceLineAr, uploadedDocsLineAr } from "../lawyerSignup/licencePhoto.ts";

const ADMIN = "11111111-1111-4111-8111-111111111111";
const WITH = "22222222-2222-4222-8222-222222222222";
const WITHOUT = "33333333-3333-4333-8333-333333333333";
const SIGNUP = "44444444-4444-4444-8444-444444444444";
const OTHER = "55555555-5555-4555-8555-555555555555";
const person = (id: string) => ({ id, display_name: "حساب", display_name_en: "", email: null, phone: null, user_type: "lawyer", created_at: "2026-12-10T00:00:00Z" });
/** Everything a person can type, filled in: none of it is a document. */
const typed = { license_number: "45/00001", bio_ar: "نبذة", specialties: ["تجاري"], years_experience: 9, verification_status: "pending", created_at: "2026-12-10T00:00:00Z", metadata: {} };

async function queue(photosFail = false) {
  fakeSupabase({ id: ADMIN, app_metadata: { user_type: "admin" } }, (q: FakeQuery) => {
    if (q.table === "platform_staff") return { data: { staff_role: "super_admin" } };
    if (q.table === "profiles") return { data: { user_type: "admin" } };
    if (q.table === "lawyer_licence_images") return photosFail ? { error: { code: "57014" } } : { data: [{ user_id: SIGNUP }] };
    if (q.table === "lawyer_profiles") return { data: [
      { ...typed, user_id: WITH, licence_image_path: `licences/${WITH}/a.jpg`, profiles: person(WITH) },
      { ...typed, user_id: WITHOUT, licence_image_path: null, profiles: person(WITHOUT) },
      { ...typed, user_id: SIGNUP, licence_image_path: null, profiles: person(SIGNUP) },
    ] };
    if (q.table === "provider_profiles") return { data: [{ ...typed, sub_role: "notary", user_id: OTHER, profiles: person(OTHER) }] };
    if (q.table === "firm_profiles") return { data: [{ ...typed, id: OTHER, owner_user_id: OTHER, name_ar: "مكتب", branches: ["الرياض"], profiles: person(OTHER) }] };
    return undefined;
  });
  const route = await loadRoute("app/api/v1/admin/verifications/route.ts");
  const quiet = console.error;
  console.error = () => {};
  try {
    const r = await callRoute(route, "GET", "https://nezamy.sa/api/v1/admin/verifications", {});
    assert.equal(r.status, 200);
    const rows = r.body.verifications as Array<{ user_id: string; type: string; docs: string[]; license_number: string | null }>;
    return (type: string, id: string) => rows.find((v) => v.type === type && v.user_id === id)!;
  } finally {
    console.error = quiet;
  }
}

test("only an uploaded licence photo is a document; typed fields never are, for any account type", async () => {
  const row = await queue();
  assert.deepEqual(row("lawyer", WITH).docs, [LICENCE_DOC_AR]);
  assert.deepEqual(row("lawyer", SIGNUP).docs, [LICENCE_DOC_AR], "the sign-up photo counts");
  assert.deepEqual(row("lawyer", WITHOUT).docs, []);
  assert.deepEqual(row("notary", OTHER).docs, []);
  assert.deepEqual(row("firm", OTHER).docs, []);
  assert.equal(row("firm", OTHER).license_number, "45/00001", "the typed number still travels, as a number");
});

test("photos that could not be read are never «no documents»", async () => {
  const row = await queue(true);
  assert.deepEqual(row("lawyer", WITHOUT).docs, [LICENCE_PHOTO_UNREAD_DOC_AR]);
  assert.deepEqual(row("lawyer", WITH).docs, [LICENCE_DOC_AR], "the profile photo was read with the row");
});

test("the line above the badges: a counted phrase or «none»; unread is neither", () => {
  assert.equal(uploadedDocsLineAr([]), "لا مستندات مرفوعة");
  assert.equal(uploadedDocsLineAr([LICENCE_DOC_AR]), "مستند مرفوع واحد");
  assert.equal(uploadedDocsLineAr(["أ", "ب"]), "مستندان مرفوعان");
  assert.equal(uploadedDocsLineAr([LICENCE_PHOTO_UNREAD_DOC_AR]), null);
  assert.equal(LICENCE_PHOTO_UNREAD_DOC_AR, "تعذّرت قراءة المستندات المرفوعة");
});

test("a typed number is shown as what the account holder wrote, and says when no photo came with it", () => {
  assert.equal(typedLicenceLineAr({ type: "lawyer", license_number: "45/00001", licencePhotoOnFile: false }), "رقم رخصة فقط — بلا صورة: 45/00001");
  assert.equal(typedLicenceLineAr({ type: "lawyer", license_number: "45/00001", licencePhotoOnFile: true }), "الرقم الذي كتبه صاحب الحساب: 45/00001");
  assert.equal(typedLicenceLineAr({ type: "firm", license_number: " 4030 " }), "الرقم الذي كتبه صاحب الحساب: 4030");
  for (const license_number of [null, undefined, "", "  "]) assert.equal(typedLicenceLineAr({ type: "firm", license_number }), null);
});

test("both screens print the same lines, and the demo rows invent no document", () => {
  const read = (rel: string) => readFileSync(join(import.meta.dirname, "../..", rel), "utf8");
  for (const rel of ["app/dashboard/admin/provider-verification/page.tsx", "app/dashboard/admin/tabs/CommunityTab.tsx"]) assert.match(read(rel), /uploadedDocsLineAr\(/, rel);
  assert.match(read("app/dashboard/admin/provider-verification/page.tsx"), /typedLicenceLineAr\(r\)/);
  const svc = read("lib/services/adminService.ts");
  const mocks = svc.slice(svc.indexOf("const MOCK_REQUESTS"), svc.indexOf("// ─── Service functions"));
  for (const [, docs] of mocks.matchAll(/docs: (\[[^\]]*\])/g)) assert.ok(["[]", "[LICENCE_DOC_AR]"].includes(docs), docs);
});
