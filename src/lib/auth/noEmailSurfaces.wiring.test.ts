/**
 * noEmailSurfaces.wiring.test.ts — release 18 (optional lawyer e-mail), Task 5:
 * the no-email placeholder (`<uuid>@no-email.invalid`, noEmail.ts) is never
 * shown and never forwarded.
 *
 * An e-mail-less lawyer's GoTrue e-mail — and so the session's `user.email` —
 * is the placeholder; `profiles.email` is NULL for them (20270113_10). Every
 * surface that read the session / GoTrue address now reads it through
 * realEmailOrNull: a display to the owner or to staff shows
 * NO_EMAIL_LABEL_AR («بلا بريد — يدخل برقم الجوال»), a copied value
 * (prefill, metadata, audit row, a name fallback) gets nothing.
 *
 * One block per edited file. `.tsx` files cannot be imported under
 * `node --test`, so they are read as text: CRLF and comments stripped, every
 * anchor asserted present before anything else is checked. Pure modules are
 * also driven for real (mapSupabaseUser, adminUserSearchClause).
 *
 * The last block pins the surfaces the brief listed that needed NO edit: they
 * read `profiles.email` (NULL for these accounts), never the session's.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { User } from "@supabase/supabase-js";

import { noEmailAddress } from "./noEmail.ts";
import { mapSupabaseUser } from "../../hooks/userSession.ts";
import { adminUserSearchClause } from "../admin/userSearch.ts";
import * as testBatches from "../testBatches/testBatches.ts";

const SRC = join(import.meta.dirname, "..", "..");

/** Block comments, JSX comments and whole-line `//` comments out; `https://` inside a string survives. */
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

/** `import { …name… } from "<from>"` — named import, any order, any spacing. */
function importsNamed(source: string, name: string, from: string): boolean {
  const esc = from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`import\\s*(?:type\\s*)?\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*"${esc}"`).test(source);
}

const PLACEHOLDER = noEmailAddress("3f2b1c4d-1111-4222-8333-444455556666");

// ── settings › profile tab ──────────────────────────────────────────────────
test("ProfileTab: the e-mail field reads through realEmailOrNull and shows the label when there is none", () => {
  const s = read("app/settings/components/tabs/ProfileTab.tsx");
  assert.ok(importsNamed(s, "realEmailOrNull", "@/lib/auth/noEmail"), "imports realEmailOrNull");
  assert.ok(importsNamed(s, "NO_EMAIL_LABEL_AR", "@/lib/auth/noEmail"), "imports NO_EMAIL_LABEL_AR");

  const shown = s.match(/const shownVal\s*=\s*([^;]+);/);
  assert.ok(shown, "anchor: const shownVal = …");
  assert.match(shown[1], /field\.key\s*===\s*"email"[\s\S]*realEmailOrNull\(\s*val\s*\)\s*\?\?\s*""/, "the e-mail value is realEmailOrNull(val) ?? \"\"");

  const noEmail = s.match(/const noEmail\s*=\s*([^;]+);/);
  assert.ok(noEmail, "anchor: const noEmail = …");
  assert.match(noEmail[1], /\bready\b/, "only once the read finished");
  assert.match(noEmail[1], /!loadFailed\b/, "never on a failed read");
  assert.match(noEmail[1], /\bisLoggedIn\b/, "never for a signed-out (stale) session");

  assert.ok(s.indexOf("value={shownVal}") > -1, "anchor: the input renders shownVal");
  assert.equal(s.includes("value={val}"), false, "the raw form value is no longer rendered");
  assert.match(
    s,
    /noEmail\s*\?\s*NO_EMAIL_LABEL_AR\s*:\s*"البريد الإلكتروني مرتبط بحساب الدخول ولا يُعدَّل من هنا\."/,
    "the label replaces the «linked to the login» hint when there is no e-mail",
  );
});

// Moved here from src/lib/account/emailAdd.wiring.test.ts (Task 6 fix round 1):
// the add-e-mail card (release 18, «مؤجل») sits beside this field and must
// leave it exactly as Task 5 made it — read-only, never the placeholder.
test("ProfileTab: the add-e-mail card leaves the read-only e-mail field as Task 5 made it", () => {
  const s = read("app/settings/components/tabs/ProfileTab.tsx");
  assert.match(s, /const shownVal = field\.key === "email" \? realEmailOrNull\(val\) \?\? "" : val;/);
  assert.match(s, /noEmail \? NO_EMAIL_LABEL_AR/);
});

// ── admin › users list (API) ────────────────────────────────────────────────
test("admin/users GET: the row's e-mail goes out through realEmailOrNull", () => {
  const s = read("app/api/v1/admin/users/route.ts");
  assert.ok(importsNamed(s, "realEmailOrNull", "@/lib/auth/noEmail"), "imports realEmailOrNull");
  assert.match(s, /email:\s*realEmailOrNull\(\s*row\.email\s*\)\s*,/);
  assert.equal(/email:\s*row\.email\s*,/.test(s), false, "no raw row.email");
});

// ── admin › users search ────────────────────────────────────────────────────
test("admin search: the e-mail arm never matches a placeholder; name and mobile arms unchanged", () => {
  const s = read("lib/admin/userSearch.ts");
  assert.ok(importsNamed(s, "NO_EMAIL_DOMAIN", "../auth/noEmail.ts"), "the domain comes from noEmail.ts");

  const c = adminUserSearchClause("no-email") ?? "";
  assert.ok(c.indexOf("and(email.ilike.%no-email%,email.not.ilike.%@no-email.invalid)") > -1, c);
  // no bare e-mail arm outside the and(…)
  assert.equal(/(^|,)email\.ilike\./.test(c), false, c);
  assert.ok(c.startsWith("display_name.ilike.%no-email%,display_name_en.ilike.%no-email%,"), c);

  const uuidPart = adminUserSearchClause("3f2b1c4d") ?? "";
  assert.ok(uuidPart.indexOf("and(email.ilike.%3f2b1c4d%,email.not.ilike.%@no-email.invalid)") > -1, uuidPart);

  // a mobile still finds the account (profiles.phone)
  assert.match(adminUserSearchClause("0551234567") ?? "", /,phone\.ilike\.%551234567%$/);
});

// ── admin › user detail (API) ───────────────────────────────────────────────
test("admin/users/[id] DELETE: the auth fallback's e-mail goes into the audit row through realEmailOrNull", () => {
  const s = read("app/api/v1/admin/users/[id]/route.ts");
  assert.ok(importsNamed(s, "realEmailOrNull", "@/lib/auth/noEmail"), "imports realEmailOrNull");
  assert.ok(s.indexOf("no_profile: true") > -1, "anchor: the no-profile fallback");
  assert.match(s, /target\s*=\s*\{\s*email:\s*realEmailOrNull\(\s*authUser\.user\.email\s*\)\s*,/);
  assert.equal(/email:\s*authUser\.user\.email\s*\?\?/.test(s), false, "no raw GoTrue e-mail");
});

// ── the session's display name ──────────────────────────────────────────────
test("userSession: the name never falls back to the placeholder", () => {
  const s = read("hooks/userSession.ts");
  assert.ok(importsNamed(s, "realEmailOrNull", "../lib/auth/noEmail.ts"), "imports realEmailOrNull");
  assert.match(s, /name:\s*meta\.display_name\s*\?\?\s*meta\.full_name\s*\?\?\s*realEmailOrNull\(\s*user\.email\s*\)\s*\?\?\s*""/);
  assert.equal(/\?\?\s*user\.email\s*\?\?/.test(s), false, "no raw user.email in the chain");

  const base = { id: "00000000-0000-0000-0000-0000000000a1", app_metadata: {}, aud: "authenticated", created_at: "2026-12-14T00:00:00Z" };
  const nameOf = (email: string | undefined, meta: Record<string, unknown> = {}) =>
    mapSupabaseUser({ ...base, email, user_metadata: meta } as unknown as User, "lawyer").name;
  assert.equal(nameOf(PLACEHOLDER), "", "placeholder → the next option, as for no e-mail");
  assert.equal(nameOf(PLACEHOLDER.toUpperCase()), "", "any case");
  assert.equal(nameOf(undefined), "");
  assert.equal(nameOf("lawyer@example.test"), "lawyer@example.test", "a real address still falls back as before");
  assert.equal(nameOf(PLACEHOLDER, { display_name: "محامٍ" }), "محامٍ");
  assert.equal(nameOf(PLACEHOLDER, { full_name: "محمد" }), "محمد");
});

// ── payment metadata ────────────────────────────────────────────────────────
test("checkoutCore: metadata.user_email is realEmailOrNull(user.email)", () => {
  const s = read("lib/payments/checkoutCore.ts");
  assert.ok(importsNamed(s, "realEmailOrNull", "../auth/noEmail.ts"), "imports realEmailOrNull");
  assert.match(s, /user_email:\s*realEmailOrNull\(\s*user\.email\s*\)\s*,/);
  assert.equal(/user_email:\s*user\.email\b/.test(s), false, "no raw session e-mail");
});

// ── admin › users list (UI) ─────────────────────────────────────────────────
test("admin users list page: the e-mail line shows the label when there is no real e-mail", () => {
  const s = read("app/dashboard/admin/users/page.tsx");
  assert.ok(importsNamed(s, "realEmailOrNull", "@/lib/auth/noEmail"), "imports realEmailOrNull");
  assert.ok(importsNamed(s, "NO_EMAIL_LABEL_AR", "@/lib/auth/noEmail"), "imports NO_EMAIL_LABEL_AR");
  assert.match(s, /<span>\{realEmailOrNull\(\s*user\.email\s*\)\s*\?\?\s*NO_EMAIL_LABEL_AR\}<\/span>/);
  assert.equal(s.includes('{user.email || "—"}'), false, "no raw e-mail line");
});

// ── admin › user detail (UI) ────────────────────────────────────────────────
test("admin user detail page: the header and «البريد الإلكتروني» row show the label when there is no real e-mail", () => {
  const s = read("app/dashboard/admin/users/[id]/page.tsx");
  assert.ok(importsNamed(s, "realEmailOrNull", "@/lib/auth/noEmail"), "imports realEmailOrNull");
  assert.ok(importsNamed(s, "NO_EMAIL_LABEL_AR", "@/lib/auth/noEmail"), "imports NO_EMAIL_LABEL_AR");
  assert.match(s, /\{fullTypeLabel\} · \{realEmailOrNull\(\s*U\.email\s*\)\s*\?\?\s*NO_EMAIL_LABEL_AR\} · \{U\.id\.slice\(0,8\)\}/);
  assert.match(s, /label:\s*"البريد الإلكتروني",\s*val:\s*realEmailOrNull\(\s*U\.email\s*\)\s*\?\?\s*NO_EMAIL_LABEL_AR\s*\}/);
  assert.equal(s.includes("{fullTypeLabel} · {U.email} ·"), false, "no raw header e-mail");
  assert.equal(/val:\s*U\.email\s*\}/.test(s), false, "no raw row e-mail");
});

// ── the suspension appeal form ──────────────────────────────────────────────
test("account-suspended: the appeal form is prefilled only with a real e-mail, never the placeholder", () => {
  const s = read("app/account-suspended/page.tsx");
  assert.ok(importsNamed(s, "realEmailOrNull", "@/lib/auth/noEmail"), "imports realEmailOrNull");
  assert.ok(s.indexOf("data.session?.user") > -1, "anchor: the session read");
  assert.match(s, /const real\s*=\s*realEmailOrNull\(\s*user\.email\s*\)\s*;/);
  assert.match(s, /if\s*\(real\)\s*setEmail\(\s*\(current\)\s*=>\s*current\s*\|\|\s*real\s*\)/);
  assert.equal(/current\s*\|\|\s*user\.email/.test(s), false, "no raw session e-mail in the prefill");
});

// ── admin › test batches (found by the sweep; SQL test_batch_overview reads auth.users.email) ─
test("test-batches: the overview's account e-mails go out through realEmailOrNull", () => {
  const lib = read("lib/testBatches/testBatches.ts");
  assert.ok(importsNamed(lib, "realEmailOrNull", "../auth/noEmail.ts"), "testBatches.ts imports realEmailOrNull");
  const route = read("app/api/v1/admin/test-batches/route.ts");
  assert.ok(importsNamed(route, "overviewWithRealEmails", "@/lib/testBatches/testBatches"), "the route imports the helper");
  assert.ok(route.indexOf('service.rpc("test_batch_overview")') > -1, "anchor: the overview read");
  assert.match(route, /overview:\s*overviewWithRealEmails\(\s*overview\s*\)\s*,/);
  assert.equal(/^\s*overview,\s*$/m.test(route), false, "the raw overview is no longer returned");

  const fn = (testBatches as Record<string, unknown>).overviewWithRealEmails as ((o: unknown) => unknown) | undefined;
  assert.equal(typeof fn, "function", "overviewWithRealEmails is exported");
  const out = fn!({
    rows_by_batch: { "qa-a": 3 },
    tables: 7,
    accounts: [
      { user_id: "u1", email: PLACEHOLDER, batch: "qa-a", since: "2026-12-14" },
      { user_id: "u2", email: " tester@nzamy.test ", batch: "qa-a", since: "2026-12-14" },
      { user_id: "u3", email: null, batch: "qa-a", since: "2026-12-14" },
    ],
  }) as { accounts: Array<{ user_id: string; email: string | null; batch: string }>; rows_by_batch: unknown; tables: unknown };
  assert.deepEqual(out.accounts.map((a) => a.email), [null, "tester@nzamy.test", null]);
  assert.deepEqual(out.accounts.map((a) => a.batch), ["qa-a", "qa-a", "qa-a"], "the other fields stay");
  assert.deepEqual(out.rows_by_batch, { "qa-a": 3 });
  assert.equal(out.tables, 7);
  // anything that is not the expected shape passes through untouched
  assert.equal(fn!(null), null);
  assert.deepEqual(fn!({ accounts: "x" }), { accounts: "x" });
});

// ── listed, no edit needed: they read profiles.email (NULL for these accounts) ─
test("no-edit surfaces read profiles.email, never the session's e-mail", () => {
  const cases: Array<[string, RegExp]> = [
    ["app/ai/legal-opinion/page.tsx", /from\("profiles"\)\.select\("display_name, phone, email"\)/],
    ["hooks/useDraftState.ts", /from\("profiles"\)\.select\("display_name, phone, email"\)/],
    ["app/api/v1/branding/route.ts", /from\("profiles"\)\.select\("display_name, email, phone"\)/],
    ["app/api/v1/firm/members/route.ts", /from\("profiles"\)\s*\.select\("id, display_name, email"\)/],
    ["app/dashboard/lawyer/profile/page.tsx", /email:\s*p\?\.email\?\.trim\(\)\s*\|\|\s*""/],
  ];
  for (const [rel, anchor] of cases) {
    const s = read(rel);
    assert.match(s, anchor, `${rel}: reads the profiles row`);
    assert.equal(/\buser\??\.email\b/.test(s), false, `${rel}: never the session user's e-mail`);
  }
});
