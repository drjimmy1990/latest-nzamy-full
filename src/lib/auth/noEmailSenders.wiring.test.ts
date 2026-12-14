/**
 * noEmailSenders.wiring.test.ts — release 18 (optional lawyer e-mail), final
 * review finding 2: the senders that read the account's GoTrue e-mail
 * (auth.admin.getUserById) read it through realEmailOrNull BEFORE the sender,
 * so an e-mail-less lawyer (GoTrue e-mail = the no-email placeholder) takes
 * each file's existing no-address branch — quietly — instead of reaching
 * sendEmail, which refuses the placeholder but logs console.error and records
 * `failed`.
 *
 *   - src/lib/accountSuspension/suspensionMail.ts      → "no_address"
 *   - src/app/api/v1/cron/founder-renewal-notice/route.ts → email_status "no_address"
 *   - src/app/api/v1/cron/founder-storage/route.ts      → no e-mail (the in-app notice stays)
 *
 * The files import `@/` aliases, so they are read as text (CRLF and comments
 * stripped); realEmailOrNull itself is driven for real.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/auth/noEmailSenders.wiring.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { noEmailAddress, realEmailOrNull } from "./noEmail.ts";

const SRC = join(import.meta.dirname, "..", "..");

function stripComments(source: string): string {
  return source
    .replace(/\r\n/g, "\n")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
}
const read = (rel: string) => stripComments(readFileSync(join(SRC, rel), "utf8"));

function importsNamed(source: string, name: string, from: string): boolean {
  const esc = from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*"${esc}"`).test(source);
}

test("realEmailOrNull: the placeholder is no address; a real one comes back", () => {
  assert.equal(realEmailOrNull(noEmailAddress("3f2b1c4d-1111-4222-8333-444455556666")), null);
  assert.equal(realEmailOrNull(null), null);
  assert.equal(realEmailOrNull(" lawyer.one@example.test "), "lawyer.one@example.test");
});

test("suspensionMail: the GoTrue e-mail goes through realEmailOrNull before the sender; none → no_address", () => {
  const s = read("lib/accountSuspension/suspensionMail.ts");
  assert.ok(importsNamed(s, "realEmailOrNull", "@/lib/auth/noEmail"), "imports realEmailOrNull");
  assert.match(s, /const to = realEmailOrNull\(data\?\.user\?\.email\);\s*if \(!to\) return "no_address";/);
  assert.doesNotMatch(s, /\.email \?\? null/, "the raw GoTrue e-mail is never the recipient");
  assert.ok(s.indexOf("realEmailOrNull(") < s.indexOf("sendEmail("), "checked before the sender is called");
});

test("cron/founder-renewal-notice: realEmailOrNull before the sender; none keeps email_status no_address", () => {
  const s = read("app/api/v1/cron/founder-renewal-notice/route.ts");
  assert.ok(importsNamed(s, "realEmailOrNull", "@/lib/auth/noEmail"), "imports realEmailOrNull");
  assert.match(s, /let emailStatus: string = "no_address";/);
  assert.match(s, /const to = realEmailOrNull\(auth\?\.user\?\.email\);\s*if \(to\) \{/);
  assert.doesNotMatch(s, /\.email \?\? null/, "the raw GoTrue e-mail is never the recipient");
  assert.ok(s.indexOf("realEmailOrNull(") < s.indexOf("sendEmail("), "checked before the sender is called");
});

test("cron/founder-storage: realEmailOrNull before the sender; none sends nothing (the in-app notice stays)", () => {
  const s = read("app/api/v1/cron/founder-storage/route.ts");
  assert.ok(importsNamed(s, "realEmailOrNull", "@/lib/auth/noEmail"), "imports realEmailOrNull");
  assert.match(s, /const to = realEmailOrNull\(auth\?\.user\?\.email\);\s*if \(to\) \{/);
  assert.doesNotMatch(s, /\.email \?\? null/, "the raw GoTrue e-mail is never the recipient");
  assert.ok(s.indexOf("recordNotification(") < s.indexOf("realEmailOrNull("), "the in-app notice is recorded first");
  assert.ok(s.indexOf("realEmailOrNull(") < s.indexOf("sendEmail("), "checked before the sender is called");
});
