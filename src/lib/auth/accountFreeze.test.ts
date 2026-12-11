/**
 * accountFreeze.test.ts — the pure half of D6 (owner ٢٩٨): who counts as
 * frozen, the app_metadata it writes, the error codes and the Arabic copy.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/auth/accountFreeze.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ACCOUNT_FREEZE_KEY,
  ACCOUNT_FROZEN_PATH,
  ADMIN_FREEZE_AR,
  ADMIN_PURGE_CONFIRM_AR,
  DELETE_CONFIRM_PHRASE_AR,
  activeAppMetadata,
  classifyDeleteUserError,
  deletionErrorAr,
  freezeStateFromUser,
  frozenAppMetadata,
  frozenUntilAr,
  isAdminFreeze,
  isMissingAccountDeletionSchema,
  isRestoreTakenError,
  phraseMatches,
  RESTORE_LICENCE_TAKEN_AR,
  RESTORE_PHONE_TAKEN_AR,
  ADMIN_FREEZE_ACTION_AR,
  ADMIN_FREEZE_KEEPS_IDS_AR,
  ADMIN_PURGE_ACTION_AR,
  ADMIN_PURGE_FREES_IDS_AR,
  FROZEN_HELD_ACCOUNT_AR,
  FROZEN_HELD_ACCOUNT_EN,
  FROZEN_HELD_PHONE_AR,
  FROZEN_HELD_PHONE_EN,
} from "./accountFreeze.ts";

test("only app_metadata.account_deletion.status === 'frozen' freezes", () => {
  assert.deepEqual(freezeStateFromUser(null), { frozen: false, purgeAfter: null });
  assert.deepEqual(freezeStateFromUser(undefined), { frozen: false, purgeAfter: null });
  assert.deepEqual(freezeStateFromUser({}), { frozen: false, purgeAfter: null });
  assert.deepEqual(freezeStateFromUser({ app_metadata: {} }), { frozen: false, purgeAfter: null });
  assert.deepEqual(freezeStateFromUser({ app_metadata: { [ACCOUNT_FREEZE_KEY]: "frozen" } }), { frozen: false, purgeAfter: null });
  assert.deepEqual(freezeStateFromUser({ app_metadata: { [ACCOUNT_FREEZE_KEY]: null } }), { frozen: false, purgeAfter: null });
  assert.deepEqual(freezeStateFromUser({ app_metadata: { [ACCOUNT_FREEZE_KEY]: { status: "active" } } }), { frozen: false, purgeAfter: null });
  assert.deepEqual(freezeStateFromUser({ app_metadata: { [ACCOUNT_FREEZE_KEY]: { status: "Frozen" } } }), { frozen: false, purgeAfter: null });
  assert.deepEqual(
    freezeStateFromUser({ app_metadata: { [ACCOUNT_FREEZE_KEY]: { status: "frozen", purge_after: "2026-12-25T10:00:00.000Z" } } }),
    { frozen: true, purgeAfter: "2026-12-25T10:00:00.000Z" },
  );
  // a missing or non-string date still freezes — the gate never opens on a malformed date
  assert.deepEqual(freezeStateFromUser({ app_metadata: { [ACCOUNT_FREEZE_KEY]: { status: "frozen", purge_after: 5 } } }), { frozen: true, purgeAfter: null });
});

test("user_metadata is never read — the user can write it with his own token", () => {
  assert.equal(
    freezeStateFromUser({ user_metadata: { [ACCOUNT_FREEZE_KEY]: { status: "frozen" } }, app_metadata: {} }).frozen,
    false,
  );
  assert.equal(
    freezeStateFromUser({ user_metadata: { [ACCOUNT_FREEZE_KEY]: { status: "active" } }, app_metadata: { [ACCOUNT_FREEZE_KEY]: { status: "frozen" } } }).frozen,
    true,
  );
});

test("the metadata writers keep every other app_metadata key (provider, providers)", () => {
  const existing = { provider: "google", providers: ["google"], other: 1 };
  const frozen = frozenAppMetadata(existing, "2026-12-25T10:00:00.000Z");
  assert.deepEqual(frozen, {
    provider: "google",
    providers: ["google"],
    other: 1,
    [ACCOUNT_FREEZE_KEY]: { status: "frozen", purge_after: "2026-12-25T10:00:00.000Z" },
  });
  assert.equal(freezeStateFromUser({ app_metadata: frozen }).frozen, true);
  const active = activeAppMetadata(frozen);
  assert.deepEqual(active, { provider: "google", providers: ["google"], other: 1, [ACCOUNT_FREEZE_KEY]: { status: "active" } });
  assert.equal(freezeStateFromUser({ app_metadata: active }).frozen, false);
  assert.deepEqual(frozenAppMetadata(null, null), { [ACCOUNT_FREEZE_KEY]: { status: "frozen", purge_after: null } });
  assert.deepEqual(activeAppMetadata(["x"]), { [ACCOUNT_FREEZE_KEY]: { status: "active" } });
});

test("the frozen page path and the confirmation phrases", () => {
  assert.equal(ACCOUNT_FROZEN_PATH, "/account-frozen");
  assert.equal(DELETE_CONFIRM_PHRASE_AR, "احذف حسابي");
  assert.equal(ADMIN_PURGE_CONFIRM_AR, "حذف نهائي");
  assert.equal(phraseMatches("  احذف حسابي ", DELETE_CONFIRM_PHRASE_AR), true);
  assert.equal(phraseMatches("احذف  حسابي", DELETE_CONFIRM_PHRASE_AR), true);
  assert.equal(phraseMatches("احذف", DELETE_CONFIRM_PHRASE_AR), false);
  assert.equal(phraseMatches(undefined, DELETE_CONFIRM_PHRASE_AR), false);
  assert.equal(phraseMatches(42, DELETE_CONFIRM_PHRASE_AR), false);
});

test("missing schema codes — the code before 20261026_70 runs", () => {
  for (const code of ["42P01", "42883", "PGRST202", "PGRST205"]) assert.equal(isMissingAccountDeletionSchema(code), true, code);
  for (const code of ["42501", "55000", "23503", undefined, null, ""]) assert.equal(isMissingAccountDeletionSchema(code), false, String(code));
});

test("database refusals become Arabic", () => {
  assert.match(deletionErrorAr("ACCOUNT_DELETION_ADMIN"), /الإدارة/);
  assert.match(deletionErrorAr("ACCOUNT_DELETION_ENTITY_OWNER:firm"), /المكتب/);
  assert.match(deletionErrorAr("ACCOUNT_DELETION_ENTITY_OWNER:business"), /الشركة|الجهة/);
  assert.match(deletionErrorAr("ACCOUNT_PURGE_IN_PROGRESS"), /جارٍ/);
  assert.match(deletionErrorAr("something else"), /تعذّر/);
  assert.match(deletionErrorAr(undefined), /تعذّر/);
  assert.match(deletionErrorAr("ACCOUNT_DELETION_NO_USER"), /غير موجود/);
  assert.match(deletionErrorAr("ACCOUNT_DELETE_FIRM_ASSETS_LEFT: account …"), /لم يتغير شيء/);
});

test("L-27: a restore refused because a new account took the mobile / the licence says so, and that the account stays frozen", () => {
  const phone = deletionErrorAr("ACCOUNT_RESTORE_PHONE_TAKEN: another account took this mobile number while the account was frozen — not restored (20270105_10)");
  assert.equal(phone, RESTORE_PHONE_TAKEN_AR);
  assert.match(phone, /رقم الجوال/);
  assert.match(phone, /بقي الحساب مجمّداً/);
  const licence = deletionErrorAr("ACCOUNT_RESTORE_LICENCE_TAKEN: another verified lawyer took this licence number …");
  assert.equal(licence, RESTORE_LICENCE_TAKEN_AR);
  assert.match(licence, /رقم الترخيص/);
  assert.match(licence, /بقي الحساب مجمّداً/);
  assert.equal(isRestoreTakenError("ACCOUNT_RESTORE_PHONE_TAKEN: …"), true);
  assert.equal(isRestoreTakenError("ACCOUNT_RESTORE_LICENCE_TAKEN: …"), true);
  for (const m of ["ACCOUNT_PURGE_IN_PROGRESS", "confirmed_phone_taken", null, undefined]) assert.equal(isRestoreTakenError(m), false, String(m));
  // the tokens are the ones the database raises (Docker: supabase/tests/rls/l27_frozen_identity_release.test.sql)
  const sql = readFileSync(join(import.meta.dirname, "..", "..", "..", "supabase", "migrations", "20270105_10_l27_frozen_identity_release.sql"), "utf8");
  assert.match(sql, /errcode = '23505',\s+message = 'ACCOUNT_RESTORE_PHONE_TAKEN: /);
  assert.match(sql, /errcode = '23505',\s+message = 'ACCOUNT_RESTORE_LICENCE_TAKEN: /);
  // owner v3 (12-11): the release on freeze is gone (20270107_40), but a row
  // released before it is still reclaimed on the admin's restore — the
  // tokens above can still reach the app, so the mapping stays.
  const rev = readFileSync(join(import.meta.dirname, "..", "..", "..", "supabase", "migrations", "20270107_40_l27_freeze_keeps_identity.sql"), "utf8");
  const hold = rev.slice(rev.indexOf("create or replace function public.account_deletion_identity_hold()"));
  const body = hold.slice(0, hold.indexOf("$fn$;"));
  assert.ok(body.length > 0, "20270107_40 replaces the trigger function");
  assert.doesNotMatch(body, /account_identity_release/, "a freeze never releases again");
  assert.match(body, /perform public\.account_identity_reclaim\(new\.user_id, old\.released_identity\)/, "the restore of a row released before still reclaims");
});

// ── owner v3 (12-11), L-27 reversed: a freeze KEEPS the identifiers ─────────
test("L-27 reversed: a sign-up that hits an identifier says a frozen account keeps it, without naming any account", () => {
  for (const [ar, en] of [
    [FROZEN_HELD_PHONE_AR, FROZEN_HELD_PHONE_EN],
    [FROZEN_HELD_ACCOUNT_AR, FROZEN_HELD_ACCOUNT_EN],
  ] as const) {
    // conditional — the same words whoever holds it, so a typed number never tells whether ITS account is frozen
    assert.match(ar, /^إن كان /);
    assert.match(ar, /لحسابٍ مجمَّد/);
    assert.match(ar, /محجوز له/);
    assert.match(ar, /لا يتحرر إلا بحذف ذلك الحساب نهائياً/, "only the permanent delete frees it");
    assert.match(ar, /تواصل مع الدعم/, "the next step: support restores or frees it");
    assert.match(en, /^If this /);
    assert.match(en, /frozen account/);
    assert.match(en, /permanently deleted/);
    assert.match(en, /contact support/);
    for (const word of ["محامي", "عميل", "موثّق", "lawyer", "client"]) assert.ok(!ar.includes(word) && !en.includes(word), `no account kind: ${word}`);
  }
  assert.match(FROZEN_HELD_PHONE_AR, /هذا الرقم/);
  assert.match(FROZEN_HELD_PHONE_AR, /أو استعمل رقماً آخر/, "or another number");
  assert.match(FROZEN_HELD_ACCOUNT_AR, /هذا البريد أو الرقم/);
  assert.match(FROZEN_HELD_ACCOUNT_AR, /أو استعمل بريداً أو رقماً آخر/);
});

test("L-27 reversed: the admin's two actions say what they do to the e-mail, mobile and licence (owner's labels)", () => {
  assert.equal(ADMIN_FREEZE_ACTION_AR, "تجميد ٦٠ يوماً — لا يتيح التسجيل من جديد");
  assert.equal(ADMIN_PURGE_ACTION_AR, "حذف نهائي — يحرر البريد والجوال والترخيص");
  // the freeze's confirm keeps them; it never says a freeze frees anything
  assert.match(ADMIN_FREEZE_KEEPS_IDS_AR, /يبقى بريده وجواله ورقم ترخيصه محجوزة له/);
  assert.match(ADMIN_FREEZE_KEEPS_IDS_AR, /حتى الحذف النهائي/);
  for (const s of [ADMIN_FREEZE_ACTION_AR, ADMIN_FREEZE_KEEPS_IDS_AR]) assert.doesNotMatch(s, /يحرر|يتحرر|يُحرَّر|تحرير/, s);
  // the permanent delete frees them
  assert.match(ADMIN_PURGE_FREES_IDS_AR, /يتحرر بريده وجواله ورقم ترخيصه/);
});

test("an admin freeze is the administration's: only requested_by 'admin' counts, and the copy says so", () => {
  assert.equal(isAdminFreeze("admin"), true);
  for (const v of ["self", null, undefined, "", "ADMIN"]) assert.equal(isAdminFreeze(v), false, String(v));
  assert.equal(ADMIN_FREEZE_AR, "تم تجميد الحساب بقرار من الإدارة — تواصل مع الدعم");
});

test("a deleteUser failure: a key or the entity guard blocks for good, anything else retries", () => {
  assert.deepEqual(classifyDeleteUserError("update or delete on table \"users\" violates foreign key constraint \"x_fkey\" on table \"x\""), {
    outcome: "blocked",
    reason: "foreign_key",
  });
  assert.deepEqual(classifyDeleteUserError("Database error deleting user: ACCOUNT_DELETE_ENTITY_OWNER: account …"), {
    outcome: "blocked",
    reason: "entity_owner",
  });
  // GoTrue hides the database's reason behind this text; a refusal by the
  // database is deterministic (a key, a trigger), so it is not retried daily.
  assert.deepEqual(classifyDeleteUserError("Database error deleting user"), { outcome: "blocked", reason: "database_refused" });
  assert.deepEqual(classifyDeleteUserError("ACCOUNT_DELETE_FIRM_ASSETS_LEFT: account x still owns 1 firm row(s)"), {
    outcome: "blocked",
    reason: "firm_assets_left",
  });
  assert.deepEqual(classifyDeleteUserError("fetch failed"), { outcome: "retry", reason: "delete_failed" });
  assert.deepEqual(classifyDeleteUserError("User not found"), { outcome: "purged", reason: "already_gone" });
});

test("the frozen-until date is a Riyadh Gregorian date in Arabic", () => {
  // 22:30 UTC on 24 Dec is already 25 Dec in Riyadh
  const ar = frozenUntilAr("2026-12-24T22:30:00.000Z");
  assert.ok(ar && ar.includes("٢٥") && ar.includes("ديسمبر") && ar.includes("٢٠٢٦"), String(ar));
  assert.equal(frozenUntilAr("not a date"), null);
  assert.equal(frozenUntilAr(null), null);
  assert.equal(frozenUntilAr(""), null);
});
