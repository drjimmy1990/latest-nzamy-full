/**
 * accountBan.test.ts — release 29, E5 (owner v9, decision 5, 16 Dec 2026):
 * «حذف نهائي + حظر دائم» beside the ordinary permanent delete.
 *
 * The rules themselves run in the database (supabase/tests/rls/r29_delete_and_ban.test.sql);
 * here: the pure half, the server half over a stub client, and the wiring of the
 * routes and the screen.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/auth/accountBan.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ADMIN_BAN_ACTION_AR,
  ADMIN_BAN_CONFIRM_AR,
  BAN_REASON_MAX,
  BAN_REASON_MIN,
  banErrorAr,
  banErrorStatus,
  bannedIdentifiersAr,
  isHeldLicenceDbError,
  LICENCE_HELD_AR,
  parseBanReason,
} from "./accountBan.ts";
import { ADMIN_PURGE_CONFIRM_AR, deletionErrorAr, phraseMatches } from "./accountFreeze.ts";
import { translateAuthError } from "./translateAuthError.ts";
import { checkSignupPhone, signupPhoneVerdict, SIGNUP_EMAIL_HELD_AR, type SignupPhoneCheckDeps } from "../phoneOtp/signupPhoneCheck.ts";
import { PHONE_TAKEN_CODE } from "../phoneOtp/confirmedPhone.ts";
import { banAndClaimWith, liftAccountBanWith, listAccountBansWith, openAccountBanWith } from "../accountDeletion/accountBanServer.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("the option's name is the owner's, and neither typed phrase confirms the other action", () => {
  assert.equal(ADMIN_BAN_ACTION_AR, "حذف نهائي + حظر دائم");
  assert.equal(phraseMatches(ADMIN_PURGE_CONFIRM_AR, ADMIN_BAN_CONFIRM_AR), false);
  assert.equal(phraseMatches(ADMIN_BAN_CONFIRM_AR, ADMIN_PURGE_CONFIRM_AR), false);
});

test("the reason is mandatory: 10 to 300 characters after trimming, as the database counts them", () => {
  assert.equal(BAN_REASON_MIN, 10);
  assert.equal(BAN_REASON_MAX, 300);
  for (const bad of [undefined, null, 5, "", "          ", "  123456789  ", "س".repeat(301)]) {
    assert.equal(parseBanReason(bad).ok, false, String(bad));
  }
  assert.deepEqual(parseBanReason("  1234567890  "), { ok: true, reason: "1234567890" });
  assert.equal(parseBanReason("س".repeat(300)).ok, true);
});

test("what was banned, in words", () => {
  assert.equal(bannedIdentifiersAr(["phone", "email", "licence"]), "الجوال والبريد الإلكتروني ورقم الترخيص");
  assert.equal(bannedIdentifiersAr(["phone"]), "الجوال");
  assert.equal(bannedIdentifiersAr([]), "");
});

test("each refusal of the database has its sentence and status; the delete's own keep theirs", () => {
  const cases: Array<[string, string, number]> = [
    ["22023", "ACCOUNT_BAN_REASON", 400],
    ["42501", "ACCOUNT_BAN_FORBIDDEN", 403],
    ["55000", "ACCOUNT_BAN_SELF", 409],
    ["55000", "ACCOUNT_BAN_STAFF", 409],
    ["55000", "ACCOUNT_BAN_NOTHING", 409],
    ["P0002", "ACCOUNT_BAN_NO_USER", 404],
    ["P0002", "ACCOUNT_BAN_NOT_FOUND", 404],
    ["55000", "ACCOUNT_PURGE_IN_PROGRESS", 409],
    ["PGRST202", "Could not find the function", 503],
    ["XX000", "boom", 500],
  ];
  const seen = new Set<string>();
  for (const [code, message, status] of cases) {
    assert.equal(banErrorStatus({ code, message }), status, message);
    const ar = banErrorAr({ code, message });
    assert.ok(/[؀-ۿ]/.test(ar) && !/ACCOUNT_|PGRST|boom/.test(ar), message);
    seen.add(ar);
  }
  assert.equal(seen.size, cases.length, "one sentence each");
  assert.equal(banErrorAr({ code: "55000", message: "ACCOUNT_PURGE_IN_PROGRESS" }), deletionErrorAr("ACCOUNT_PURGE_IN_PROGRESS"));
});

// ── the server half ──────────────────────────────────────────────────────────

type Reply = { data?: unknown; error?: { code?: string; message?: string } | null; count?: number };
function fakeAdmin(replies: Record<string, Reply>) {
  const calls: Array<[string, unknown]> = [];
  const admin = {
    rpc: async (name: string, args: unknown) => {
      calls.push([name, args]);
      return { data: null, error: null, ...replies[name] };
    },
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "is", "eq", "in", "order", "limit"]) {
        chain[m] = (...args: unknown[]) => {
          calls.push([`${table}.${m}`, args]);
          return chain;
        };
      }
      const answer = { data: null, error: null, ...replies[table] };
      chain.maybeSingle = async () => answer;
      chain.then = (ok: (v: unknown) => unknown) => Promise.resolve(answer).then(ok);
      return chain;
    },
  };
  return { admin: admin as never, calls };
}

test("the order goes to the one function that bans AND claims (one transaction), never to two calls", async () => {
  const { admin, calls } = fakeAdmin({ account_ban_and_claim: { data: { ban_id: "b", request_id: "r", identifiers: ["phone"] } } });
  assert.deepEqual(await banAndClaimWith(admin, { actorId: "a", userId: "u", reason: "سبب واضح للحظر" }), {
    ok: true, banId: "b", requestId: "r", identifiers: ["phone"],
  });
  assert.deepEqual(calls, [["account_ban_and_claim", { p_actor: "a", p_user: "u", p_reason: "سبب واضح للحظر" }]]);

  const refused = await banAndClaimWith(fakeAdmin({ account_ban_and_claim: { error: { code: "55000", message: "ACCOUNT_BAN_STAFF" } } }).admin, { actorId: "a", userId: "u", reason: "x" });
  assert.equal(!refused.ok && refused.status, 409);
  // a reply without its ids is a failure, never a delete without a ban
  const odd = await banAndClaimWith(fakeAdmin({ account_ban_and_claim: { data: {} } }).admin, { actorId: "a", userId: "u", reason: "x" });
  assert.equal(!odd.ok && odd.status, 500);
});

test("lifting: the whole ban, or one identifier", async () => {
  const { admin, calls } = fakeAdmin({ account_ban_lift: { data: { released: ["licence"], left: ["phone"] } } });
  assert.deepEqual(await liftAccountBanWith(admin, { actorId: "a", banId: "b", reason: "ترخيص محامٍ آخر", identifier: "licence" }), { ok: true, released: ["licence"], left: ["phone"] });
  assert.deepEqual(calls[0], ["account_ban_lift", { p_actor: "a", p_ban: "b", p_reason: "ترخيص محامٍ آخر", p_identifier: "licence" }]);
  const gone = await liftAccountBanWith(fakeAdmin({ account_ban_lift: { error: { code: "P0002", message: "ACCOUNT_BAN_NOT_FOUND" } } }).admin, { actorId: "a", banId: "b", reason: "x", identifier: null });
  assert.equal(!gone.ok && gone.status, 404);
});

test("an open ban is found; before the migration, or when the read fails, the ordinary delete goes on as today", async () => {
  assert.equal(await openAccountBanWith(fakeAdmin({ account_bans: { data: { id: "b" } } }).admin, "u"), true);
  assert.equal(await openAccountBanWith(fakeAdmin({ account_bans: { data: null } }).admin, "u"), false);
  assert.equal(await openAccountBanWith(fakeAdmin({ account_bans: { error: { code: "PGRST205" } } }).admin, "u"), false);
  const silent = console.error;
  console.error = () => {};
  try {
    assert.equal(await openAccountBanWith(fakeAdmin({ account_bans: { error: { code: "XX000", message: "down" } } }).admin, "u"), false);
  } finally {
    console.error = silent;
  }
});

test("the list: open bans only, the mobile as it is dialled, who ordered it, and whether the account is still there", async () => {
  const { admin, calls } = fakeAdmin({
    account_bans: {
      data: [
        { id: "b1", account_id: "u1", phone_key: "966500000001", email_key: "a@example.test", licence_key: null, reason: "سبب طويل كافٍ", banned_by: "s", banned_at: "2026-12-17T10:00:00Z" },
        { id: "b2", account_id: "u2", phone_key: null, email_key: null, licence_key: "45/1", reason: "سبب طويل كافٍ", banned_by: "s", banned_at: "2026-12-16T10:00:00Z" },
      ],
      count: 2,
    },
    profiles: { data: [{ id: "s", display_name: "مشرف" }, { id: "u2", display_name: "x" }] },
  });
  const list = await listAccountBansWith(admin);
  assert.ok(list.ok);
  assert.equal(list.total, 2);
  assert.deepEqual(list.bans.map((b) => [b.id, b.phone, b.email, b.licence, b.bannedBy, b.accountLeft]), [
    ["b1", "+966500000001", "a@example.test", null, "مشرف", false],
    ["b2", null, null, "45/1", "مشرف", true],
  ]);
  assert.ok(calls.some(([name, args]) => name === "account_bans.is" && JSON.stringify(args) === JSON.stringify(["lifted_at", null])));
  const missing = await listAccountBansWith(fakeAdmin({ account_bans: { error: { code: "PGRST205" } } }).admin);
  assert.equal(!missing.ok && missing.status, 503);
});

// ── the sign-up form's answer ────────────────────────────────────────────────

test("after a refused sign-up: the mobile first, then the e-mail or the licence — and never the word «ban»", async () => {
  const asked: unknown[] = [];
  const deps = (taken: boolean, held: "email" | "licence" | null): SignupPhoneCheckDeps => ({
    allow: () => true,
    captcha: async () => "ok",
    unavailable: async () => taken,
    held: async (email, licence) => { asked.push([email, licence]); return held; },
  });
  const input = { phone: "0500000001", email: " a@example.test ", licence: "45/1", visitor: "v" };

  const phone = await checkSignupPhone(deps(true, "email"), input);
  assert.equal(phone.body.code, PHONE_TAKEN_CODE);
  assert.deepEqual(asked, [], "a taken mobile is already the answer");

  for (const [held, verdict] of [["email", "email_held"], ["licence", "licence_held"]] as const) {
    const a = await checkSignupPhone(deps(false, held), input);
    assert.equal(a.status, 409);
    assert.equal(signupPhoneVerdict(a.status, a.body), verdict);
    assert.equal(/حظر|محظور|ban/i.test(String(a.body.error)), false);
  }
  assert.deepEqual(asked[0], ["a@example.test", "45/1"]);
  assert.equal(SIGNUP_EMAIL_HELD_AR, translateAuthError({ code: "user_already_exists" }, { context: "signup", isAr: true }), "the existing notice");

  // neither held → the server error, as before; and the first check (mobile only) asks nothing more
  assert.deepEqual((await checkSignupPhone(deps(false, null), input)).body, { ok: true });
  asked.length = 0;
  await checkSignupPhone(deps(false, "email"), { phone: "0500000001", visitor: "v" });
  assert.deepEqual(asked, []);
});

// ── the wiring ───────────────────────────────────────────────────────────────

const userRoute = read("../../app/api/v1/admin/users/[id]/route.ts");
const del = userRoute.slice(userRoute.indexOf("export async function DELETE("));

test("DELETE ?mode=purge_ban: super admin only, its own typed phrase, the reason, then the order — before any delete", () => {
  const gate = del.indexOf('mode === "purge_ban" && gate.role !== "super_admin"');
  assert.ok(gate > 0 && del.slice(gate, gate + 160).includes("status: 403"));
  const phrase = del.indexOf("phraseMatches(body?.confirm, ADMIN_BAN_CONFIRM_AR)");
  const reason = del.indexOf("parseBanReason(body?.reason)");
  const order = del.indexOf("banAndClaimWith(");
  const purge = del.indexOf("purgeNowWith(");
  assert.ok(gate < phrase && phrase < order && reason > 0 && reason < order && order < purge);
  assert.ok(del.includes("ADMIN_BAN_TEAM_AR"), "a team account is refused before the order");
});

test("a banned account is neither restored nor deleted «with its identifiers freed» while the ban is open", () => {
  const cancel = del.slice(del.indexOf('if (mode === "cancel")'), del.indexOf("cancelAccountFreezeWith("));
  assert.match(cancel, /if \(await openAccountBanWith\(adminClient, userId\)\) \{\s*return NextResponse\.json\(\{ error: BANNED_NO_RESTORE_AR \}, \{ status: 409 \}\);/);
  assert.match(del, /await openAccountBanWith\(adminClient, userId\)\) \{\s*return NextResponse\.json\(\{ error: BANNED_PURGE_AR \}, \{ status: 409 \}\);/);
});

test("the ban is undone when the account ends active, and stays when it ends frozen", () => {
  const blocked = del.slice(del.indexOf("if (!now.ok)"), del.indexOf("revalidateLawyerCityPages();"));
  assert.match(blocked, /const lifted = order && !now\.frozen\s*\? await liftAccountBanWith\(/);
  assert.ok(blocked.includes("BAN_KEPT_AR"));
});

test("a licence number under a ban is refused with its own sentence, before the slug's 23505 and the «try again» one", () => {
  assert.equal(isHeldLicenceDbError({ message: "account_banned_licence: this licence number may not be used on an account" }), true);
  assert.equal(isHeldLicenceDbError({ message: 'duplicate key value violates unique constraint "uq_lawyer_profiles_slug"' }), false);
  assert.equal(isHeldLicenceDbError(null), false);
  assert.equal(/حظر|محظور/.test(LICENCE_HELD_AR), false);
  const profile = read("../../app/api/v1/profile/route.ts");
  const held = profile.indexOf("if (isHeldLicenceDbError(error))");
  assert.ok(held > 0 && held < profile.indexOf('if (error.code === "23505" && "slug" in lawyerUpdates)'));
  const service = read("../lawyerSignup/service.ts");
  assert.match(service, /if \(isHeldLicenceDbError\(writeErr\)\) return \{ ok: false, status: 409, error: LICENCE_HELD_AR \};/);
});

test("the two ban routes: super admin only, never cached, the lift needs a reason", () => {
  const list = read("../../app/api/v1/admin/account-bans/route.ts");
  const lift = read("../../app/api/v1/admin/account-bans/[id]/lift/route.ts");
  for (const src of [list, lift]) {
    assert.ok(src.includes('await requireStaff("users.delete")'));
    assert.match(src, /gate\.role !== "super_admin"/);
  }
  assert.ok(list.includes("no-store"));
  assert.ok(lift.indexOf("parseBanReason(") > 0 && lift.indexOf("parseBanReason(") < lift.indexOf("liftAccountBanWith("));
});

test("the users screen: the new row action opens a dialog, beside an unchanged ordinary delete", () => {
  const page = read("../../app/dashboard/admin/users/page.tsx");
  assert.match(page, /\{ label: ADMIN_PURGE_ACTION_AR, icon: Trash, danger: true, onClick: handlePurgeNow \}/);
  assert.match(page, /\{ label: ADMIN_BAN_ACTION_AR, icon: Prohibit, danger: true, onClick: \(\) => setBanOpen\(true\) \}/);
  assert.match(page, /\{staffRole === "super_admin" && <AccountBansPanel/);
  const dialog = read("../../app/dashboard/admin/users/DeleteAndBanDialog.tsx");
  assert.ok(dialog.includes("mode=purge_ban"));
  assert.match(dialog, /role="dialog" aria-modal="true"/);
  // nothing is sent until both the phrase and the reason are right
  assert.match(dialog, /disabled=\{busy \|\| !ready\}/);
});
