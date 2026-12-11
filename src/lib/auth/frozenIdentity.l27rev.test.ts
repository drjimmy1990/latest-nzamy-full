/**
 * frozenIdentity.l27rev.test.ts — owner package v3 (11 Dec 2026), L-27
 * reversed: an admin freeze KEEPS the account's e-mail, mobile and licence
 * reserved; only the permanent delete frees them. The database half is
 * 20270107_40 (Docker: supabase/tests/rls/l27rev_freeze_keeps_identity.test.sql).
 * This file pins the app half:
 *   - every screen that refuses an identifier at sign-up (the form's mobile
 *     check, /verify-phone, Google onboarding, GoTrue's «already registered»)
 *     also says, the same way for everyone, that a frozen account keeps it
 *     until it is permanently deleted, with the next steps — the old dead end
 *     at /verify-phone does not come back;
 *   - the admin's two actions carry the owner's labels, the freeze's confirm
 *     says the identifiers stay reserved and the permanent delete's says they
 *     are freed;
 *   - «المجمَّدون» narrows the admin list on the server (admin_user_frozen).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/auth/frozenIdentity.l27rev.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FROZEN_KEY_FIELD, parseFrozenFilter } from "../admin/userListFilters.ts";
import { REASON_AR } from "../lawyerSignup/decision.ts";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

test("the note: one component, the shared sentences, a way to support", () => {
  const note = read("src/components/auth/FrozenHeldNote.tsx");
  assert.match(note, /FROZEN_HELD_PHONE_AR/);
  assert.match(note, /FROZEN_HELD_ACCOUNT_AR/);
  assert.match(note, /FROZEN_HELD_PHONE_EN/);
  assert.match(note, /FROZEN_HELD_ACCOUNT_EN/);
  // a plain /contact link only on the guest's form: under PhoneTakenNotice its
  // own «تواصل معنا» signs a held account out first (/contact would bounce it)
  assert.match(note, /\{kind === "account" && \([\s\S]*?<Link href="\/contact"/);
  assert.doesNotMatch(note, /fetch\(|rpc\(|account_deletion/, "it asks nothing: the same words for every holder");
});

test("the form sign-up's mobile check shows the note with the owner's ٢٣٥ notice", () => {
  const box = read("src/components/auth/SignupPhoneCheck.tsx");
  const notice = box.indexOf("{takenNow && <PhoneTakenNotice");
  const note = box.indexOf('{takenNow && <FrozenHeldNote kind="phone" isAr={isAr} />}');
  assert.ok(notice >= 0 && note > notice, "the note follows the owner's notice, on the same condition");
});

test("/verify-phone (PhoneOtpPanel) shows the note when the number is taken — no dead end", () => {
  const panel = read("src/components/auth/PhoneOtpPanel.tsx");
  const notice = panel.indexOf("{message?.taken && <PhoneTakenNotice");
  const note = panel.indexOf('{message?.taken && <FrozenHeldNote kind="phone" isAr={isAr} />}');
  assert.ok(notice >= 0 && note > notice);
});

test("Google onboarding shows the note with the taken-number notice", () => {
  const page = read("src/app/onboarding/page.tsx");
  assert.match(page, /\{saveError && isPhoneTakenText\(saveError\) && <FrozenHeldNote kind="phone" isAr=\{isAr\} className="mb-4" \/>\}/);
});

test("both register forms add the note to «already registered» (e-mail or mobile)", () => {
  for (const rel of ["src/app/register/client/page.tsx", "src/app/register/provider/page.tsx"]) {
    const page = read(rel);
    assert.match(page, /\{isAccountExistsMessage\(authError\) && <FrozenHeldNote kind="account" isAr=\{isAr\} className="mt-2" \/>\}/, rel);
  }
});

test("the owner's ٢٣٥ sentence itself is not touched (its exact match keys the links)", () => {
  const notice = read("src/components/auth/PhoneTakenNotice.tsx");
  assert.doesNotMatch(notice, /FrozenHeldNote|مجمَّد/);
});

test("the admin's licence line says a frozen account keeps the licence until it is deleted", () => {
  assert.match(REASON_AR.licence_claimed, /^رقم الترخيص نفسه لحساب محامٍ آخر موثّق/);
  assert.match(REASON_AR.licence_claimed, /مجمَّداً/);
  assert.match(REASON_AR.licence_claimed, /حتى يُحذف نهائياً/);
});

// ── the admin page ──────────────────────────────────────────────────────────
const adminPage = () => read("src/app/dashboard/admin/users/page.tsx");
const fnBody = (src: string, start: string) => {
  const at = src.indexOf(start);
  assert.ok(at >= 0, start);
  return src.slice(at, src.indexOf("\n  };", at));
};

test("the admin's two actions carry the owner's labels", () => {
  const page = adminPage();
  assert.match(page, /\{ label: ADMIN_FREEZE_ACTION_AR, icon: Trash, danger: true, onClick: handleDelete \}/);
  assert.match(page, /\[\{ label: ADMIN_PURGE_ACTION_AR, icon: Trash, danger: true, onClick: handlePurgeNow \}\]/);
  assert.doesNotMatch(page, /label: "تجميد ثم حذف بعد ٦٠ يوماً"/);
  assert.doesNotMatch(page, /label: "حذف نهائي الآن"/);
});

test("the freeze's confirm says the identifiers stay reserved; the permanent delete's says they are freed", () => {
  const page = adminPage();
  const freeze = fnBody(page, "const handleDelete = async () => {");
  assert.match(freeze, /\$\{ADMIN_FREEZE_KEEPS_IDS_AR\}/);
  assert.doesNotMatch(freeze, /يحرر|يتحرر|يُحرَّر|ADMIN_PURGE_FREES_IDS_AR/, "a freeze is never presented as freeing anything");
  const purge = fnBody(page, "const handlePurgeNow = async () => {");
  assert.match(purge, /\$\{ADMIN_PURGE_FREES_IDS_AR\}/);
});

test("«المجمَّدون»: an option of the status control that sends frozen=1, never status=frozen", () => {
  const page = adminPage();
  assert.match(page, /<option value="frozen">المجمَّدون<\/option>/);
  const at = page.indexOf("const fetchUsers = useCallback(");
  const body = page.slice(at, page.indexOf("}, [search, roleFilter, statusFilter, planFilter]);", at));
  assert.match(body, /if \(statusFilter === "frozen"\) params\.set\("frozen", "1"\);\s+else if \(statusFilter !== "all"\) params\.set\("status", statusFilter\);/);
});

test("the route: frozen=1 narrows the list and every count by the computed field, and says so when it is missing", () => {
  const route = read("src/app/api/v1/admin/users/route.ts");
  assert.match(route, /const frozenOnly = parseFrozenFilter\(searchParams\);/);
  assert.match(route, /if \(frozenOnly\) query = query\.eq\(FROZEN_KEY_FIELD, true\);/);
  assert.match(route, /const narrow = /);
  assert.doesNotMatch(route, /withSearch\(applyUserListFilters/, "every count goes through narrow()");
  assert.match(route, /FROZEN_FILTER_NOT_INSTALLED_AR/);
});

test("parseFrozenFilter: only frozen=1", () => {
  assert.equal(FROZEN_KEY_FIELD, "admin_user_frozen");
  const p = (v: string | null) => ({ get: (n: string) => (n === "frozen" ? v : null) });
  assert.equal(parseFrozenFilter(p("1")), true);
  for (const v of [null, "", "0", "true", "yes"]) assert.equal(parseFrozenFilter(p(v)), false, String(v));
});

test("the SQL: admin_user_frozen is a service-role computed field over the open deletion requests", () => {
  const sql = read("supabase/migrations/20270107_40_l27_freeze_keeps_identity.sql");
  assert.match(sql, /create or replace function public\.admin_user_frozen\(p public\.profiles\)\s+returns boolean/);
  assert.match(sql, /r\.status in \('requested', 'purging', 'blocked'\)/);
});
