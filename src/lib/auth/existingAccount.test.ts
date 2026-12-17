import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isExistingAccountError, inviteeMetadata } from "./existingAccount.ts";

test("GoTrue's own refusal of a registered e-mail is recognised by its code", () => {
  assert.equal(
    isExistingAccountError({
      code: "email_exists",
      message: "A user with this email address has already been registered",
    }),
    true,
  );
  assert.equal(isExistingAccountError({ code: "user_already_exists", message: "User already registered" }), true);
});

test("without a code, every wording GoTrue has used is recognised", () => {
  for (const message of [
    "A user with this email address has already been registered",
    "User already registered",
    "Email address already exists",
  ]) {
    assert.equal(isExistingAccountError({ message }), true, message);
  }
});

test("any other refusal is not an existing account", () => {
  // «does not exist» is the opposite answer: the old .includes("exists") would not have matched it,
  // and a loose /exist/ must not either.
  for (const error of [
    { code: "phone_exists", message: "Phone number already registered by another user" },
    { code: "weak_password", message: "Password is too short" },
    { message: "Database error: relation does not exist" },
    { message: "" },
    {},
    null,
    undefined,
  ]) {
    assert.equal(isExistingAccountError(error), false, JSON.stringify(error));
  }
});

test("inviting an existing account keeps what its profile already held", () => {
  const next = inviteeMetadata(
    { pref: "kept", role: "old", access_list: ["x"] },
    { role: "مسؤول", department: "الإدارة" },
  );
  assert.equal(next.pref, "kept");
  assert.equal(next.role, "مسؤول");
  assert.equal(next.department, "الإدارة");
  assert.equal(next.status, "invited");
  assert.deepEqual(next.access_list, []);
});

test("a new account, or unreadable metadata, starts from the invite's own fields", () => {
  for (const before of [null, undefined, "x", ["a"]]) {
    assert.deepEqual(inviteeMetadata(before, { role: "r", department: "d" }), {
      role: "r",
      department: "d",
      status: "invited",
      description: "",
      access_list: [],
      tabs_list: [],
    });
  }
});

test("the invite route uses both and looks the account up by the address GoTrue stores (lower case)", () => {
  const src = readFileSync(new URL("../../app/api/v1/admin/teams/route.ts", import.meta.url), "utf8");
  assert.match(src, /isExistingAccountError\(authError\)/);
  assert.match(src, /inviteeMetadata\(/);
  assert.match(src, /\.trim\(\)\.toLowerCase\(\)/);
  assert.doesNotMatch(src, /includes\("already registered"\)/);
});
