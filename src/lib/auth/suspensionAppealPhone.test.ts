/**
 * suspensionAppealPhone.test.ts — release 18 (optional lawyer e-mail), Task 7:
 * a suspended lawyer who has NO e-mail (GoTrue address = the no-email
 * placeholder, profiles.email NULL) can still file a suspension appeal, with
 * the mobile on file.
 *
 * The appeal route is public (a suspended account cannot sign in), so the form
 * on /account-suspended asks for the account. Before release 18 it asked for
 * the e-mail and found the account with `profiles.email ilike …` — never a
 * match for an e-mail-less account. Now:
 *
 *   - parseAppeal reads ONE «البريد الإلكتروني أو رقم الجوال» value
 *     (`identifier`, classified by classifyLoginInput, as /login does) — the
 *     older `{ email, message }` body is kept on exactly its old rules;
 *   - a mobile names the account through public.phone_sign_in_target (only its
 *     user_id is used), then the same freeze lookup + insert as the e-mail path
 *     (insertAppealForUser);
 *   - the typed placeholder address is refused like a bad e-mail;
 *   - the route's answer never depends on whether anything matched.
 *
 * Namespace imports, so a symbol missing on the base commit fails an
 * assertion instead of the whole module load.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/auth/suspensionAppealPhone.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as terms from "./suspensionTerms.ts";
import * as server from "../accountSuspension/suspensionServer.ts";
import { loginInputMessage } from "./loginIdentifierInput.ts";
import { noEmailAddress } from "./noEmail.ts";

const { APPEAL_AR, parseAppeal } = terms;
const MSG = "أعترض على الإيقاف لأنه خطأ";
const PLACEHOLDER = noEmailAddress("3f2b1c4d-1111-4222-8333-444455556666");
const idMessage = (reason: "empty" | "email" | "not_saudi_mobile" | "neither") =>
  loginInputMessage({ ok: false, reason }, true);

// ── parseAppeal ─────────────────────────────────────────────────────────────

test("parseAppeal: the older { email, message } body keeps its rules, now tagged kind \"email\"", () => {
  assert.deepEqual(parseAppeal({ email: " A@B.co ", message: `  ${MSG}  ` }), {
    ok: true,
    kind: "email",
    email: "a@b.co",
    message: MSG,
  });
  assert.deepEqual(parseAppeal({}), { ok: false, error: APPEAL_AR.required });
  assert.deepEqual(parseAppeal({ email: "", message: MSG }), { ok: false, error: APPEAL_AR.required });
  assert.deepEqual(parseAppeal({ email: "a@b.co", message: "" }), { ok: false, error: APPEAL_AR.required });
  // the e-mail key stays e-mail only: a number there is a bad e-mail, as before
  assert.deepEqual(parseAppeal({ email: "nope", message: MSG }), { ok: false, error: APPEAL_AR.badEmail });
  assert.deepEqual(parseAppeal({ email: "0512345678", message: MSG }), { ok: false, error: APPEAL_AR.badEmail });
  // the old 320-character cap, not the login field's 254
  const long = `${"a".repeat(300)}@b.co`;
  const r = parseAppeal({ email: long, message: MSG });
  assert.equal(r.ok && r.kind === "email" && r.email, long);
  assert.deepEqual(parseAppeal({ email: `${"a".repeat(320)}@b.co`, message: MSG }), { ok: false, error: APPEAL_AR.badEmail });
  assert.deepEqual(parseAppeal({ email: "a@b.co", message: "قصير" }), { ok: false, error: APPEAL_AR.short });
  assert.deepEqual(parseAppeal({ email: "a@b.co", message: "x".repeat(3001) }), { ok: false, error: APPEAL_AR.long });
});

test("parseAppeal: a Saudi mobile in `identifier` → kind \"phone\" in E.164", () => {
  for (const typed of ["0512345678", "+966512345678", " 05 1234 5678 ", "00966512345678", "٠٥١٢٣٤٥٦٧٨"]) {
    assert.deepEqual(
      parseAppeal({ identifier: typed, message: `  ${MSG}  ` }),
      { ok: true, kind: "phone", phone: "+966512345678", message: MSG },
      typed,
    );
  }
});

test("parseAppeal: an e-mail in `identifier` → kind \"email\", lower-cased", () => {
  assert.deepEqual(parseAppeal({ identifier: " A@B.co ", message: MSG }), {
    ok: true,
    kind: "email",
    email: "a@b.co",
    message: MSG,
  });
  // identifier wins when both keys are sent
  const both = parseAppeal({ identifier: "0512345678", email: "a@b.co", message: MSG });
  assert.equal(both.ok && both.kind, "phone");
});

test("parseAppeal: the typed no-email placeholder is refused like a bad e-mail, on both keys and in any case", () => {
  for (const addr of [PLACEHOLDER, PLACEHOLDER.toUpperCase(), ` ${PLACEHOLDER} `]) {
    assert.deepEqual(parseAppeal({ email: addr, message: MSG }), { ok: false, error: APPEAL_AR.badEmail }, addr);
    assert.deepEqual(parseAppeal({ identifier: addr, message: MSG }), { ok: false, error: idMessage("email") }, addr);
  }
});

test("parseAppeal: `identifier` refusals name both choices; the message rules are unchanged", () => {
  assert.deepEqual(parseAppeal({ identifier: "", message: MSG }), { ok: false, error: idMessage("empty") });
  assert.deepEqual(parseAppeal({ identifier: "   ", message: MSG }), { ok: false, error: idMessage("empty") });
  assert.deepEqual(parseAppeal({ identifier: "hello", message: MSG }), { ok: false, error: idMessage("neither") });
  assert.deepEqual(parseAppeal({ identifier: "a@b", message: MSG }), { ok: false, error: idMessage("email") });
  assert.deepEqual(parseAppeal({ identifier: "+201001234567", message: MSG }), { ok: false, error: idMessage("not_saudi_mobile") });
  assert.deepEqual(parseAppeal({ identifier: "0112345678", message: MSG }), { ok: false, error: idMessage("not_saudi_mobile") });
  assert.deepEqual(parseAppeal({ identifier: "0512345678", message: "" }), { ok: false, error: APPEAL_AR.short });
  assert.deepEqual(parseAppeal({ identifier: "0512345678", message: "قصير" }), { ok: false, error: APPEAL_AR.short });
  assert.deepEqual(parseAppeal({ identifier: "0512345678", message: "x".repeat(3001) }), { ok: false, error: APPEAL_AR.long });
  assert.equal(parseAppeal({ identifier: "0512345678", message: "x".repeat(10) }).ok, true);
});

// ── the lookup split ────────────────────────────────────────────────────────

type Answer = { data?: unknown; error?: { code?: string; message?: string } | null };

/** A chainable fake of `db.from(table)…` + `db.rpc(name, args)` that records every call. */
function fakeDb(answers: Record<string, Answer[]>, rpcAnswer?: Answer | (() => never)) {
  const calls: Array<{ table: string; ops: Array<[string, unknown[]]> }> = [];
  const rpcCalls: Array<[string, unknown]> = [];
  const db = {
    from(table: string) {
      const entry = { table, ops: [] as Array<[string, unknown[]]> };
      calls.push(entry);
      const answer = (answers[table] ?? []).shift() ?? { data: null, error: null };
      const chain: Record<string, unknown> = {};
      for (const op of ["select", "insert", "eq", "ilike", "is", "limit", "maybeSingle"]) {
        chain[op] = (...args: unknown[]) => {
          entry.ops.push([op, args]);
          return chain;
        };
      }
      chain.then = (resolve: (v: unknown) => void) => resolve({ data: answer.data ?? null, error: answer.error ?? null });
      return chain;
    },
    rpc(name: string, args: unknown) {
      rpcCalls.push([name, args]);
      if (typeof rpcAnswer === "function") return rpcAnswer();
      const a: Answer = rpcAnswer ?? { data: null, error: null };
      return Promise.resolve({ data: a.data ?? null, error: a.error ?? null });
    },
  };
  return { db: db as never, calls, rpcCalls };
}

type InsertFn = (db: never, args: Record<string, string>) => Promise<unknown>;
const fn = (name: string): InsertFn => {
  const f = (server as Record<string, unknown>)[name];
  assert.equal(typeof f, "function", `${name} is exported`);
  return f as InsertFn;
};

const PHONE = "+966512345678";
const TARGET = { ok: true, user_id: "u-7", email: PLACEHOLDER };

test("insertAppealForUser: the open freeze, then the appeal row — for a user id from either path", async () => {
  const insertAppealForUser = fn("insertAppealForUser");
  const ok = fakeDb({ account_suspension_freezes: [{ data: { id: "f-7" } }], account_suspension_appeals: [{ data: null }] });
  assert.deepEqual(await insertAppealForUser(ok.db, { userId: "u-7", message: MSG }), { state: "recorded" });
  assert.deepEqual(ok.calls.map((c) => c.table), ["account_suspension_freezes", "account_suspension_appeals"]);
  const freeze = ok.calls[0].ops;
  assert.deepEqual(freeze.find(([op]) => op === "eq")?.[1], ["user_id", "u-7"]);
  assert.deepEqual(freeze.find(([op]) => op === "is")?.[1], ["lifted_at", null]);
  assert.deepEqual(ok.calls[1].ops.find(([op]) => op === "insert")?.[1][0], { freeze_id: "f-7", user_id: "u-7", message: MSG });

  const none = fakeDb({ account_suspension_freezes: [{ data: null }] });
  assert.deepEqual(await insertAppealForUser(none.db, { userId: "u-7", message: MSG }), { state: "no_suspension" });
  assert.equal(none.calls.length, 1, "no insert without an open suspension");
  const missing = fakeDb({ account_suspension_freezes: [{ error: { code: "42P01" } }] });
  assert.deepEqual(await insertAppealForUser(missing.db, { userId: "u-7", message: MSG }), { state: "migration_missing" });
  const full = fakeDb({ account_suspension_freezes: [{ data: { id: "f-7" } }], account_suspension_appeals: [{ error: { code: "23505" } }] });
  assert.deepEqual(await insertAppealForUser(full.db, { userId: "u-7", message: MSG }), { state: "already_pending" });
  const broken = fakeDb({ account_suspension_freezes: [{ error: { code: "XX000" } }] });
  assert.deepEqual(await insertAppealForUser(broken.db, { userId: "u-7", message: MSG }), { state: "failed", error: "XX000" });
});

test("insertAppealByPhoneWith: mobile → phone_sign_in_target user_id → open freeze → appeal; profiles is never read", async () => {
  const byPhone = fn("insertAppealByPhoneWith");
  const ok = fakeDb(
    { account_suspension_freezes: [{ data: { id: "f-7" } }], account_suspension_appeals: [{ data: null }] },
    { data: TARGET },
  );
  assert.deepEqual(await byPhone(ok.db, { phone: PHONE, message: MSG }), { state: "recorded" });
  assert.deepEqual(ok.rpcCalls, [["phone_sign_in_target", { p_phone: PHONE }]]);
  assert.deepEqual(ok.calls.map((c) => c.table), ["account_suspension_freezes", "account_suspension_appeals"]);
  assert.deepEqual(ok.calls[0].ops.find(([op]) => op === "eq")?.[1], ["user_id", "u-7"]);
  assert.deepEqual(ok.calls[1].ops.find(([op]) => op === "insert")?.[1][0], { freeze_id: "f-7", user_id: "u-7", message: MSG });

  // not suspended / three already waiting: the same outcomes as the e-mail path
  const notSuspended = fakeDb({ account_suspension_freezes: [{ data: null }] }, { data: TARGET });
  assert.deepEqual(await byPhone(notSuspended.db, { phone: PHONE, message: MSG }), { state: "no_suspension" });
  const twice = fakeDb(
    { account_suspension_freezes: [{ data: { id: "f-7" } }], account_suspension_appeals: [{ error: { code: "23505" } }] },
    { data: TARGET },
  );
  assert.deepEqual(await byPhone(twice.db, { phone: PHONE, message: MSG }), { state: "already_pending" });
});

test("insertAppealByPhoneWith: no single account for the mobile → no_suspension, with no further read", async () => {
  const byPhone = fn("insertAppealByPhoneWith");
  const answers: unknown[] = [
    { ok: false, reason: "no_account" },
    { ok: false, reason: "shared" },
    { ok: false, reason: "sso" },
    { ok: false, reason: "no_email" },
    { ok: false, reason: "bad_number" },
    null,
    [],
    "u-7",
    { ok: true },
    { ok: true, user_id: 7 },
    { ok: "true", user_id: "u-7" },
    { ok: false, user_id: "u-7" },
  ];
  for (const data of answers) {
    const f = fakeDb({}, { data });
    assert.deepEqual(await byPhone(f.db, { phone: PHONE, message: MSG }), { state: "no_suspension" }, JSON.stringify(data));
    assert.equal(f.calls.length, 0, `no table read after ${JSON.stringify(data)}`);
  }
});

test("insertAppealByPhoneWith: a failed lookup is `failed` (the route's 500), never a throw", async () => {
  const byPhone = fn("insertAppealByPhoneWith");
  const err = fakeDb({}, { error: { code: "PGRST202", message: "not found" } });
  assert.deepEqual(await byPhone(err.db, { phone: PHONE, message: MSG }), { state: "failed", error: "PGRST202" });
  assert.equal(err.calls.length, 0);
  const thrown = fakeDb({}, () => {
    throw new Error("network");
  });
  assert.deepEqual(await byPhone(thrown.db, { phone: PHONE, message: MSG }), { state: "failed", error: "network" });
});

test("insertAppealWith (the e-mail path) is unchanged: profiles ilike as a literal, and never the mobile resolver", async () => {
  assert.equal(typeof (server as Record<string, unknown>).insertAppealForUser, "function", "the shared tail exists");
  const ok = fakeDb({
    profiles: [{ data: { id: "u-1" } }],
    account_suspension_freezes: [{ data: { id: "f-1" } }],
    account_suspension_appeals: [{ data: null }],
  });
  assert.deepEqual(await server.insertAppealWith(ok.db, { email: "a@b.co", message: MSG }), { state: "recorded" });
  assert.deepEqual(ok.calls.map((c) => c.table), ["profiles", "account_suspension_freezes", "account_suspension_appeals"]);
  assert.deepEqual(ok.calls[0].ops.find(([op]) => op === "ilike")?.[1], ["email", "a@b.co"]);
  assert.deepEqual(ok.calls[2].ops.find(([op]) => op === "insert")?.[1][0], { freeze_id: "f-1", user_id: "u-1", message: MSG });
  assert.equal(ok.rpcCalls.length, 0, "the e-mail path never calls an RPC");

  const wild = fakeDb({ profiles: [{ data: null }] });
  assert.deepEqual(await server.insertAppealWith(wild.db, { email: "a_b%c@d.co", message: MSG }), { state: "no_suspension" });
  assert.deepEqual(wild.calls[0].ops.find(([op]) => op === "ilike")?.[1], ["email", String.raw`a\_b\%c@d.co`]);
  assert.equal(wild.calls.length, 1);
  assert.equal(wild.rpcCalls.length, 0);

  const profileErr = fakeDb({ profiles: [{ error: { code: "XX000" } }] });
  assert.deepEqual(await server.insertAppealWith(profileErr.db, { email: "a@b.co", message: MSG }), { state: "failed", error: "XX000" });
});

// ── wiring: the route and the page ──────────────────────────────────────────

const SRC = join(import.meta.dirname, "..", "..");

/** CRLF, block comments, JSX comments and whole-line `//` comments out. */
function stripComments(source: string): string {
  return source
    .replace(/\r\n/g, "\n")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
}
const read = (rel: string) => stripComments(readFileSync(join(SRC, rel), "utf8"));

test("route: the parsed union picks the lookup; one answer whatever matched", () => {
  const s = read("app/api/v1/suspension-appeal/route.ts");
  assert.match(s, /import\s*\{[^}]*\binsertAppealByPhoneWith\b[^}]*\}\s*from\s*"@\/lib\/accountSuspension\/suspensionServer"/);
  assert.match(s, /import\s*\{[^}]*\binsertAppealWith\b[^}]*\}\s*from\s*"@\/lib\/accountSuspension\/suspensionServer"/);
  assert.match(
    s,
    /parsed\.kind\s*===\s*"phone"\s*\?\s*await\s+insertAppealByPhoneWith\(\s*admin\s*,\s*\{\s*phone:\s*parsed\.phone\s*,\s*message:\s*parsed\.message\s*\}\s*\)\s*:\s*await\s+insertAppealWith\(\s*admin\s*,\s*\{\s*email:\s*parsed\.email\s*,\s*message:\s*parsed\.message\s*\}\s*\)/,
  );
  assert.equal((s.match(/APPEAL_AR\.received/g) ?? []).length, 1, "one success answer");
  assert.equal(/no_suspension|already_pending|recorded/.test(s), false, "the route never answers differently for what matched");
});

test("page: one «البريد الإلكتروني أو رقم الجوال» field, a text input, sent as `identifier`", () => {
  const s = read("app/account-suspended/page.tsx");
  assert.ok(s.includes("البريد الإلكتروني أو رقم الجوال"), "the new label");
  assert.equal(s.includes("بريد الحساب الإلكتروني"), false, "the e-mail-only label is gone");
  assert.equal(/type="email"/.test(s), false, "a type=email input would block a mobile before sendAppeal runs");
  assert.match(s, /<input\s+type="text"\s+value=\{email\}/);
  assert.match(s, /const check\s*=\s*parseAppeal\(\s*\{\s*identifier:\s*email\s*,\s*message\s*\}\s*\)\s*;/);
  assert.match(
    s,
    /body:\s*JSON\.stringify\(\s*\{\s*identifier:\s*check\.kind\s*===\s*"email"\s*\?\s*check\.email\s*:\s*check\.phone\s*,\s*message:\s*check\.message\s*\}\s*\)/,
  );
  // Task 5's prefill is kept: a real e-mail only, never the placeholder
  assert.match(s, /const real\s*=\s*realEmailOrNull\(\s*user\.email\s*\)\s*;/);
});
