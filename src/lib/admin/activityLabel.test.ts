/**
 * activityLabel.test.ts — owner v9 OWN15-02 (16 Dec 2026): «طبيعي» / «مشبوه»
 * from what the platform records, with the reasons, deciding nothing.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { ACTIVITY_THRESHOLDS, activitySignalsFromRow, judgeActivity, type ActivitySignals } from "./activityLabel.ts";

const NOW = Date.parse("2026-12-17T09:00:00Z");
const HOUR = 3_600_000;
const iso = (t: number) => new Date(t).toISOString();

const QUIET: ActivitySignals = {
  flagReference: null, flagRules: [], autoLocks7d: 0, autoSlow: false, loginLockedAt: null, newDevices24h: 0, deviceSwaps30d: 0,
  sessions24h: 1, addresses24h: 1, requests24h: 12, docs24h: 4, searches24h: 3, lastActivityAt: iso(NOW - HOUR), hasRecords: true,
};
const judge = (over: Partial<ActivitySignals> = {}) => judgeActivity({ ...QUIET, ...over }, NOW);

test("ordinary use is «طبيعي», with no reason", () => {
  const l = judge();
  assert.deepEqual([l.level, l.labelAr, l.reasons], ["normal", "طبيعي", []]);
});

test("each recorded signal at its threshold is «مشبوه» and says why; one below it is not", () => {
  const T = ACTIVITY_THRESHOLDS;
  const cases: Array<[string, Partial<ActivitySignals>, Partial<ActivitySignals> | null, RegExp]> = [
    ["an open review", { flagReference: "LF-12", flagRules: ["sustained", "night"] }, null, /LF-12.*وتيرة آلية متواصلة.*قراءة كثيفة ليلاً/],
    ["an automatic lock", { autoLocks7d: 1 }, { autoLocks7d: 0 }, /قفل آلي/],
    ["the automatic slow-down", { autoSlow: true }, null, /إبطاء/],
    ["sign-in locked", { loginLockedAt: iso(NOW - T.loginLockHours * HOUR + 1000) }, { loginLockedAt: iso(NOW - T.loginLockHours * HOUR - 1000) }, /كلمة مرور خاطئة.*شخص آخر/],
    ["new devices", { newDevices24h: T.newDevices24h }, { newDevices24h: T.newDevices24h - 1 }, /٣ أجهزة جديدة/],
    ["many addresses", { addresses24h: T.addresses24h }, { addresses24h: T.addresses24h - 1 }, /٦ شبكات/],
    ["device swaps", { deviceSwaps30d: T.deviceSwaps30d }, { deviceSwaps30d: T.deviceSwaps30d - 1 }, /٣ مرات/],
  ];
  for (const [name, at, below, says] of cases) {
    const l = judge(at);
    assert.equal(l.level, "suspicious", name);
    assert.equal(l.labelAr, "مشبوه", name);
    assert.equal(l.reasons.length, 1, name);
    assert.match(l.reasons[0], says, name);
    if (below) assert.equal(judge(below).level, "normal", `${name}: below the threshold`);
  }
});

test("several signals give every reason", () => {
  assert.equal(judge({ autoLocks7d: 2, newDevices24h: 4, addresses24h: 9 }).reasons.length, 3);
});

test("nothing recorded is «لا توجد بيانات كافية», and an unread account is never «طبيعي»", () => {
  const empty = judge({ hasRecords: false, sessions24h: 0, addresses24h: 0, requests24h: 0, docs24h: 0, searches24h: 0, lastActivityAt: null });
  assert.deepEqual([empty.level, empty.labelAr], ["insufficient", "لا توجد بيانات كافية"]);
  const unread = judgeActivity(null, NOW);
  assert.equal(unread.level, "unavailable");
  assert.doesNotMatch(unread.labelAr, /طبيعي|مشبوه/);
  // a signal outside «has records» (a device swap alone) is still said
  assert.equal(judge({ hasRecords: false, deviceSwaps30d: 5 }).level, "suspicious");
});

test("an unknown review rule is shown as a review, never as a raw key", () => {
  const [reason] = judge({ flagReference: "LF-1", flagRules: ["some_new_rule"] }).reasons;
  assert.doesNotMatch(reason, /some_new_rule/);
});

test("the figures behind the label are always given", () => {
  assert.match(judge().facts.join(" "), /٤ وثائق/);
});

test("a row of account_activity_signals is read strictly: anything malformed is «unavailable»", () => {
  const row = {
    user_id: "u", flag_reference: null, flag_rules: null, flag_at: null, auto_locks_7d: 0, auto_slow: false, login_locked_at: null, new_devices_24h: 3,
    device_swaps_30d: 0, sessions_24h: 1, addresses_24h: 1, requests_24h: "300", docs_24h: 45, searches_24h: 10, last_activity_at: null, has_records: true,
  };
  const s = activitySignalsFromRow(row);
  assert.equal(s?.newDevices24h, 3);
  assert.equal(s?.requests24h, 300, "a bigint may arrive as text");
  for (const bad of [null, {}, { ...row, auto_locks_7d: undefined }, { ...row, has_records: "yes" }, { ...row, addresses_24h: "many" }]) {
    assert.equal(activitySignalsFromRow(bad), null);
  }
});

// ── the wiring ──────────────────────────────────────────────────────────────

const SRC = join(import.meta.dirname, "..", "..");
const read = (p: string) => readFileSync(join(SRC, p), "utf8");

test("one read for a whole list, the same rule on both screens, and a link each way", () => {
  const server = read("lib/admin/activityLabelServer.ts");
  assert.equal((server.match(/\.rpc\(/g) ?? []).length, 1);
  assert.doesNotMatch(server, /\.map\(async|for \(const .* of .*\)\s*\{[^}]*await/, "never one query per account");
  const list = read("app/api/v1/admin/library-monitor/activity/route.ts");
  assert.equal((list.match(/readActivityLabels\(/g) ?? []).length, 1);
  assert.ok(read("app/api/v1/admin/users/[id]/activity-label/route.ts").includes("readActivityLabels("));
  const panel = read("app/dashboard/admin/security/LibraryActivityPanel.tsx");
  assert.ok(panel.includes("<ActivityBadge") && panel.includes("/dashboard/admin/users/"));
  assert.ok(read("app/dashboard/admin/users/[id]/ActivityLabelCard.tsx").includes("/dashboard/admin/security?tab=library_activity"));
});

test("the label decides nothing: no write where it is computed", () => {
  for (const p of ["lib/admin/activityLabel.ts", "lib/admin/activityLabelServer.ts", "app/api/v1/admin/users/[id]/activity-label/route.ts"]) {
    assert.doesNotMatch(read(p), /\.(insert|update|upsert|delete)\(/, p);
  }
});
