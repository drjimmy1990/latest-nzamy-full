/**
 * emailAddress.test.ts — isPlainEmail, the one address check every sender
 * runs (sendEmail never throws: an unusable address comes back "failed").
 * Release 18, Task 1: the no-email placeholder (`<uuid>@no-email.invalid`,
 * src/lib/auth/noEmail.ts) is never a usable address, so no sender — the
 * lockout mail, the password-changed notice, the staff MFA mail, any
 * reminder — ever addresses it.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { isPlainEmail } from "./emailAddress.ts";
import { sendEmail } from "./sendEmail.ts";

test("isPlainEmail: one plain address still passes", () => {
  assert.equal(isPlainEmail("a@b.sa"), true);
  assert.equal(isPlainEmail("a.b+c@sub.example.sa"), true);
});

test("isPlainEmail: lists, display names, spaces and non-strings still fail", () => {
  assert.equal(isPlainEmail("a b@example.sa"), false);
  assert.equal(isPlainEmail("a@b.sa, c@d.sa"), false);
  assert.equal(isPlainEmail("Name <a@b.sa>"), false);
  assert.equal(isPlainEmail(""), false);
  assert.equal(isPlainEmail(null), false);
  assert.equal(isPlainEmail(42), false);
});

test("isPlainEmail: the no-email placeholder is never a usable address", () => {
  assert.equal(isPlainEmail("6f1c2a9e-1b2c-4d3e-9f00-aa11bb22cc33@no-email.invalid"), false);
  assert.equal(isPlainEmail("A@NO-EMAIL.INVALID"), false);
  assert.equal(isPlainEmail("a@No-Email.Invalid"), false);
});

test("isPlainEmail: only the exact placeholder domain is refused", () => {
  assert.equal(isPlainEmail("a@no-email.invalid.com"), true);
  assert.equal(isPlainEmail("a@x-no-email.invalid"), true);
});

test("sendEmail skips the placeholder: 'failed', never a throw, no request, no sink check", async () => {
  const env = { RESEND_API_KEY: "re_test_key", EMAIL_FROM: "noreply@example.test" };
  const orig = console.error;
  console.error = () => {};
  try {
    for (const to of ["6f1c2a9e-1b2c-4d3e-9f00-aa11bb22cc33@no-email.invalid", " A@NO-EMAIL.INVALID "]) {
      let requests = 0;
      let sinkAsked = false;
      const fetchImpl = (async () => { requests += 1; return new Response("{}", { status: 200 }); }) as typeof fetch;
      const result = await sendEmail(
        { to, subject: "s", text: "t" },
        { env, fetchImpl, sinkCheck: async () => { sinkAsked = true; return { sink: false }; } },
      );
      assert.equal(result, "failed", to);
      assert.equal(requests, 0, to);
      assert.equal(sinkAsked, false, to);
    }
  } finally {
    console.error = orig;
  }
});
