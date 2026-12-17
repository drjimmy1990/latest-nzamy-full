/**
 * suspendedContact.test.ts — owner v9, 16 Dec 2026 (decisions 15–17):
 *   - the answer to an appeal names WhatsApp and the e-mail, and no longer
 *     promises a reply to an e-mail the account may not have;
 *   - the sign-in page always carries a small «حسابك موقوف؟» link;
 *   - the e-mail shown to users is info@nezamy.sa (support@ does not exist yet).
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/auth/suspendedContact.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { APPEAL_AR, APPEAL_FOLLOW_UP_AR, CONTACT_EMAIL, suspensionEmailAr } from "./suspensionTerms.ts";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel: string) => readFileSync(path.join(SRC, rel), "utf8").replace(/\r\n/g, "\n");

test("decision 16: the answer to an appeal says how to reach us, on WhatsApp or by e-mail", () => {
  assert.equal(CONTACT_EMAIL, "info@nezamy.sa");
  assert.equal(APPEAL_FOLLOW_UP_AR, "وللمتابعة تواصل معنا عبر الواتساب أو على البريد info@nezamy.sa.");
  assert.equal(
    APPEAL_AR.received,
    "وصلنا اعتراضك. إن كان البريد أو الجوال لحساب موقوف فستراجعه الإدارة. وللمتابعة تواصل معنا عبر الواتساب أو على البريد info@nezamy.sa.",
  );
  const mail = suspensionEmailAr({ reason: "سبب", endsAt: "2026-12-20T10:00:00Z" });
  assert.ok(mail.paragraphs.at(-1)!.endsWith(`وستراجعه الإدارة. ${APPEAL_FOLLOW_UP_AR}`));
  for (const text of [APPEAL_AR.received, ...mail.paragraphs]) assert.doesNotMatch(text, /تردّ عليك/);
});

test("decision 16: the suspended page prints the same sentence and both ways as links", () => {
  const page = read("app/account-suspended/page.tsx");
  assert.match(page, /فاكتب اعتراضك وستراجعه الإدارة\. \{APPEAL_FOLLOW_UP_AR\}/);
  assert.match(page, /href=\{buildWhatsAppHref\(/);
  assert.match(page, /href=\{`mailto:\$\{CONTACT_EMAIL\}`\}/);
  assert.doesNotMatch(page, /تردّ عليك على بريد حسابك/);
});

test("decision 17: the sign-in page always offers «حسابك موقوف؟»", () => {
  const login = read("app/login/page.tsx");
  assert.match(login, /suspended: "حسابك موقوف؟"/);
  assert.match(login, /suspended: "Account suspended\?"/);
  // Outside the error block, so a suspended lawyer with no e-mail finds it without a failed sign-in.
  assert.match(login, /<a\n\s+href="\/account-suspended"\n\s+className="[^"]*"\n\s+>\n\s+\{txt\.suspended\}\n\s+<\/a>/);
});

test("decision 17: support@nezamy.sa is shown nowhere", () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(tsx?|json|md|txt)$/.test(name) && !/\.test\.tsx?$/.test(name)) files.push(full);
    }
  };
  walk(path.join(SRC, "app"));
  walk(path.join(SRC, "components"));
  walk(path.join(SRC, "constants"));
  walk(path.join(SRC, "lib"));
  assert.ok(files.length > 500, "the walk broke");
  for (const f of files) assert.ok(!readFileSync(f, "utf8").includes("support@nezamy.sa"), path.relative(SRC, f));
});
