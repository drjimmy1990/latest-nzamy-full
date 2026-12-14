/**
 * signupOptions.test.ts — L-36 / QA13-01 (release 18): GET
 * /api/v1/auth/signup-options → { lawyerEmailOptional }. True only while the
 * WhatsApp sign-up switch (platform_settings signup_phone_otp) is on; any
 * failure answers false. The browser opens the option on a literal true only.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/auth/signupOptions.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";

import { SIGNUP_OPTIONS_API, lawyerEmailOptionalFrom, readSignupOptions } from "./signupOptions.ts";

test("the route path", () => {
  assert.equal(SIGNUP_OPTIONS_API, "/api/v1/auth/signup-options");
});

test("on only while the switch is on", async () => {
  assert.deepEqual(await readSignupOptions(async () => ({ enabled: true, enabledAt: "2026-11-24T00:00:00Z" })), { lawyerEmailOptional: true });
  assert.deepEqual(await readSignupOptions(async () => ({ enabled: true, enabledAt: null })), { lawyerEmailOptional: true }, "the database guard reads enabled only");
  assert.deepEqual(await readSignupOptions(async () => ({ enabled: false, enabledAt: null })), { lawyerEmailOptional: false });
});

test("any failure answers false", async () => {
  assert.deepEqual(await readSignupOptions(async () => { throw new Error("down"); }), { lawyerEmailOptional: false });
  assert.deepEqual(await readSignupOptions(() => { throw new Error("sync throw"); }), { lawyerEmailOptional: false });
  assert.deepEqual(await readSignupOptions(() => Promise.reject(new Error("rejected"))), { lawyerEmailOptional: false });
  for (const bad of [null, undefined, {}, { enabled: "true" }, { enabled: 1 }, "on"]) {
    assert.deepEqual(await readSignupOptions(async () => bad as never), { lawyerEmailOptional: false }, JSON.stringify(bad));
  }
});

test("the browser's reading of the answer: only a literal true opens the option", () => {
  assert.equal(lawyerEmailOptionalFrom({ lawyerEmailOptional: true }), true);
  for (const body of [{ lawyerEmailOptional: false }, { lawyerEmailOptional: "true" }, { lawyerEmailOptional: 1 }, {}, null, undefined, "x", [true]]) {
    assert.equal(lawyerEmailOptionalFrom(body), false, JSON.stringify(body));
  }
});
