/**
 * emailAdd.wiring.test.ts — release 18, Task 6 (an e-mail-less lawyer adds an
 * e-mail later). emailAdd.test.ts drives the flow itself with fakes; this file
 * pins that the real pieces are wired to it:
 *
 *   - the two routes are thin: a signed-in session (requireApiUser through
 *     the gate), the GoTrue e-mail of the SESSION (never the body, never
 *     profiles), then startEmailAdd / verifyEmailAdd with the server deps —
 *     no GoTrue update and no profiles write of their own;
 *   - the server deps call the three SQL functions, mail through sendEmail
 *     (not the sign-up adapter, whose text points to the licence page) with
 *     the test-account sink ids, gate on emailConfigured, read the pepper
 *     from the environment, and update GoTrue with { email, email_confirm:
 *     true } and profiles.email in their own two functions;
 *   - the settings card «أضف بريدك الإلكتروني» shows only for an e-mail-less
 *     account (the Task 5 condition) in Supabase mode, posts to the two
 *     routes, refreshes the session after success, and sets the e-mail as
 *     both the shown and the loaded value.
 *
 * Source files are read as text: CRLF and comments stripped, every anchor
 * asserted present before anything else is checked.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { isPhoneGatedApiPath } from "../phoneOtp/phoneOtpRules.ts";

const SRC = join(import.meta.dirname, "..", "..");

/** Block comments, JSX comments and whole-line `//` comments out. */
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
const squash = (s: string) => s.replace(/\s+/g, " ");

/** `import { …name… } from "<from>"` — named import, any order, any spacing. */
function importsNamed(source: string, name: string, from: string): boolean {
  const esc = from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`import\\s*(?:type\\s*)?\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*"${esc}"`).test(source);
}

// ── the routes ──────────────────────────────────────────────────────────────
for (const [step, fn, field] of [
  ["start", "startEmailAdd", "email"],
  ["verify", "verifyEmailAdd", "code"],
] as const) {
  test(`route ${step}: thin — session gate, the session's GoTrue e-mail, ${fn} with the server deps`, () => {
    const s = squash(read(`app/api/v1/account/email/${step}/route.ts`));
    assert.ok(importsNamed(s, fn, "@/lib/account/emailAdd"), `imports ${fn}`);
    assert.ok(importsNamed(s, "serverEmailAddDeps", "@/lib/account/emailAddServer"), "imports serverEmailAddDeps");
    assert.ok(importsNamed(s, "accountEmailGate", "@/lib/account/emailAddServer"), "imports accountEmailGate");
    assert.match(s, /export const dynamic = "force-dynamic"/);
    assert.match(s, /export async function POST\(/);
    assert.doesNotMatch(s, /export async function (GET|PUT|PATCH|DELETE)\(/);

    assert.match(s, new RegExp(`await accountEmailGate\\(request, "${step}"`), "the gate runs first");
    // the account is the session's: id and GoTrue e-mail of gate.user
    assert.match(
      s,
      new RegExp(`${fn}\\(serverEmailAddDeps\\(gate\\.svc\\), \\{ id: gate\\.user\\.id, email: gate\\.user\\.email \\}, body\\.${field}\\)`),
      `${fn}(deps, session account, body.${field})`,
    );
    assert.match(s, /NextResponse\.json\(\w+\.body, \{ status: \w+\.status/);
    // nothing of its own
    assert.doesNotMatch(s, /updateUserById|\.from\("profiles"\)|\.rpc\(|sendEmail/);
  });
}

// ── the server deps ─────────────────────────────────────────────────────────
test("emailAddServer: a signed-in session only, rate-limited, then the service client", () => {
  const s = squash(read("lib/account/emailAddServer.ts"));
  assert.ok(importsNamed(s, "requireApiUser", "@/lib/auth/apiAuth"), "imports requireApiUser");
  assert.ok(importsNamed(s, "rateLimit", "@/lib/rateLimit"), "imports rateLimit");
  assert.match(s, /await requireApiUser\(supabase/);
  assert.match(s, /createServiceClient\(\)/);
  const gate = s.indexOf("await requireApiUser(");
  const svc = s.indexOf("await createServiceClient()");
  assert.ok(gate > 0 && svc > gate, "the session check comes before the service client");
});

test("emailAddServer: the three SQL functions with their exact arguments", () => {
  const s = squash(read("lib/account/emailAddServer.ts"));
  assert.match(s, /\.rpc\("email_add_issue", \{ p_user: userId, p_email: email, p_code_hash: codeHash \}\)/);
  assert.match(s, /\.rpc\("email_add_verify", \{ p_user: userId, p_code_hash: codeHash \}\)/);
  assert.match(s, /\.rpc\("email_add_taken", \{ p_email: email \}\)/);
});

test("emailAddServer: GoTrue gets { email, email_confirm: true }; profiles.email is its own write", () => {
  const s = squash(read("lib/account/emailAddServer.ts"));
  assert.match(s, /\.auth\.admin\.updateUserById\(userId, \{ email, email_confirm: true \}\)/);
  assert.match(s, /\.from\("profiles"\)\.update\(\{ email \}\)\.eq\("id", userId\)/);
  // one place each
  assert.equal(s.match(/updateUserById\(/g)?.length, 1);
  assert.equal(s.match(/\.from\("profiles"\)\.update\(/g)?.length, 1);
});

test("emailAddServer (fix round 1): reads the user's OWN GoTrue row and OWN profile e-mail, by id", () => {
  const s = squash(read("lib/account/emailAddServer.ts"));
  // I1: after a failed update — did it land on our row?
  assert.match(s, /loginEmailOf: async \(userId\) => \{ const \{ data, error \} = await svc\.auth\.admin\.getUserById\(userId\);/);
  // I2: the self-repair reads profiles.email of this user only
  assert.match(s, /profileEmailOf: async \(userId\) => \{ const \{ data, error \} = await svc\.from\("profiles"\)\.select\("email"\)\.eq\("id", userId\)\.maybeSingle\(\);/);
  assert.equal(s.match(/getUserById\(/g)?.length, 1);
  assert.equal(s.match(/\.from\("profiles"\)/g)?.length, 2, "one read, one write");
});

test("emailAddServer: mails through sendEmail with the sink ids; gated on emailConfigured; pepper from env; never the sign-up adapter", () => {
  const s = squash(read("lib/account/emailAddServer.ts"));
  assert.ok(importsNamed(s, "sendEmail", "@/lib/email/sendEmail"), "imports sendEmail");
  assert.ok(importsNamed(s, "emailConfigured", "@/lib/email/emailConfig"), "imports emailConfigured");
  assert.match(s, /sendEmail\(\{ to, subject, text, tag, userIds: \[userId\] \}, \{ env: process\.env \}\)/);
  assert.match(s, /emailReady: \(\) => emailConfigured\(process\.env\)/);
  assert.match(s, /pepperRaw: process\.env\.LAWYER_OTP_PEPPER/);
  assert.doesNotMatch(s, /resendEmailAdapter|lawyerSignup\/channels/);
  // no address or code in a log line
  for (const line of s.match(/console\.(error|warn|log)\([^)]*\)/g) ?? []) {
    assert.doesNotMatch(line, /\b(email|code|to)\b(?!_)/, line);
  }
});

// ── the settings card ───────────────────────────────────────────────────────
test("ProfileTab: the card «أضف بريدك الإلكتروني» shows only for an e-mail-less account in Supabase mode", () => {
  const s = squash(read("app/settings/components/tabs/ProfileTab.tsx"));
  assert.ok(importsNamed(s, "ADD_EMAIL_TITLE_AR", "@/lib/account/emailAddCopy"), "imports the title");
  assert.ok(importsNamed(s, "ADD_EMAIL_BODY_AR", "@/lib/account/emailAddCopy"), "imports the body");
  // a client component: never the flow module (node:crypto through the OTP helpers) or the server half
  assert.doesNotMatch(s, /from "@\/lib\/account\/emailAdd(Server)?"/);
  assert.match(s, /\{ADD_EMAIL_TITLE_AR\}/);
  assert.match(s, /\{ADD_EMAIL_BODY_AR\}/);

  const cond = s.match(/const showAddEmail = ([^;]+);/);
  assert.ok(cond, "const showAddEmail = …;");
  for (const part of ["isSupabaseMode", "ready", "isLoggedIn", "!loadFailed", "realEmailOrNull(formValues.email"]) {
    assert.ok(cond[1].includes(part), `showAddEmail needs ${part}`);
  }
  assert.match(cond[1], /realEmailOrNull\(formValues\.email[^)]*\) === null/);

  // rendered only under that condition (or once it has just been added)
  const renders = s.match(/<AddEmailCard\b/g) ?? [];
  assert.equal(renders.length, 1, "one <AddEmailCard>");
  assert.match(s, /\{\(showAddEmail \|\| addedEmail\) && \(?\s*<AddEmailCard onAdded=\{handleEmailAdded\} \/>/);
});

test("ProfileTab: the card posts to the two routes, refreshes the session, and sets the shown AND loaded e-mail", () => {
  const s = squash(read("app/settings/components/tabs/ProfileTab.tsx"));
  assert.ok(importsNamed(s, "createClient", "@/lib/supabase/client"), "imports createClient");
  assert.ok(importsNamed(s, "refreshUserSession", "@/hooks/useUser"), "imports refreshUserSession");

  // one ending for both routes: refreshSession → refreshUserSession → «done» → onAdded
  const finish = s.match(/const finish = async \(email: string\) => \{(.*?)\};/);
  assert.ok(finish, "const finish = async (email: string) => { … };");
  const f = finish[1];
  const at = ["createClient().auth.refreshSession()", "refreshUserSession()", 'setStep("done")', "onAdded(email)"].map((x) => f.indexOf(x));
  assert.ok(at.every((i, k) => i >= 0 && (k === 0 || i > at[k - 1])), `finish order: ${at.join(",")}`);

  // verify → finish
  assert.match(s, /apiMutate<[^>]*>\("\/api\/v1\/account\/email\/verify", "POST", \{ code \}\); await finish\(/);
  // fix round 1 (I2): a start answer that carries the e-mail (the server repaired profiles.email) is «done» too
  assert.match(
    s,
    /const res = await apiMutate<[^>]*>\("\/api\/v1\/account\/email\/start", "POST", \{ email: typed \}\); if \(typeof res\?\.email === "string" && res\.email\) \{ await finish\(res\.email\); return; \}/,
  );

  const handler = s.match(/const handleEmailAdded = \(email: string\) => \{(.*?)\};/);
  assert.ok(handler, "const handleEmailAdded = (email: string) => { … };");
  assert.match(handler[1], /setFormValues\(\(prev\) => \(\{ \.\.\.prev, email \}\)\)/);
  assert.match(handler[1], /setLoadedValues\(\(prev\) => \(\{ \.\.\.prev, email \}\)\)/);
  assert.match(handler[1], /setAddedEmail\(email\)/);
});

// ── the phone gate ──────────────────────────────────────────────────────────
test("both routes exist and are held by the phone gate: only an account with a confirmed mobile reaches them", () => {
  for (const path of ["/api/v1/account/email/start", "/api/v1/account/email/verify"]) {
    assert.ok(existsSync(join(SRC, "app", ...path.replace(/^\/api/, "api").split("/"), "route.ts")), `${path}/route.ts exists`);
    assert.equal(isPhoneGatedApiPath(path), true, path);
  }
});
