/**
 * pricing.whatsappAssistant.test.ts — owner replies of 1 Dec 2026 §٧ «س٣٤»
 * (batch l23 reviews): the WhatsApp assistant's prices are recorded — an
 * account question 1 point, a legal question 5 points (the quick-answer price
 * everywhere) — and, since the assistant is NOT built, nothing uses or shows
 * them yet.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/constants/pricing/pricing.whatsappAssistant.test.ts
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { WHATSAPP_ASSISTANT_POINTS } from "./pricing.whatsappAssistant.ts";
import { AI_TOOLS } from "../../lib/ai/tools.ts";

test("owner س٣٤: account question = 1 point, legal question = 5 points, frozen", () => {
  assert.deepEqual({ ...WHATSAPP_ASSISTANT_POINTS }, { accountQuery: 1, legalQuestion: 5 });
  assert.ok(Object.isFrozen(WHATSAPP_ASSISTANT_POINTS));
});

test("a legal question costs what quick-answer costs everywhere else", () => {
  assert.equal(WHATSAPP_ASSISTANT_POINTS.legalQuestion, AI_TOOLS["quick-answer"].price({}, { pages: null }));
});

test("the assistant is not built: no WhatsApp tool among the AI tools (the price is recorded, not used)", () => {
  assert.deepEqual(Object.keys(AI_TOOLS).filter((id) => /whatsapp/i.test(id)), []);
});
