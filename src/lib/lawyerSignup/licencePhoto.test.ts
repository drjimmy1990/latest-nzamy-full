/**
 * licencePhoto.test.ts — owner q٦٧ + q٦٨ (batch l27, 6 Dec 2026).
 *
 * q٦٧: «اعتماد» in /dashboard/admin/provider-verification is disabled, with a
 * visible reason, for a lawyer who has no licence photo on file (neither the
 * profile upload, lawyer_profiles.licence_image_path, nor a sign-up photo,
 * lawyer_licence_images) — and PATCH /api/v1/admin/verifications/[id] refuses
 * the same approval (422). Lawyer accounts only. Decided from the stored
 * paths, never from licenceImageUrl (null too when signing failed).
 *
 * q٦٨: the «رخصة محاماة» badge only when the licence number AND the photo are
 * both there; a number without a photo reads «رقم رخصة فقط — بلا صورة».
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/lawyerSignup/licencePhoto.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  LICENCE_DOC_AR,
  LICENCE_NUMBER_ONLY_AR,
  LICENCE_PHOTO_UNREAD_DOC_AR,
  LICENCE_PHOTO_REQUIRED_AR,
  LICENCE_PHOTO_UNREAD_REFUSAL_AR,
  approveBlockedReason,
  buildLawyerDocs,
  hasProfileLicencePath,
  isIncompleteLicenceDoc,
  licencePhotoOnFile,
  readLicencePhotoUsers,
  statusWithLicencePhoto,
} from "./licencePhoto.ts";

const root = join(import.meta.dirname, "..", "..", "..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8").replace(/\r\n/g, "\n");

test("the photo on file: the profile path, else the sign-up photo; unknown stays unknown", () => {
  assert.equal(hasProfileLicencePath("licences/u1/a.jpg"), true);
  for (const p of ["", "   ", null, undefined, 7]) assert.equal(hasProfileLicencePath(p), false, String(p));

  assert.equal(licencePhotoOnFile("licences/u1/a.jpg", false), true, "the profile upload is enough");
  assert.equal(licencePhotoOnFile("licences/u1/a.jpg", null), true, "an unread sign-up table does not hide the profile photo");
  assert.equal(licencePhotoOnFile("", true), true, "the sign-up photo is enough");
  assert.equal(licencePhotoOnFile(null, false), false);
  assert.equal(licencePhotoOnFile(null, null), null, "unread, not «no photo»");
});

test("q٦٨: «رخصة محاماة» only with the number AND the photo; a number alone says so", () => {
  const lp = { license_number: "45/00001", bio_ar: "نبذة", specialties: ["تجاري"], years_experience: 3 };

  const full = buildLawyerDocs(lp, true);
  assert.equal(full[0], LICENCE_DOC_AR);
  assert.equal(LICENCE_DOC_AR, "رخصة محاماة");
  assert.deepEqual(full.slice(1), ["بطاقة هوية", "سيرة ذاتية", "شهادة تخصص", "خبرة عملية"], "the other badges unchanged");

  const numberOnly = buildLawyerDocs(lp, false);
  assert.equal(numberOnly[0], LICENCE_NUMBER_ONLY_AR);
  assert.equal(LICENCE_NUMBER_ONLY_AR, "رقم رخصة فقط — بلا صورة");
  assert.ok(!numberOnly.includes(LICENCE_DOC_AR));

  const unread = buildLawyerDocs(lp, null);
  assert.equal(unread[0], LICENCE_PHOTO_UNREAD_DOC_AR);
  assert.ok(!unread.includes(LICENCE_DOC_AR), "an unread photo is never shown as complete");

  const noNumber = buildLawyerDocs({ license_number: "" }, true);
  assert.deepEqual(noNumber, ["بطاقة هوية"], "a photo without a number is no licence badge either");

  assert.equal(isIncompleteLicenceDoc(LICENCE_NUMBER_ONLY_AR), true);
  assert.equal(isIncompleteLicenceDoc(LICENCE_PHOTO_UNREAD_DOC_AR), true);
  assert.equal(isIncompleteLicenceDoc(LICENCE_DOC_AR), false);
  assert.equal(isIncompleteLicenceDoc("بطاقة هوية"), false);
});

test("q٦٧: the approval is blocked for a lawyer with no photo — never for an unread one or another account type", () => {
  assert.equal(approveBlockedReason({ type: "lawyer", licencePhotoOnFile: false }), LICENCE_PHOTO_REQUIRED_AR);
  assert.match(LICENCE_PHOTO_REQUIRED_AR, /صورة الرخصة/);
  assert.match(LICENCE_PHOTO_REQUIRED_AR, /أولاً/);
  for (const v of [true, null, undefined]) {
    assert.equal(approveBlockedReason({ type: "lawyer", licencePhotoOnFile: v }), null, String(v));
  }
  for (const type of ["firm", "notary", "arbitrator", "bailiff"]) {
    assert.equal(approveBlockedReason({ type, licencePhotoOnFile: false }), null, type);
  }
  assert.match(LICENCE_PHOTO_UNREAD_REFUSAL_AR, /أعد المحاولة/);
});

function fakeImages(result: { data?: unknown[] | null; error?: { code?: string } | null; throws?: boolean }) {
  const calls: { table: string; cols: string; col: string; ids: string[] }[] = [];
  const db = {
    from(table: string) {
      return {
        select(cols: string) {
          return {
            in(col: string, ids: string[]) {
              calls.push({ table, cols, col, ids });
              if (result.throws) return Promise.reject(new Error("network"));
              return Promise.resolve({ data: result.data ?? null, error: result.error ?? null });
            },
          };
        },
      };
    },
  };
  return { db: db as unknown as SupabaseClient, calls };
}

test("the sign-up photos: who has any row in lawyer_licence_images; a missing table is «none», any other failure unknown", async () => {
  const ok = fakeImages({ data: [{ user_id: "u1" }, { user_id: "u1" }, { user_id: "u3" }] });
  const set = await readLicencePhotoUsers(ok.db, ["u1", "u2", "u3"]);
  assert.deepEqual([...(set ?? [])].sort(), ["u1", "u3"]);
  assert.deepEqual(ok.calls, [{ table: "lawyer_licence_images", cols: "user_id", col: "user_id", ids: ["u1", "u2", "u3"] }]);

  const none = fakeImages({ data: [] });
  assert.deepEqual([...((await readLicencePhotoUsers(none.db, [])) ?? ["x"])], [], "no ids, no query");
  assert.equal(none.calls.length, 0);

  for (const code of ["42P01", "PGRST205"]) {
    const missing = fakeImages({ error: { code } });
    const s = await readLicencePhotoUsers(missing.db, ["u1"]);
    assert.ok(s instanceof Set && s.size === 0, `${code}: before 20261124_70 no sign-up photo exists`);
  }

  const failed = fakeImages({ error: { code: "57014" } });
  assert.equal(await readLicencePhotoUsers(failed.db, ["u1"]), null);
  const threw = fakeImages({ throws: true });
  assert.equal(await readLicencePhotoUsers(threw.db, ["u1"]), null);
});

test("GET /api/v1/admin/verifications: the badges and licencePhotoOnFile come from the stored paths", () => {
  const src = read("src/app/api/v1/admin/verifications/route.ts");
  assert.ok(!/function buildLawyerDocs\(/.test(src), "the badge rule lives in licencePhoto.ts, once");
  assert.match(src, /from "@\/lib\/lawyerSignup\/licencePhoto"/);
  assert.match(src, /readLicencePhotoUsers\(\s*adminClient,/);
  assert.match(src, /licencePhotoOnFile\(lp\.licence_image_path, /);
  assert.match(src, /docs: buildLawyerDocs\(lp, licencePhoto\)/);
  assert.match(src, /licencePhotoOnFile: licencePhoto,/);
  assert.ok(!/licencePhotoOnFile[^\n]*licenceImageUrl/.test(src), "never from the signed link");
});

test("L-20: one source for «licence photo on file» — the payment gate and the dashboard strip read readLicencePhotoOnFile", () => {
  const gate = read("src/lib/payments/licenceGate.ts");
  assert.match(gate, /import \{ readLicencePhotoOnFile \} from "\.\.\/lawyerSignup\/licencePhoto\.ts";/);
  assert.match(gate, /const onFile = await readLicencePhotoOnFile\(admin, userId\);/);
  assert.ok(!/\.select\("licence_image_path"\)/.test(gate), "no second copy of the rule in the gate");
  const strip = read("src/app/api/v1/lawyer/signup-verification/status/route.ts");
  assert.match(strip, /const licenceUploaded = await readLicencePhotoOnFile\(svc, user\.id\);/);
  assert.ok(!/from\("lawyer_licence_images"\)/.test(strip), "the strip no longer reads the sign-up table alone");
});

test("PATCH /api/v1/admin/verifications/[id]: approve refuses a lawyer with no photo (422), an unread one (503)", () => {
  const src = read("src/app/api/v1/admin/verifications/[id]/route.ts");
  const approve = src.slice(src.indexOf('if (action === "approve") {'), src.indexOf("// ── Try to update across all profile tables"));
  assert.ok(approve.length > 0);
  assert.match(approve, /from\("lawyer_profiles"\)\.select\("\*"\)/, "`*`: licence_image_path without naming it");
  assert.match(approve, /lawyerLicence\.error/);
  assert.match(approve, /\{ error: LICENCE_PHOTO_UNREAD_REFUSAL_AR \}, \{ status: 503 \}/);
  assert.match(approve, /\{ error: LICENCE_PHOTO_REQUIRED_AR \}, \{ status: 422 \}/);
  assert.match(approve, /readLicencePhotoUsers\(adminClient, \[userId\]\)/);
  // before any write
  assert.ok(src.indexOf("LICENCE_PHOTO_REQUIRED_AR }, { status: 422 }") < src.indexOf('.from("lawyer_profiles")\n    .update('));
});

test("the admin screen: «اعتماد» disabled with the reason in sight; incomplete licence badges look different", () => {
  const page = read("src/app/dashboard/admin/provider-verification/page.tsx");
  assert.match(page, /const blocked = approveBlockedReason\(r\);/);
  assert.match(page, /disabled=\{isActioning \|\| blocked !== null\}/);
  assert.match(page, /title=\{blocked \?\? undefined\}/);
  assert.match(page, /\{r\.status === "pending" && blocked && \(/, "the reason in the always-visible column (the buttons show on hover only)");
  assert.match(page, /isIncompleteLicenceDoc\(d\)/);
  assert.match(page, /const blockedReason = approveBlockedReason\(r\);\s*if \(blockedReason\) \{/, "the handler refuses too");

  const svc = read("src/lib/services/adminService.ts");
  assert.match(svc, /licencePhotoOnFile\?: boolean \| null;/);
  // demo rows: no complete licence badge without a photo
  const mocks = svc.slice(svc.indexOf("const MOCK_REQUESTS"), svc.indexOf("// ─── Service functions"));
  for (const row of mocks.split(/\n  \{/).slice(1)) {
    if (row.includes('"رخصة محاماة"')) assert.match(row, /licencePhotoOnFile: true/, row);
  }
  assert.match(mocks, /LICENCE_NUMBER_ONLY_AR/);
  assert.match(svc, /approveBlockedReason\(req\)/, "the demo approval refuses like the server");
});

test("merge review I-3: «pending» with no photo on file is nothing under review — read as «none»; an unread photo keeps «pending»", () => {
  assert.equal(statusWithLicencePhoto("pending", false), "none");
  assert.equal(statusWithLicencePhoto("pending", true), "pending");
  assert.equal(statusWithLicencePhoto("pending", null), "pending", "B-08: a failed read is never «no photo»");
  for (const other of ["verified", "rejected", "suspended", "none", undefined, null] as const) {
    assert.equal(statusWithLicencePhoto(other, false), other, String(other));
  }
});
