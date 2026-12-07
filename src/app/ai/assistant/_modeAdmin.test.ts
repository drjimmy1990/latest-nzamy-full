/**
 * _modeAdmin.test.ts — l28 Track M fix round 1, finding M7.
 *
 * «المستشار القانوني الذكي» opens in chat for the lawyer and the firm. The admin
 * runs every lawyer tool (canRunAdvisorChat), so he opens in chat too, not in
 * the quick question; every other account (and a visitor) keeps the quick one.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/ai/assistant/_modeAdmin.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { advisorModeFor, canRunAdvisorChat } from "./_mode.ts";

test("M7: the admin opens in chat, like the lawyer and the firm", () => {
  assert.equal(advisorModeFor(null, "admin"), "chat");
  assert.equal(advisorModeFor("", "admin"), "chat");
  assert.equal(advisorModeFor("quick", "admin"), "quick", "?mode=quick still decides");
});

test("M7: the default is chat exactly for the accounts that may run the chat", () => {
  for (const t of ["lawyer", "firm", "admin", "individual", "corporate", "micro", "government", "ngo", "provider", null, undefined, ""]) {
    assert.equal(advisorModeFor(null, t), canRunAdvisorChat(t) ? "chat" : "quick", String(t));
  }
});
