/**
 * libraryCounter.test.ts — owner package v4.5 file 04 §1 (TC-19 / TC-20),
 * batch l21 counter: the pure half (reading the route, the sentences, the
 * settings validator) executed, and source pins on the route, the component
 * and the /laws mount.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/marketing/libraryCounter.test.ts
 */

import { test } from "node:test";
import { toStaffAccess } from "../auth/staffRoles.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  adminSettingVisible,
  counterNumberAr,
  founderCounterSentenceAr,
  lawsCounterCta,
  libraryCounterSentenceAr,
  libraryCounterSettingsIssue,
  parseLibraryCounter,
} from "./libraryCounter.ts";

const SRC = join(import.meta.dirname, "..", "..");
const read = (rel: string) => readFileSync(join(SRC, ...rel.split("/")), "utf8");
const codeOnly = (s: string) =>
  s
    .split(/\r?\n/)
    .filter((l) => {
      const t = l.trimStart();
      return !t.startsWith("*") && !t.startsWith("/*") && !t.startsWith("//");
    })
    .join("\n");

test("the route's body is read defensively: a bad number hides that counter, never a default", () => {
  assert.deepEqual(parseLibraryCounter({ library: { count: 76 }, founder: { count: 12, cap: 1096 } }), {
    library: { count: 76 },
    founder: { count: 12, cap: 1096 },
  });
  assert.deepEqual(parseLibraryCounter(null), { library: null, founder: null });
  assert.deepEqual(parseLibraryCounter({ library: null, founder: null }), { library: null, founder: null });
  assert.deepEqual(parseLibraryCounter({ library: { count: "76" } }).library, null);
  assert.deepEqual(parseLibraryCounter({ library: { count: 0 } }).library, null);
  assert.deepEqual(parseLibraryCounter({ library: { count: 7.5 } }).library, null);
  // a founder count above its capacity is not shown
  assert.equal(parseLibraryCounter({ founder: { count: 1200, cap: 1096 } }).founder, null);
  assert.equal(parseLibraryCounter({ founder: { count: 5 } }).founder, null);
});

test("the owner's sentence, with the counted noun Arabic needs", () => {
  assert.equal(libraryCounterSentenceAr(76), "انضم إلى ٧٦ محامياً ومكتباً في مكتبة نظامي القانونية");
  assert.equal(libraryCounterSentenceAr(100), "انضم إلى ١٠٠ محامٍ ومكتبٍ في مكتبة نظامي القانونية");
  assert.equal(libraryCounterSentenceAr(105), "انضم إلى ١٠٥ محامين ومكاتب في مكتبة نظامي القانونية");
  assert.equal(libraryCounterSentenceAr(1234), "انضم إلى ١٬٢٣٤ محامياً ومكتباً في مكتبة نظامي القانونية");
  assert.equal(libraryCounterSentenceAr(0), null);
  assert.equal(libraryCounterSentenceAr(Number.NaN), null);
});

test("founder: the joined count only — no «من أصل ١٬٠٩٦», never LAWYER30, never a «remaining» of its own", () => {
  const s = founderCounterSentenceAr(37, 1096);
  // l21 fixer (review M2): no competing fraction beside the hero meter's real seats
  assert.equal(s, "عدد المحامين المؤسسين المنضمين حتى الآن: ٣٧");
  assert.doesNotMatch(s!, /LAWYER30|المتبقي|متبقية|من أصل|١٬٠٩٦/);
  assert.equal(founderCounterSentenceAr(0, 1096), null);
  assert.equal(founderCounterSentenceAr(1100, 1096), null);
  assert.equal(counterNumberAr(1096), "١٬٠٩٦");
});

test("/laws: the LAWYER30 call only while that campaign is live", () => {
  const guest = { signedIn: false, userType: null };
  const lawyer = { signedIn: true, userType: "lawyer" };
  // l24 (owner item ١١ place ٥): ٠ ر.س in the link; the free memo only to a visitor or a lawyer read as no founder seat
  assert.deepEqual(lawsCounterCta(true, "LAWYER30", guest), { text: "فعّل شهرك ومذكرتك المجانية (٠ ر.س) بكوبون LAWYER30", href: "/laws-offer" });
  assert.deepEqual(lawsCounterCta(true, "LAWYER30", { ...lawyer, founderSeat: false }), { text: "فعّل شهرك ومذكرتك المجانية (٠ ر.س) بكوبون LAWYER30", href: "/laws-offer" });
  assert.deepEqual(lawsCounterCta(true, "LAWYER30", lawyer), { text: "فعّل شهرك المجاني (٠ ر.س) بكوبون LAWYER30", href: "/laws-offer" });
  assert.deepEqual(lawsCounterCta(true, "LAWYER30", { ...lawyer, founderSeat: null }), { text: "فعّل شهرك المجاني (٠ ر.س) بكوبون LAWYER30", href: "/laws-offer" });
  assert.deepEqual(lawsCounterCta(true, "LAWYER30", { ...lawyer, founderSeat: true }), { text: "فعّل شهرك المجاني (٠ ر.س) بكوبون LAWYER30", href: "/laws-offer" });
  assert.deepEqual(lawsCounterCta(false, "LAWYER30", lawyer), { text: "اطّلع على باقات المكتبة", href: "/laws/subscribe" });
  assert.deepEqual(lawsCounterCta(true, null, lawyer), { text: "اطّلع على باقات المكتبة", href: "/laws/subscribe" });
  // l21 fixer (review L9): never to another account type, nor before the viewer is known
  for (const userType of ["individual", "company", "firm", "admin", "government"]) {
    assert.deepEqual(lawsCounterCta(true, "LAWYER30", { signedIn: true, userType }), { text: "اطّلع على باقات المكتبة", href: "/laws/subscribe" }, userType);
  }
  assert.deepEqual(lawsCounterCta(true, "LAWYER30", null), { text: "اطّلع على باقات المكتبة", href: "/laws/subscribe" });
  const band = codeOnly(read("components/marketing/LibraryCounter.tsx"));
  assert.ok(band.includes("user.loading ? null : { signedIn: user.isLoggedIn, userType: user.userType ?? null, founderSeat },"));
  assert.ok(band.includes('useLawyerFounderSeat(show && lawyer30.live && !user.loading && user.isLoggedIn && user.userType === "lawyer")'));
  assert.ok(band.includes("return libraryTrialViewerFounderSeatRead(res.ok, await res.json().catch(() => null));"));
});

test("settings: all six fields, whole numbers in range, step_min <= step_max, launch_at with its offset", () => {
  const ok = { base_offset: 71, step_days: 2, step_min: 1, step_max: 5, crossover_threshold: 150, launch_at: "2026-12-01T00:00:00+03:00" };
  assert.equal(libraryCounterSettingsIssue(ok), null);
  assert.equal(libraryCounterSettingsIssue({ ...ok, launch_at: "2026-11-30T21:00:00+00:00" }), null);
  assert.match(libraryCounterSettingsIssue({ ...ok, step_min: 6 })!, /أقل زيادة/);
  assert.match(libraryCounterSettingsIssue({ ...ok, base_offset: -1 })!, /رقم البداية/);
  assert.match(libraryCounterSettingsIssue({ ...ok, step_days: 0 })!, /طول الدورة/);
  assert.match(libraryCounterSettingsIssue({ ...ok, base_offset: 71.5 })!, /رقم البداية/);
  assert.match(libraryCounterSettingsIssue({ ...ok, launch_at: "2026-12-01" })!, /تاريخ البداية/);
  assert.match(libraryCounterSettingsIssue({ ...ok, extra: 1 })!, /حقل غير معروف/);
  const { crossover_threshold: _drop, ...missing } = ok;
  void _drop;
  assert.match(libraryCounterSettingsIssue(missing)!, /عتبة/);
  assert.ok(libraryCounterSettingsIssue(null));
});

test("route: the SQL's numbers only, cache 60–120 s, a failure is nulls with no-store (never a typed number)", () => {
  const code = codeOnly(read("app/api/v1/public/library-counter/route.ts"));
  // l26: the SQL is read through the process's one cached reader (see below).
  assert.ok(code.includes("await readLibraryCounter()"));
  assert.ok(code.includes('"public, max-age=60, s-maxage=120"'));
  assert.ok(code.includes('export const dynamic = "force-dynamic"'));
  assert.equal((code.match(/\{ library: null, founder: null \}/g) ?? []).length >= 1, true);
  assert.doesNotMatch(code, /\b71\b|\b1096\b/, "no counter number typed in the route");
  assert.doesNotMatch(code, /\breal\b/, "the real count never leaves the server");
});

test("component: /laws hides while access is unknown and for full-library viewers; founder never says LAWYER30", () => {
  const code = codeOnly(read("components/marketing/LibraryCounter.tsx"));
  assert.ok(code.includes("useLibraryFullAccess()"));
  assert.ok(code.includes("const show = !access.loading && !access.hasFullAccess;"));
  assert.ok(code.includes("if (!show || !reply?.library) return null;"));
  assert.doesNotMatch(code, /text-gray-(100|200)\b/, "dark-mode trap");
  assert.doesNotMatch(code, /LAWYER30/, "the coupon comes from the campaign route, and never on /founder");
  const founderArm = code.slice(code.indexOf('if (variant === "founder")'), code.indexOf("if (!reply?.library) return null;\n  const sentence"));
  assert.ok(founderArm.includes("founderCounterSentenceAr"));
  assert.doesNotMatch(founderArm, /lawsCounterCta|useLawyer30Live/);
});

test("/laws mounts the counter band and the reviews (non-subscribers only)", () => {
  const page = read("app/laws/(index)/page.tsx");
  assert.ok(page.includes('<LibraryCounter variant="laws"'));
  assert.ok(/<VerifiedReviewsSection hideForSubscribers\b/.test(page));
});

// l21 fixer (review M2) → l23 (owner س٢٥): the competing fraction is solved at
// its root — the hero meter itself shows «المنضمون» and «المقاعد المتبقية» from
// the ONE founder counter read, so /founder mounts no second, separately
// fetched founder band (two reads could disagree).
test("M2/l23: /founder has no separate founder band; the hero meter's seat line is the counter's", () => {
  const page = read("app/founder/page.tsx");
  assert.ok(page.includes("<HeroMeter />"), "the hero meter stays in the hero");
  assert.ok(!page.includes("<LibraryCounter"), "no second founder number on the page");
  const meter = codeOnly(read("app/founder/_components/HeroMeter.tsx"));
  assert.ok(meter.includes("const { view, seats } = useFounderWindow();"));
  assert.doesNotMatch(meter, /view\.seatsLeft|view\.seatsTotal/, "the meter never prints the real seat numbers");
});

// l21 fixer (correctness L4). NEGATIVE CONTROL (run, FAILED as expected): the
// `adminSettingVisible` skip removed from the settings GET → this fails.
// Release 30 (L6; owner v9 OWN16-02, 16 Dec 2026): the counter's own route takes
// settings.write in the library area, which the super admin may give a member by
// name; that member reads the two rows here as well.
test("L4: the counter settings leave GET /api/v1/admin/settings only for who may edit them", () => {
  for (const key of ["library_counter", "founder_counter"]) {
    assert.equal(adminSettingVisible(key, "super_admin"), true, key);
    for (const role of ["partner_ops", "operations", "auditor", null, undefined] as const) assert.equal(adminSettingVisible(key, role), false, `${key} ${String(role)}`);
  }
  const given = toStaffAccess("operations", ["settings.write"], []);
  assert.equal(adminSettingVisible("library_counter", given), true, "given «الإعدادات» by name");
  assert.equal(adminSettingVisible("library_counter", toStaffAccess("partner_ops", ["settings.write"], [])), false, "still outside the library area");
  assert.equal(adminSettingVisible("library_counter", toStaffAccess("operations", ["settings.write"], ["library.admin"])), false, "the library was taken from him");
  assert.equal(adminSettingVisible("points_enforcement", "auditor"), true, "other settings unchanged");
  const route = codeOnly(read("app/api/v1/admin/settings/route.ts"));
  const get = route.slice(route.indexOf("export async function GET()"), route.indexOf("export async function PATCH"));
  assert.ok(get.includes("if (!adminSettingVisible(row.key as string, gate.access)) continue;"));
});

// ── l26 (review): ONE cached reader of library_counter_public() per process ──
// The SQL is volatile: every call ticks both counters (advisory lock, a count
// across several tables, maybe a step row, an UPDATE). The public route kept
// one copy a minute; the offers and «مساعد نظامي» must not add uncached calls.
// Negative control: on a407ba18 createLibraryCounterReader does not exist and
// offersServer.ts called the RPC itself on every read.

test("l26: the shared reader — one call per TTL, one call in flight, a failure never kept", async () => {
  const { createLibraryCounterReader, LIBRARY_COUNTER_MEMO_MS } = await import("./libraryCounter.ts");
  assert.equal(LIBRARY_COUNTER_MEMO_MS, 60_000);
  let t = 1_000_000;
  let calls = 0;
  let next: () => Promise<{ data: unknown; error: unknown }> = async () => ({ data: { library: { count: 71 }, founder: { count: 38, cap: 1096 } }, error: null });
  const failures: unknown[] = [];
  const read = createLibraryCounterReader({
    call: () => {
      calls += 1;
      return next();
    },
    now: () => t,
    onFailure: (e) => failures.push(e),
  });
  const first = await read();
  assert.deepEqual(first, { library: { count: 71 }, founder: { count: 38, cap: 1096 } });
  t += LIBRARY_COUNTER_MEMO_MS - 1;
  assert.deepEqual(await read(), first);
  assert.equal(calls, 1, "two reads inside the TTL → one call");
  t += 1;
  await read();
  assert.equal(calls, 2, "the TTL over → one new call");

  // A burst while a call is in flight shares it.
  t += LIBRARY_COUNTER_MEMO_MS;
  let release!: () => void;
  next = () => new Promise((resolve) => { release = () => resolve({ data: { library: null, founder: { count: 39, cap: 1096 } }, error: null }); });
  const burst = [read(), read(), read()];
  assert.equal(calls, 3);
  release();
  for (const r of await Promise.all(burst)) assert.deepEqual(r, { library: null, founder: { count: 39, cap: 1096 } });

  // A failure (error, throw, sync throw, or no counter at all) is null and never kept: the next read calls again.
  t += LIBRARY_COUNTER_MEMO_MS;
  const bad: Array<() => Promise<{ data: unknown; error: unknown }>> = [
    async () => ({ data: null, error: { code: "42883" } }),
    async () => { throw new Error("network"); },
    () => { throw new Error("sync"); },
    async () => ({ data: { library: null, founder: null }, error: null }),
    async () => ({ data: "junk", error: null }),
  ];
  for (const [i, fail] of bad.entries()) {
    next = fail;
    const before: number = calls;
    assert.equal(await read(), null, `failure ${i}`);
    assert.equal(calls, before + 1, `failure ${i} called once`);
  }
  assert.equal(failures.length, 3, "error, throw and sync throw are reported; an empty body is not an error");
  next = async () => ({ data: { library: { count: 72 }, founder: { count: 40, cap: 1096 } }, error: null });
  assert.deepEqual(await read(), { library: { count: 72 }, founder: { count: 40, cap: 1096 } }, "recovers at once after a failure");
});

test("l26: the route, the offers and the assistant share that one reader; nobody else calls the RPC", () => {
  const server = codeOnly(read("lib/marketing/libraryCounterServer.ts"));
  assert.ok(server.includes('import "server-only";'));
  assert.ok(server.includes("export const readLibraryCounter = createLibraryCounterReader("));
  assert.ok(server.includes('rpc("library_counter_public")'));
  assert.match(server, /export async function readFounderCounter\(\)[\s\S]*?await readLibraryCounter\(\)/);
  const route = codeOnly(read("app/api/v1/public/library-counter/route.ts"));
  assert.ok(route.includes('from "@/lib/marketing/libraryCounterServer"'));
  assert.doesNotMatch(route, /rpc\(|let memo|MEMO_MS/, "no second cache in the route");
  for (const rel of ["lib/offers/offersServer.ts", "lib/siteAssistant/feedServer.ts"]) {
    assert.ok(read(rel).includes('from "@/lib/marketing/libraryCounterServer"'), rel);
  }
  // Every caller of the RPC in the app's code: the shared reader alone.
  const callers: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(name) && !/\.test\.ts$/.test(name) && readFileSync(full, "utf8").includes('rpc("library_counter_public")')) {
        callers.push(full.slice(SRC.length + 1).split("\\").join("/"));
      }
    }
  };
  walk(SRC);
  assert.deepEqual(callers, ["lib/marketing/libraryCounterServer.ts"]);
});
