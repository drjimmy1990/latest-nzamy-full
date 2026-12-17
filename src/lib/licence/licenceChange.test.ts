/**
 * licenceChange.test.ts — owner v9 (16 Dec 2026), rule ح٥.
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/licence/licenceChange.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { licenceChanged, licenceHistoryOf, licenceReviewUpdate, previousLicenceLineAr } from "./licenceChange.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const NOW = "2026-12-17T10:00:00.000Z";

test("another writing of the same number is not a change", () => {
  assert.equal(licenceChanged("38/123", "٣٨-١٢٣"), false);
  assert.equal(licenceChanged("38/123", " 38 / 123 "), false);
  assert.equal(licenceChanged(null, ""), false);
  assert.equal(licenceChanged("38/123", "38/124"), true);
  assert.equal(licenceChanged("38/123", ""), true);
});

test("a verified account goes back to review and keeps the number it was approved with", () => {
  const row = { license_number: "38/123", license_expiry: "2027-05-01", verification_status: "verified", metadata: { x: 1 } };
  assert.deepEqual(licenceReviewUpdate(row, "38/999", NOW), {
    license_number: "38/999",
    verification_status: "pending",
    metadata: { x: 1, licence_history: [{ license_number: "38/123", license_expiry: "2027-05-01", changed_at: NOW }] },
  });
  const twice = licenceReviewUpdate({ ...row, metadata: { licence_history: [{ license_number: "1", license_expiry: null, changed_at: "a" }] } }, "38/999", NOW);
  assert.equal(licenceHistoryOf(twice?.metadata).length, 2);
});

test("nothing is reviewed when the number is the same or the account is not verified", () => {
  assert.equal(licenceReviewUpdate({ license_number: "38/123", verification_status: "verified" }, "38-123", NOW), null);
  for (const s of ["pending", "rejected", "suspended"]) assert.equal(licenceReviewUpdate({ license_number: "1", verification_status: s }, "2", NOW), null, s);
  assert.equal(licenceReviewUpdate(null, "2", NOW), null);
});

test("the queue names the previous number", () => {
  assert.equal(previousLicenceLineAr({}), null);
  assert.match(previousLicenceLineAr({ licence_history: [{ license_number: "38/123", license_expiry: null, changed_at: NOW }] }) ?? "", /38\/123/);
});

test("wiring: the save reads the row first, refuses when it cannot, and the change is one update", () => {
  const route = read("../../app/api/v1/profile/route.ts");
  const block = route.slice(route.indexOf('if ("license_number" in lawyerUpdates)'), route.indexOf("// l16 D-51"));
  assert.ok(block.includes("readOwnLawyerRow(user.id)") && block.includes("AR.readFailed") && block.includes("licenceReviewUpdate("));
  assert.ok(route.includes('.eq("verification_status", "verified")'));
  assert.ok(route.indexOf(".update(licenceReview)") < route.indexOf(".update(lawyerUpdates)"));
  const page = read("../../app/dashboard/lawyer/profile/edit/page.tsx");
  assert.ok(page.includes("LICENCE_REVIEW_WARNING_AR") && page.includes("LICENCE_REVIEW_SAVED_AR"));
  assert.ok(read("../../app/api/v1/admin/verifications/route.ts").includes("previousLicenceLineAr(lp.metadata)"));
});

test("the database holds the same rule for every writer", () => {
  const sql = read("../../../supabase/migrations/20270119_24_licence_change_review.sql");
  assert.ok(sql.includes("before update of license_number on public.lawyer_profiles"));
  assert.ok(sql.includes("lawyer_registry_norm_licence(new.license_number) is not distinct from public.lawyer_registry_norm_licence(old.license_number)"));
  assert.ok(sql.includes("'licence_history'"));
});
