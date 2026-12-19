/**
 * companyStandings.test.ts — release 32 (owner v10, 19 Dec 2026): the companies screens
 * say for each company whether the full professional level is on and how many named
 * library seats run now, and link to the account page that holds both cards. The real
 * route runs here (routeHarness).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { callRoute, fakeSupabase, loadRoute, type FakeQuery } from "../ai/routeHarness.test-helper.ts";
import { companyStandingLinesAr } from "./companyStandings.ts";

const ADMIN = "11111111-1111-4111-8111-111111111111";
const company = (n: number, over: Record<string, unknown> = {}) => ({ id: `c${n}`, owner_user_id: `o${n}`, company_name_ar: `شركة ${n}`, metadata: {}, full_answers_verified_at: null, ...over });
type Row = { id: string; ownerUserId: string; fullLevel?: boolean | null; librarySeats?: number | null };

async function list(opts: { role?: string; companies?: unknown[]; corporate?: string[]; typesFail?: boolean; held?: Record<string, number>; heldFails?: string } = {}) {
  const { log } = fakeSupabase({ id: ADMIN, app_metadata: { user_type: "admin" } }, (q: FakeQuery) => {
    if (q.table === "platform_staff") return { data: { staff_role: opts.role ?? "super_admin" } };
    if (q.table === "profiles") {
      if (!q.calls.some(([m]) => m === "in")) return { data: { user_type: "admin" } };
      return opts.typesFail ? { error: { code: "57014" } } : { data: (opts.corporate ?? ["o1", "o2"]).map((id) => ({ id })) };
    }
    if (q.table === "business_profiles") return { data: opts.companies ?? [company(1, { full_answers_verified_at: "2026-12-18T00:00:00Z" }), company(2)] };
    if (q.table === "subscriptions") return { data: [] };
    if (q.table === "library_seats_held") {
      const { p_kind, p_entity } = q.payload as { p_kind: string; p_entity: string };
      assert.equal(p_kind, "business");
      return opts.heldFails === p_entity ? { error: { code: "PGRST202" } } : { data: opts.held?.[p_entity] ?? 0 };
    }
    return undefined;
  });
  const route = await loadRoute("app/api/v1/admin/corporates/route.ts");
  const quiet = console.error;
  console.error = () => {};
  try {
    const r = await callRoute(route, "GET", "https://nezamy.sa/api/v1/admin/corporates", {});
    return { status: r.status, rows: (r.body.companies ?? []) as Row[], log };
  } finally {
    console.error = quiet;
  }
}

test("each company carries its owner's account, its level and its running seats", async () => {
  const { status, rows } = await list({ held: { c1: 3 } });
  assert.equal(status, 200);
  assert.deepEqual(rows.map((r) => [r.id, r.ownerUserId, r.fullLevel, r.librarySeats]), [["c1", "o1", true, 3], ["c2", "o2", false, 0]]);
});

test("a level that reaches nobody is not «on»: the owner's account is no longer a company account", async () => {
  const { rows } = await list({ corporate: ["o2"] });
  assert.deepEqual(rows.map((r) => r.fullLevel), [false, false]);
});

test("what could not be read is null, never «off» or zero, and the list still opens", async () => {
  const seats = await list({ heldFails: "c1", held: { c2: 2 } });
  assert.equal(seats.status, 200);
  assert.deepEqual(seats.rows.map((r) => r.librarySeats), [null, 2]);
  const types = await list({ typesFail: true });
  assert.deepEqual(types.rows.map((r) => r.fullLevel), [null, false]);
  const { full_answers_verified_at: _gone, ...beforeSql } = company(1);
  assert.deepEqual((await list({ companies: [beforeSql] })).rows.map((r) => r.fullLevel), [null]);
});

test("a role sees here only what the account page shows it: no level without the verification permission, no seats without the library", async () => {
  const auditor = await list({ role: "auditor", held: { c1: 3 } });
  assert.deepEqual(auditor.rows.map((r) => ["fullLevel" in r, r.librarySeats]), [[false, 3], [false, 0]]);
  const partner = await list({ role: "partner_ops", held: { c1: 3 } });
  assert.deepEqual(partner.rows.map((r) => [r.fullLevel, "librarySeats" in r]), [[true, false], [false, false]]);
  assert.ok(!partner.log.some((q) => q.table === "library_seats_held"), "and the seats are not even read");
});

test("the lines: on, off, unread; a count, none, unread; nothing for what the role may not see", () => {
  assert.deepEqual(companyStandingLinesAr({ fullLevel: true, librarySeats: 3 }), ["المستوى المهني الكامل: مفعّل", "مقاعد المكتبة بالاسم السارية الآن: ٣"]);
  assert.deepEqual(companyStandingLinesAr({ fullLevel: false, librarySeats: 0 }), ["المستوى المهني الكامل: غير مفعّل", "مقاعد المكتبة بالاسم السارية الآن: لا يوجد"]);
  assert.deepEqual(companyStandingLinesAr({ fullLevel: null, librarySeats: null }), ["المستوى المهني الكامل: تعذّرت القراءة الآن", "مقاعد المكتبة بالاسم السارية الآن: تعذّرت القراءة الآن"]);
  assert.deepEqual(companyStandingLinesAr({}), []);
});

test("both screens print the lines and link to the owner's account page", () => {
  for (const rel of ["app/dashboard/admin/business/page.tsx", "app/dashboard/admin/tabs/CorporateTab.tsx"]) {
    const src = readFileSync(join(import.meta.dirname, "../..", rel), "utf8");
    assert.match(src, /companyStandingLinesAr\(/, rel);
    assert.match(src, /href=\{`\/dashboard\/admin\/users\/\$\{encodeURIComponent\((company|c)\.ownerUserId\)\}`\}/, rel);
  }
});
