/**
 * Profile audit 2026-12-10 — the lawyer client drawer:
 * A-20 «الطلبات المرتبطة» of a card linked to an account = two reads merged
 *      (the list route ANDs the filters it is given together).
 * A-47 the drawer slides in from its own side; forward arrows point left.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const src = readFileSync(join(import.meta.dirname, "ClientDrawer.tsx"), "utf8");

test("A-20: one read per key, merged by id; never both keys in one read", () => {
  assert.match(src, /reads\.push\(\{ limit: 100, lawyer_client_id: client\.id \}\)/);
  assert.match(src, /reads\.push\(\{ limit: 100, requester_user_id: client\.clientUserId \}\)/);
  assert.match(src, /Promise\.all\(reads\.map\(/);
  assert.match(src, /results\.some\(\(res\) => !res \|\| res\.degraded \|\| !Array\.isArray\(res\.data\)\)/);
  assert.ok(!/params\.lawyer_client_id = client\.id;\s*\n\s*if \(client\.clientUserId\) params\.requester_user_id/.test(src), "no single AND-ed read");
});
