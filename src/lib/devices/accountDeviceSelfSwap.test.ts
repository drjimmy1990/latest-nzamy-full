/**
 * accountDeviceSelfSwap.test.ts — batch l20, L20-05 (owner ٢٥٣): the
 * self-service device removal (1 per 30 days, at most 2 per 90 days), the
 * idle release at 60 days, the test accounts (the public switch stays off) —
 * the pure half, the gate's I/O with a fake PostgREST, and the migration's
 * source contract. The database half is supabase/tests/rls/l20_device_self_swap.test.sql.
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/devices/accountDeviceSelfSwap.test.ts
 */
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  ACCOUNT_DEVICE_CALLER_UNREGISTERED_AR,
  ACCOUNT_DEVICE_LIMIT_AR,
  ACCOUNT_DEVICE_SELF_SWAP_RULE_AR,
  DEVICE_IDLE_DAYS,
  DEVICE_SELF_SWAP_EVERY_DAYS,
  DEVICE_SELF_SWAP_MAX,
  DEVICE_SELF_SWAP_WINDOW_DAYS,
  accountLimitAppliesTo,
  accountSwitchStateFrom,
  deviceSwapWindowAr,
  isIdleDevice,
  parseSelfRemoveRow,
  selfRemoveAnswer,
  selfSwapStateFrom,
} from "./accountDevice.ts";
import {
  __resetAccountDeviceGateForTests,
  accountDeviceOutcome,
  loadAccountDeviceSwitch,
  loadAccountDeviceSwitchFor,
} from "./accountDeviceGate.ts";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.example.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key";

const SRC = path.resolve(import.meta.dirname, "..", "..");
const ROOT = path.resolve(SRC, "..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

const TESTER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PUBLIC_USER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const DAY = 86_400_000;

beforeEach(() => __resetAccountDeviceGateForTests());

test("the numbers are the owner's: 1 per 30 days, 2 per 90 days, idle after 60 days — and the SQL says the same", () => {
  assert.equal(DEVICE_SELF_SWAP_EVERY_DAYS, 30);
  assert.equal(DEVICE_SELF_SWAP_MAX, 2);
  assert.equal(DEVICE_SELF_SWAP_WINDOW_DAYS, 90);
  assert.equal(DEVICE_IDLE_DAYS, 60);
  const sql = read("supabase/migrations/20261215_60_l20_device_self_swap.sql");
  assert.match(sql, /s\.removed_at > pg_catalog\.now\(\) - interval '90 days'/);
  assert.match(sql, /pg_catalog\.max\(w\.removed_at\) \+ interval '30 days'/);
  assert.match(sql, /order by w\.removed_at desc offset 1 limit 1/, "the second newest decides the 2-per-90 cap");
  assert.match(sql, /v_idle\s+constant interval := interval '60 days';/);
  assert.match(sql, /if v_next is not null or v_u30 >= 1 or v_u90 >= 2 then/);
  assert.match(ACCOUNT_DEVICE_SELF_SWAP_RULE_AR, /مرة واحدة كل ٣٠ يوماً، وبحد أقصى مرتين خلال ٩٠ يوماً/);
  assert.match(ACCOUNT_DEVICE_SELF_SWAP_RULE_AR, /لم يُستخدم منذ ٦٠ يوماً/);
});

test("idle: last use older than 60 days; an unreadable date is never idle", () => {
  const now = Date.parse("2026-12-15T09:00:00Z");
  assert.equal(isIdleDevice(new Date(now - 61 * DAY).toISOString(), now), true);
  assert.equal(isIdleDevice(new Date(now - 59 * DAY).toISOString(), now), false);
  for (const bad of [null, undefined, "", "soon", 5]) assert.equal(isIdleDevice(bad, now), false, String(bad));
});

test("the switch row: the public switch + the test accounts (a row without the list lists nobody)", () => {
  assert.deepEqual(accountSwitchStateFrom([{ account_device_limit_enabled: false, account_device_limit_test_users: [TESTER.toUpperCase(), "junk", 7] }]), {
    enabled: false,
    testUsers: [TESTER],
  });
  assert.deepEqual(accountSwitchStateFrom([{ account_device_limit_enabled: true }]), { enabled: true, testUsers: [] });
  assert.deepEqual(accountSwitchStateFrom(null), { enabled: null, testUsers: [] });
  const off = { enabled: false, testUsers: [TESTER] };
  assert.equal(accountLimitAppliesTo(off, TESTER), true);
  assert.equal(accountLimitAppliesTo(off, PUBLIC_USER), false);
  assert.equal(accountLimitAppliesTo(off, null), false);
  assert.equal(accountLimitAppliesTo({ enabled: true, testUsers: [] }, PUBLIC_USER), true);
});

test("the self-remove row and the route's answer for each status", () => {
  const row = (status: string, next: string | null = null) =>
    parseSelfRemoveRow([{ status, next_allowed_at: next, used_30: 1, used_90: 1 }]);
  assert.equal(parseSelfRemoveRow([{ status: "maybe" }]), null);
  assert.equal(parseSelfRemoveRow(null), null);
  assert.equal(selfRemoveAnswer(row("disabled")!), "fallback", "off for him: the free removal of ٤٢٧");
  assert.equal(selfRemoveAnswer(row("exempt")!), "fallback");
  assert.deepEqual(selfRemoveAnswer(row("removed", "2027-01-14T09:00:00+00:00")!), {
    status: 200, body: { revoked: 1, counted: true, nextAllowedAt: "2027-01-14T09:00:00+00:00" },
  });
  assert.deepEqual(selfRemoveAnswer(row("released_idle")!), { status: 200, body: { revoked: 1, counted: false, nextAllowedAt: null } });
  const win = selfRemoveAnswer(row("window", "2027-01-14T09:00:00+00:00")!);
  assert.ok(win !== "fallback" && win.status === 429 && win.body.code === "device_swap_window");
  assert.match(String((win as unknown as { body: { error: string } }).body.error), /تواصل مع الدعم \/ إدارة نظامي/);
  assert.match(String((win as unknown as { body: { error: string } }).body.error), /٢٠٢٧|2027/);
  const caller = selfRemoveAnswer(row("caller_unregistered")!);
  assert.deepEqual(caller, { status: 403, body: { error: ACCOUNT_DEVICE_CALLER_UNREGISTERED_AR, code: "device_swap_from_own_device" } });
  assert.equal((selfRemoveAnswer(row("not_found")!) as { status: number }).status, 404);
});

test("the allowance: allowed only with no removal in 30 days and fewer than 2 in 90", () => {
  assert.deepEqual(selfSwapStateFrom([{ used_30: 0, used_90: 0, next_allowed_at: null }]), { allowed: true, nextAllowedAt: null, used30: 0, used90: 0 });
  assert.equal(selfSwapStateFrom([{ used_30: 0, used_90: 1, next_allowed_at: null }])?.allowed, true, "day 31 after one");
  assert.equal(selfSwapStateFrom([{ used_30: 1, used_90: 1, next_allowed_at: "2027-01-01T00:00:00Z" }])?.allowed, false);
  assert.equal(selfSwapStateFrom([{ used_30: 0, used_90: 2, next_allowed_at: "2027-01-01T00:00:00Z" }])?.allowed, false, "two in 90 days");
  assert.equal(selfSwapStateFrom([{ used_30: 0, used_90: 2, next_allowed_at: null }])?.allowed, false, "the counts alone hold it too");
  assert.equal(selfSwapStateFrom([{}]), null);
  assert.doesNotMatch(deviceSwapWindowAr(null), /ابتداءً من/);
  assert.match(deviceSwapWindowAr("2027-01-14T09:00:00Z"), /ابتداءً من/);
  // the owner's ٢٣٣ sentence is kept word for word
  assert.match(ACCOUNT_DEVICE_LIMIT_AR, /^تم الوصول إلى الحد الأقصى للأجهزة المسموحة لهذا الحساب \(جوال واحد وحاسوب واحد\)\. لفتح جهاز جديد أو تبديله يُرجى التواصل مع الدعم \/ إدارة نظامي$/);
});

// ─── the gate's I/O: the test accounts ───────────────────────────────────────

function fakeFetch(row: Record<string, unknown>, gate = "pending") {
  const calls: string[] = [];
  const impl = (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    if (url.includes("/rest/v1/library_monitor_settings")) return new Response(JSON.stringify([row]), { status: 200 });
    if (url.includes("/rpc/account_device_gate")) {
      return new Response(JSON.stringify([{ status: gate, device_id: null, device_kind: "desktop" }]), { status: 200 });
    }
    return new Response("", { status: 204 });
  }) as typeof fetch;
  return { impl, calls, gateCalls: () => calls.filter((c) => c.includes("/rpc/account_device_gate")).length };
}

const facts = (userId: string) => ({ userId, deviceId: "A".repeat(43), userAgent: "Mozilla/5.0 (Windows NT 10.0)", chUaMobile: null });

test("public switch off: a listed test account is checked, everyone else passes untouched", async () => {
  const f = fakeFetch({ account_device_limit_enabled: false, account_device_limit_test_users: [TESTER] }, "refused");
  assert.equal(await loadAccountDeviceSwitch(f.impl), false, "the public switch is still off");
  assert.equal(await loadAccountDeviceSwitchFor(TESTER, f.impl), true);
  assert.equal(await loadAccountDeviceSwitchFor(PUBLIC_USER, f.impl), false);
  assert.deepEqual(await accountDeviceOutcome(facts(PUBLIC_USER), f.impl), { kind: "pass", setDeviceId: null });
  assert.equal(f.gateCalls(), 0, "nothing asked for a public account");
  assert.deepEqual(await accountDeviceOutcome(facts(TESTER), f.impl), { kind: "refuse" });
  assert.equal(f.gateCalls(), 1);
  // the settings read asks for every column (the list exists only after 20261215_60)
  assert.ok(f.calls.some((c) => c.includes("library_monitor_settings?select=*&id=eq.true")));
});

test("before 20261215_60 (no list in the row): exactly the l19 behaviour", async () => {
  const f = fakeFetch({ account_device_limit_enabled: false });
  assert.deepEqual(await accountDeviceOutcome(facts(TESTER), f.impl), { kind: "pass", setDeviceId: null });
  assert.equal(f.gateCalls(), 0);
  __resetAccountDeviceGateForTests();
  const on = fakeFetch({ account_device_limit_enabled: true }, "refused");
  assert.deepEqual(await accountDeviceOutcome(facts(PUBLIC_USER), on.impl), { kind: "refuse" });
});

test("the database says 'disabled' for a test account (removed from the list): he passes, the others' entries are kept", async () => {
  const f = fakeFetch({ account_device_limit_enabled: false, account_device_limit_test_users: [TESTER, PUBLIC_USER] }, "disabled");
  assert.deepEqual(await accountDeviceOutcome(facts(TESTER), f.impl), { kind: "pass", setDeviceId: null });
  assert.equal(await loadAccountDeviceSwitchFor(TESTER, f.impl), false, "forgotten for him");
  assert.equal(await loadAccountDeviceSwitchFor(PUBLIC_USER, f.impl), true, "kept for the other test account");
});

// ─── wiring ──────────────────────────────────────────────────────────────────

test("the devices list carries the allowance and the idle flag; the settings and «مكتبتي» show the rule and remove", () => {
  const get = read("src/app/api/v1/library/devices/route.ts");
  assert.match(get, /idle: isIdleDevice\(d\.lastSeen, now\)/);
  assert.match(get, /selfSwap: null, devices: \[\], available: false/);
  const server = read("src/lib/library/deviceLimitServer.ts");
  assert.match(server, /service\.rpc\("account_device_swap_window", \{ p_user: userId \}\)/);
  assert.match(server, /service\.rpc\("account_device_self_remove", \{\s*p_user: userId,\s*p_device_id: deviceId,\s*p_caller_hash: callerHash,/);
  assert.match(server, /accountLimitAppliesTo\(\{ enabled: state\.enabled === true, testUsers: state\.testUsers \}, userId\)/);
  const list = read("src/components/library/LibraryDeviceList.tsx");
  assert.match(list, /if \(counted && typeof window !== "undefined" && !window\.confirm\(ACCOUNT_DEVICE_SELF_SWAP_CONFIRM_AR\)\) return;/);
  assert.match(list, /const counted = selfSwap !== null && d\.idle !== true;/);
  assert.match(list, /disabled=\{busy !== null \|\| held\}/);
  for (const rel of ["src/app/settings/components/tabs/LibraryDevicesPanel.tsx", "src/app/laws/my/_DevicesBlock.tsx"]) {
    const src = read(rel);
    assert.match(src, /selfSwap=\{data\.enabled \? data\.selfSwap : null\}/, rel);
    assert.match(src, /if \(data\.enabled\) void load\(\);/, rel);
  }
});

test("the migration: the public switch is never written; the gate keeps the l19 rules; nothing granted to sessions", () => {
  const sql = read("supabase/migrations/20261215_60_l20_device_self_swap.sql");
  const body = sql.replace(/--.*$/gm, "");
  assert.doesNotMatch(body, /set\s+account_device_limit_enabled|account_device_limit_enabled\s+boolean/i, "the public switch's value and default are untouched");
  assert.match(body, /add column if not exists account_device_limit_test_users uuid\[\] not null default '\{\}'::uuid\[\];/);
  assert.match(body, /cardinality\(account_device_limit_test_users\) <= 50/);
  for (const keep of ["interval '2 minutes'", "v_recent >= 5", "first_seen < now() - interval", "d.kind = v_kind", "platform_staff", "'exempt'"]) {
    assert.ok(body.includes(keep), keep);
  }
  assert.match(body, /'self', 'other_device', 'sign_out', 'admin_reset', 'idle_release'/);
  assert.doesNotMatch(body, /grant [^;]* to (anon|authenticated)/);
  assert.match(body, /set search_path = ''/);
  assert.match(sql, /raise notice 'l20_devices verify: OK/);
  const verify = read("supabase/migrations/_verify.sql");
  assert.match(verify, /-- >>> verify:l20_devices[\s\S]*-- <<< verify:l20_devices/);
});
