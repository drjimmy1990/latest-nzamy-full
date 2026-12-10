/**
 * billingUnread.w3.test.ts — «الفوترة والمدفوعات» (profile audit 2026-12-10,
 * C-12): a failed read of the free activations or of the plans held for the
 * licence approval says so in one line, instead of hiding its section as if
 * there were none.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/billing/billingUnread.w3.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const page = strip(readFileSync(join(import.meta.dirname, "page.tsx"), "utf8"));

test("C-12: an unread activations or held-plans list is named, not hidden", () => {
  assert.match(page, /let activationsUnavailable = false;/);
  assert.match(page, /let heldPlansUnavailable = false;/);
  // an error answer and a thrown read both mark the list unread
  assert.match(page, /if \(error \|\| !Array\.isArray\(rows\)\) activationsUnavailable = true;/);
  assert.match(page, /\} catch \{ activationsUnavailable = true; \}/);
  assert.match(page, /if \(error \|\| !Array\.isArray\(rows\)\) heldPlansUnavailable = true;/);
  assert.match(page, /\} catch \{ heldPlansUnavailable = true; \}/);
  assert.match(page, /\{activationsUnavailable && \(/);
  assert.match(page, /\{heldPlansUnavailable && \(/);
  assert.match(page, /تعذّرت قراءة التفعيلات المجانية بالأكواد الآن\./);
  assert.match(page, /تعذّرت قراءة الباقات المدفوعة بانتظار اعتماد التوثيق الآن\./);
  // the pinned reads stay on the user's own client
  assert.match(page, /supabase\.from\("coupon_redemptions"\)\.select\(FREE_ACTIVATION_COLUMNS\)/);
  assert.match(page, /supabase\.rpc\("my_licence_held_orders"\)/);
});
