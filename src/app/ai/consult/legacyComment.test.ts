/**
 * legacyComment.test.ts — l28 Track M fix round 1, finding M10.
 *
 * /ai/consult's comment said the proxy sends every account but the lawyer, the
 * firm and the admin to /ai/quick-answer. Since l28 item A, legacyConsultTarget
 * sends every account and the visitor to /ai/assistant directly (no hop through
 * the 308 of the old quick-answer address). The comments that describe that
 * redirect say so, and say the admin opens the chat too (M7).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/ai/consult/legacyComment.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { legacyConsultTarget } from "../../../constants/navigation.deadRoutes.ts";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8").replace(/\r\n/g, "\n");

test("M10: the code sends everyone to /ai/assistant", () => {
  for (const t of ["lawyer", "firm", "admin", "individual", "corporate", "micro", null]) assert.equal(legacyConsultTarget(t), "/ai/assistant", String(t));
});

test("M10: /ai/consult's comment says what the code does", () => {
  const page = read("src/app/ai/consult/page.tsx");
  const doc = page.slice(0, page.indexOf("*/")).replace(/\n \* ?/g, " ");
  assert.equal(doc.includes("/ai/quick-answer"), false, "no account is sent to the old quick-answer address");
  assert.ok(doc.includes("every account and the visitor → /ai/assistant"), doc);
  assert.ok(doc.includes("lawyer, the law firm and the admin"), "who opens the chat");
});

test("M10 + M7: legacyConsultTarget's comment names the admin among the chat accounts", () => {
  const routes = read("src/constants/navigation.deadRoutes.ts");
  const doc = routes.slice(routes.lastIndexOf("/**", routes.indexOf("export function legacyConsultTarget")), routes.indexOf("export function legacyConsultTarget")).replace(/\n \* ?/g, " ");
  assert.ok(doc.includes("opens the chat for the lawyer, the firm and the admin"), doc);
});
