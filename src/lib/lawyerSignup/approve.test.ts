/**
 * approve.test.ts — the instant approval does what the admin approval does
 * for a lawyer (source contract: both files import next/server or Supabase,
 * so node --test cannot execute them).
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/lawyerSignup/approve.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const approve = readFileSync(join(import.meta.dirname, "approve.ts"), "utf8");
const adminRoute = readFileSync(
  join(import.meta.dirname, "../../app/api/v1/admin/verifications/[id]/route.ts"),
  "utf8",
);

test("the notification texts are the admin route's", () => {
  const title = /APPROVED_TITLE = "([^"]+)"/.exec(approve)?.[1];
  const body = /APPROVED_BODY = "([^"]+)"/.exec(approve)?.[1];
  assert.ok(title && body);
  assert.ok(adminRoute.includes(`"${title}"`), "the admin route's approve title changed — keep both in step");
  assert.ok(adminRoute.includes(`"${body}"`), "the admin route's approve body changed — keep both in step");
});

test("the same lawyer_profiles update, only from pending", () => {
  assert.match(approve, /\.from\("lawyer_profiles"\)\s*\.update\(\{ verification_status: "verified", updated_at: new Date\(\)\.toISOString\(\) \}\)/);
  assert.match(approve, /\.eq\("verification_status", "pending"\)/);
  assert.match(adminRoute, /\.from\("lawyer_profiles"\)\s*\.update\(\{\s*verification_status: newStatus,\s*updated_at: new Date\(\)\.toISOString\(\),?\s*\}\)/);
});

test("R6 (23505) is a hold, never an error", () => {
  assert.match(approve, /error\?\.code === "23505"\) return "claimed"/);
});

test("the same n8n event, and no admin audit row", () => {
  assert.match(approve, /dispatchVerificationToN8n\(\{[\s\S]*status: "verified"/);
  const code = approve.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.ok(!code.includes("logAdminAction"));
  assert.ok(!code.includes("admin_audit_events"));
});

test("profiles.verified_at is stamped as the admin approval stamps it, only once the row moved to verified", () => {
  // 2026-12-12: two lawyers approved instantly kept profiles.verified_at empty,
  // so the admin users list showed them «pending» while their tools were open
  // (_verify «lawyer_verified_at_sync» turned f). The admin route stamps it.
  assert.match(adminRoute, /if \(newStatus === "verified"\) await stampProfileVerifiedAt\(adminClient, userId\);/);
  assert.match(approve, /import \{ stampProfileVerifiedAt \} from "@\/lib\/auth\/profileVerifiedStamp";/);
  const code = approve.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const moved = code.indexOf('if (!data) return "not_pending";');
  const stamp = code.indexOf("await stampProfileVerifiedAt(svc, userId);");
  assert.ok(moved > 0 && stamp > moved, "the stamp runs only after the update moved a pending row");
  assert.ok(stamp < code.indexOf("recordNotification("), "stamped before the notification, as one approval");
});
