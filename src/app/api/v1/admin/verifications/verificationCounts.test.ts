/**
 * verificationCounts.test.ts — the verification queue's real totals
 * (profile audit 2026-12-10, F-19). Run with:
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/api/v1/admin/verifications/verificationCounts.test.ts
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sumVerificationCounts, verificationCountsFrom, type HeadCount } from "./verificationCounts.ts";

const ok = (...n: number[]): HeadCount[] => n.map((count) => ({ count, error: null }));

test("sums each key across the three tables", () => {
  assert.deepEqual(
    sumVerificationCounts({ total: ok(70, 3, 2), pending: ok(9, 1, 0), verified: ok(60, 2, 2), rejected: ok(1, 0, 0) }),
    { total: 75, pending: 10, verified: 64, rejected: 1 },
  );
});

test("any failed or missing count makes the whole answer null, never a partial figure", () => {
  const good = { total: ok(1, 1, 1), pending: ok(0, 0, 0), verified: ok(1, 1, 1), rejected: ok(0, 0, 0) };
  assert.equal(sumVerificationCounts({ ...good, pending: [{ count: 0, error: { code: "x" } }, ...ok(0, 0)] }), null);
  assert.equal(sumVerificationCounts({ ...good, verified: [{ count: null, error: null }, ...ok(1, 1)] }), null);
  assert.equal(sumVerificationCounts({ ...good, rejected: ok(0, 0) }), null, "a table missing");
  const { total: _t, ...noTotal } = good;
  assert.equal(sumVerificationCounts(noTotal), null);
});

test("verificationCountsFrom reads only a complete, numeric counts object", () => {
  assert.deepEqual(verificationCountsFrom({ counts: { total: 3, pending: 1, verified: 2, rejected: 0 } }), {
    total: 3, pending: 1, verified: 2, rejected: 0,
  });
  assert.equal(verificationCountsFrom({ counts: null }), null);
  assert.equal(verificationCountsFrom({ counts: { total: 3, pending: 1, verified: 2 } }), null);
  assert.equal(verificationCountsFrom({ counts: { total: "3", pending: 1, verified: 2, rejected: 0 } }), null);
  assert.equal(verificationCountsFrom({ verifications: [], total: 0 }), null, "an older response has no counts");
  assert.equal(verificationCountsFrom(null), null);
});

test("the route returns head counts next to the rows and keeps `total` for older readers", () => {
  const src = readFileSync(join(import.meta.dirname, "route.ts"), "utf8");
  assert.match(src, /\{ count: "exact", head: true \}/);
  assert.match(src, /sumVerificationCounts\(/);
  assert.match(src, /NextResponse\.json\(\{ verifications: result, total: result\.length, counts \}\)/);
  const helper = src.slice(src.indexOf("async function readVerificationCounts("));
  assert.match(helper.slice(0, helper.indexOf("\n}\n")), /catch/, "a count failure never fails the queue");
});

test("the Community tab's figures come from those counts, «—» without them", () => {
  const tab = readFileSync(join(import.meta.dirname, "../../../../dashboard/admin/tabs/CommunityTab.tsx"), "utf8");
  assert.match(tab, /verificationCountsFrom\(/);
  assert.doesNotMatch(tab, /val: verifications\.length/);
  assert.doesNotMatch(tab, /verifications\.filter\(\(v\) => v\.status === "pending"\)\.length/);
  assert.match(tab, /counts\?\.pending/);
});

test("approve / reject only for a role that may decide verifications (F-09)", () => {
  const tab = readFileSync(join(import.meta.dirname, "../../../../dashboard/admin/tabs/CommunityTab.tsx"), "utf8");
  assert.match(tab, /const canDecide = staffMaySee\(staffAccess, "verifications\.decide"\);/);
  assert.match(tab, /\{canDecide && e\.status === "pending" && \(/);
});
