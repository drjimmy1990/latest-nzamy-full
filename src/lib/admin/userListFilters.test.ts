/**
 * userListFilters.test.ts — batch l24 (owner item ١٤ §1, 2 Dec): the admin
 * users list's role / kind / tier / status filters NARROW on the server, and
 * the row badge uses the same «current subscription» as the filter.
 *
 * The live proof is the l24 report's PostgREST probe (postgrest v12.2.3 +
 * postgres 16, the exact builder chain of applyUserListFilters through
 * @supabase/postgrest-js): the old `subscriptions!left` + `eq(subscriptions.tier)`
 * returned 9 of 9 rows (the bug), the new chain returned the right rows and
 * counts. The SQL half: supabase/tests/rls/admin_user_filters_l24.test.sql —
 * the CASES below are the same ten cases.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/admin/userListFilters.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  NO_PLAN,
  PLAN_KEY_FIELD,
  STATUS_KEY_FIELD,
  LAWYER_KIND_FILTERS,
  applyUserListFilters,
  chipParams,
  embeddedOne,
  isFilterFieldMissing,
  listStatusOf,
  parseUserListFilters,
  pickCurrentSubscription,
  planKeyOf,
  userCountSelect,
  userListSelect,
  type SubscriptionLike,
} from "./userListFilters.ts";
import { DB_USER_TYPES } from "../auth/userTypes.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const params = (q: string) => new URLSearchParams(q);

test("parse: empty means no filter; role=lawyer alone keeps its meaning", () => {
  assert.deepEqual(parseUserListFilters(params("")), { ok: true, value: { role: null, kind: null, tier: null, status: null } });
  assert.deepEqual(parseUserListFilters(params("role=lawyer")), { ok: true, value: { role: "lawyer", kind: null, tier: null, status: null } });
  assert.deepEqual(parseUserListFilters(params("role=&tier=&status=&kind=")).ok, true);
  // kind implies lawyer
  assert.deepEqual(parseUserListFilters(params("kind=consultant")), { ok: true, value: { role: "lawyer", kind: "consultant", tier: null, status: null } });
  assert.deepEqual(parseUserListFilters(params("tier=none&status=suspended")), { ok: true, value: { role: null, kind: null, tier: "none", status: "suspended" } });
});

test("parse: an unknown value is a 400, never an empty page", () => {
  for (const q of ["role=judge", "kind=notary", "kind=consultant&role=firm", "tier=enterprise", "status=trialing", "status=cancelled"]) {
    const r = parseUserListFilters(params(q));
    assert.equal(r.ok, false, q);
    if (!r.ok) assert.match(r.error, /غير معروفة|للمحامين فقط/, q);
  }
});

test("select: lawyer_profiles is !inner only for advocate / consultant; providers and subscriptions always embedded", () => {
  assert.match(userListSelect("consultant"), /lawyer_profiles!inner\(practice_kind\)/);
  assert.match(userListSelect("advocate"), /lawyer_profiles!inner\(practice_kind\)/);
  for (const k of [null, "unclassified"] as const) {
    assert.match(userListSelect(k), /lawyer_profiles!left\(practice_kind\)/);
    assert.doesNotMatch(userListSelect(k), /!inner/, "an account with no row must still come back");
  }
  assert.match(userListSelect(null), /subscriptions!left\([^)]*created_at\)/, "the pick needs created_at");
  assert.match(userListSelect(null), /provider_profiles!left\(sub_role\)/);
  assert.equal(userCountSelect(null), "id");
  assert.match(userCountSelect("consultant"), /!inner/);
});

function recorder() {
  const calls: string[] = [];
  const b = {
    eq(c: string, v: string) { calls.push(`eq ${c} ${v}`); return b; },
    is(c: string, v: null) { calls.push(`is ${c} ${v}`); return b; },
  };
  return { b, calls };
}

test("apply: the filters go on the PROFILES (computed fields / user_type / the lawyer embed), never on subscriptions.*", () => {
  const r = recorder();
  applyUserListFilters(r.b, { role: "lawyer", kind: "consultant", tier: "pro", status: "pending" });
  assert.deepEqual(r.calls, [
    "eq user_type lawyer",
    "eq lawyer_profiles.practice_kind consultant",
    `eq ${PLAN_KEY_FIELD} pro`,
    `eq ${STATUS_KEY_FIELD} pending`,
  ]);
  const u = recorder();
  applyUserListFilters(u.b, { role: null, kind: "unclassified", tier: NO_PLAN, status: null });
  assert.deepEqual(u.calls, ["eq user_type lawyer", "is lawyer_profiles null", `eq ${PLAN_KEY_FIELD} none`]);
  const none = recorder();
  applyUserListFilters(none.b, { role: null, kind: null, tier: null, status: null });
  assert.deepEqual(none.calls, []);
  for (const c of [...r.calls, ...u.calls]) assert.doesNotMatch(c, /subscriptions\./, "the pre-l24 bug: a filter on the embedded rows");
});

// The ten cases of supabase/tests/rls/admin_user_filters_l24.test.sql.
const at = (d: string) => `2026-${d}T10:00:00+00:00`;
const CASES: Array<{ label: string; subs: SubscriptionLike[]; verified: boolean; banned: boolean; plan: string; status: string }> = [
  { label: "no subscription, verified", subs: [], verified: true, banned: false, plan: "none", status: "active" },
  { label: "no subscription, unverified", subs: [], verified: false, banned: false, plan: "none", status: "pending" },
  { label: "active beats a newer expired", verified: true, banned: false, plan: "pro", status: "active",
    subs: [{ id: "10000000-0000-0000-0000-000000000032", tier: "max", status: "expired", created_at: at("11-20") },
           { id: "10000000-0000-0000-0000-000000000031", tier: "pro", status: "active", created_at: at("11-01") }] },
  { label: "trialing only", verified: true, banned: false, plan: "ai", status: "trial",
    subs: [{ id: "10000000-0000-0000-0000-000000000041", tier: "ai", status: "trialing", created_at: at("11-05") }] },
  { label: "active beats a newer trialing", verified: true, banned: false, plan: "free", status: "active",
    subs: [{ id: "10000000-0000-0000-0000-000000000052", tier: "pro", status: "trialing", created_at: at("11-25") },
           { id: "10000000-0000-0000-0000-000000000051", tier: "free", status: "active", created_at: at("10-01") }] },
  { label: "no active/trialing: the newest, unverified", verified: false, banned: false, plan: "corp", status: "pending",
    subs: [{ id: "10000000-0000-0000-0000-000000000061", tier: "max", status: "expired", created_at: at("09-01") },
           { id: "10000000-0000-0000-0000-000000000062", tier: "corp", status: "cancelled", created_at: at("10-01") }] },
  { label: "banned now wins over everything", verified: true, banned: true, plan: "pro", status: "suspended",
    subs: [{ id: "10000000-0000-0000-0000-000000000071", tier: "pro", status: "active", created_at: at("11-01") }] },
  { label: "an expired ban is no ban", subs: [], verified: true, banned: false, plan: "none", status: "active" },
  { label: "same created_at: the larger id", verified: true, banned: false, plan: "ai", status: "active",
    subs: [{ id: "10000000-0000-0000-0000-000000000092", tier: "ai", status: "past_due", created_at: at("11-01") },
           { id: "10000000-0000-0000-0000-000000000091", tier: "max", status: "past_due", created_at: at("11-01") }] },
  { label: "trialing beats a newer expired", verified: true, banned: false, plan: "corp", status: "trial",
    subs: [{ id: "10000000-0000-0000-0000-0000000000a2", tier: "max", status: "expired", created_at: at("11-30") },
           { id: "10000000-0000-0000-0000-0000000000a1", tier: "corp", status: "trialing", created_at: at("11-01") }] },
];

test("the shared case table: plan and status keys as the SQL computes them (any input order)", () => {
  for (const c of CASES) {
    for (const subs of [c.subs, [...c.subs].reverse()]) {
      const current = pickCurrentSubscription(subs);
      assert.equal(planKeyOf(current), c.plan, `${c.label}: plan`);
      assert.equal(listStatusOf(current, c.verified ? "2026-11-01T00:00:00+00:00" : null, c.banned), c.status, `${c.label}: status`);
    }
  }
});

test("negative control: the pre-l24 pick (find(active) ?? subs[0]) disagrees with the SQL on two cases", () => {
  const oldPick = (subs: SubscriptionLike[]) => subs.find((s) => s.status === "active") ?? subs[0] ?? null;
  const differ = CASES.filter((c) => planKeyOf(oldPick(c.subs)) !== c.plan).map((c) => c.label);
  assert.deepEqual(differ, ["no active/trialing: the newest, unverified", "trialing beats a newer expired"]);
});

test("pick: a one-to-one object, null, junk", () => {
  assert.equal(pickCurrentSubscription(null), null);
  assert.equal(pickCurrentSubscription(undefined), null);
  assert.deepEqual(pickCurrentSubscription({ tier: "pro", status: "active" }), { tier: "pro", status: "active" });
  assert.equal(planKeyOf({ tier: "enterprise", status: "active" }), null, "a tier the CHECK forbids is never a plan");
  assert.equal(listStatusOf(null, "x", null), "active", "an unreadable ban is not a ban");
  assert.equal(embeddedOne(null), null);
  assert.deepEqual(embeddedOne([{ practice_kind: "consultant" }]), { practice_kind: "consultant" });
  assert.deepEqual(embeddedOne({ sub_role: "notary" }), { sub_role: "notary" });
});

test("missing computed field (20261224_50 not run) is recognised — the postgrest v12.2.3 answer", () => {
  assert.equal(isFilterFieldMissing({ code: "42703", message: "column profiles.admin_user_plan_key does not exist" }), true);
  assert.equal(isFilterFieldMissing({ code: "42703", message: "column profiles.admin_user_status_key does not exist" }), true);
  assert.equal(isFilterFieldMissing({ code: "42703", message: "column profiles.other does not exist" }), false);
  assert.equal(isFilterFieldMissing(null), false);
});

test("the route: filters through this module, 503 before the SQL, counts that follow the filters", () => {
  const route = read("../../app/api/v1/admin/users/route.ts");
  assert.match(route, /parseUserListFilters\(searchParams\)/);
  assert.match(route, /applyUserListFilters\(\s*adminClient\s*\.from\("profiles"\)\s*\.select\(userListSelect\(filters\.kind\)/);
  assert.doesNotMatch(route, /eq\("subscriptions\./, "the pre-l24 non-filter is gone");
  assert.match(route, /isFilterFieldMissing\(error\)/);
  assert.match(route, /status: 503/);
  assert.match(route, /lawyer_kind_counts/);
  assert.match(route, /status_counts/);
  assert.match(route, /const base = \{ role: null, kind: null, tier: filters\.tier, status: filters\.status \}/, "type counts follow tier + status");
  assert.match(route, /pickCurrentSubscription\(/);
  assert.match(route, /account_type_label: accountTypeLabelAr\(/);
});

test("the migration mirrors pickCurrentSubscription's order", () => {
  const sql = read("../../../supabase/migrations/20261224_50_l24_admin_user_filters.sql");
  const order = "order by (s.status = 'active') desc, (s.status = 'trialing') desc, s.created_at desc, s.id desc";
  assert.equal(sql.split(order).length - 1, 2, "both functions");
  assert.match(sql, /u\.banned_until > pg_catalog\.now\(\)/);
  assert.match(sql, /revoke all on function %s from authenticated/);
});

test("the page: kind / status / plan go to the server, the lawyer chip is split, no loaded-rows filter left", () => {
  const page = read("../../app/dashboard/admin/users/page.tsx");
  assert.match(page, /params\.set\("kind", chip\.kind\)/);
  assert.match(page, /params\.set\("status", statusFilter\)/);
  assert.match(page, /params\.set\("tier", planFilter\)/);
  assert.match(page, /\}, \[search, roleFilter, statusFilter, planFilter\]\);/, "a filter change re-fetches");
  assert.doesNotMatch(page, /visibleUsers/, "no client-side narrowing of the loaded page");
  assert.match(page, /LAWYER_CHIPS/);
  assert.match(page, /json\.lawyer_kind_counts/);
  assert.match(page, /json\.status_counts/);
  assert.match(page, /listStatusOf\(user\.subscription, user\.verified_at, user\.suspended\)/, "the badge uses the filter's function");
  assert.doesNotMatch(page, /label: "محامي"/);
  const detail = read("../../app/dashboard/admin/users/[id]/page.tsx");
  assert.match(detail, /const fullTypeLabel = U \? fullAccountTypeLabelAr\(U\.user_type, U\.account_kind\) : "";/);
  assert.equal((detail.match(/\{fullTypeLabel\}/g) ?? []).length, 2, "the header and the security card");
  assert.doesNotMatch(detail, /lawyer: "محامي"/);
  const route = read("../../app/api/v1/admin/users/[id]/route.ts");
  assert.match(route, /from\("provider_profiles"\)/);
  assert.match(route, /lawyerReadError \? undefined/, "a failed read is not «غير مصنّف»");
});

// ─── l26 (owner, 4 Dec): «مستشار» answered 400; the tiles went stale ─────────

test("chipParams: a lawyer kind chip is role=lawyer + kind, never the raw chip value", () => {
  assert.deepEqual(chipParams("kind:consultant"), { role: "lawyer", kind: "consultant" });
  assert.deepEqual(chipParams("kind:advocate"), { role: "lawyer", kind: "advocate" });
  assert.deepEqual(chipParams("kind:unclassified"), { role: "lawyer", kind: "unclassified" });
  assert.deepEqual(chipParams("all"), { role: null, kind: null });
  assert.deepEqual(chipParams("firm"), { role: "firm", kind: null });
});

test("chipParams: every chip's params are accepted by the route's parser (round trip)", () => {
  const chips = ["all", ...DB_USER_TYPES, ...LAWYER_KIND_FILTERS.map((k) => `kind:${k}` as const)] as const;
  for (const chip of chips) {
    const { role, kind } = chipParams(chip);
    const q = new URLSearchParams();
    if (role) q.set("role", role);
    if (kind) q.set("kind", kind);
    const r = parseUserListFilters(q);
    assert.equal(r.ok, true, `${chip} → ${q.toString()}`);
    if (r.ok) assert.deepEqual({ role: r.value.role, kind: r.value.kind }, { role, kind }, chip);
  }
  // Negative control — the pre-l26 page sent the chip value itself as `role`.
  assert.equal(parseUserListFilters(params("role=kind:consultant&kind=consultant")).ok, false, "the 400 the owner saw");
});

/** The body of the page's fetchUsers callback. */
function fetchUsersBody(page: string): string {
  const start = page.indexOf("const fetchUsers = useCallback(");
  const end = page.indexOf("}, [search, roleFilter, statusFilter, planFilter]);", start);
  assert.ok(start >= 0 && end > start, "fetchUsers is found");
  return page.slice(start, end);
}

test("the page: role comes from the shared chipParams, never from the raw chip value", () => {
  const page = read("../../app/dashboard/admin/users/page.tsx");
  assert.doesNotMatch(page, /params\.set\("role", roleFilter\)/, "the l26 400: role=kind:consultant");
  assert.doesNotMatch(page, /function chipParams\(/, "no local copy of the chip mapping");
  assert.match(page, /import \{[^}]*\bchipParams\b[^}]*\} from "@\/lib\/admin\/userListFilters";/);
  const body = fetchUsersBody(page);
  assert.equal((body.match(/params\.set\("role", /g) ?? []).length, 1, "role is set once");
  assert.match(body, /params\.set\("role", chip\.role\)/);
});

test("the page: fetchUsers drops a stale response, and a failed load clears the counts", () => {
  const page = read("../../app/dashboard/admin/users/page.tsx");
  assert.match(page, /const reqSeq = useRef\(0\);/);
  const body = fetchUsersBody(page);
  assert.match(body, /reqSeq/);
  assert.match(body, /const seq = \+\+reqSeq\.current;/, "every call takes a number, load-more included");
  const guard = body.indexOf("if (seq !== reqSeq.current) return;");
  assert.ok(guard >= 0, "a response that is not the latest is ignored");
  assert.ok(guard < body.indexOf("setUsers("), "…before it writes the list");
  const tryStart = body.indexOf("try {");
  const catchStart = body.indexOf("} catch (err) {");
  const finallyStart = body.indexOf("} finally {");
  assert.ok(tryStart >= 0 && catchStart > tryStart && finallyStart > catchStart);
  const catchBlock = body.slice(catchStart, finallyStart);
  assert.match(catchBlock, /if \(seq !== reqSeq\.current\) return;/, "a stale failure does not overwrite the newer screen");
  assert.match(catchBlock, /setStatusCounts\(null\)/, "no tiles left over from the previous filter");
  assert.match(catchBlock, /setTotal\(0\)/);
  assert.match(body.slice(finallyStart), /if \(seq === reqSeq\.current\)/, "a stale request does not stop the newer one's spinner");
});

test("the page: a failed first-page load clears the rows with the counts; a failed load-more keeps them", () => {
  const body = fetchUsersBody(read("../../app/dashboard/admin/users/page.tsx"));
  const catchBlock = body.slice(body.indexOf("} catch (err) {"), body.indexOf("} finally {"));
  const firstPage = catchBlock.match(/if \(!append\) \{([\s\S]*?)\r?\n {6}\}/);
  assert.ok(firstPage, "the catch tells a first-page load from a load-more");
  const guard = catchBlock.indexOf("if (seq !== reqSeq.current) return;");
  assert.ok(guard >= 0 && guard < (firstPage.index ?? -1), "only the latest request resets anything");
  const resets = ["setUsers([])", "setStatusCounts(null)", "setTotal(0)", "setSelected(new Set())"];
  for (const call of resets) {
    assert.ok(firstPage[1].includes(call), `first-page failure: ${call} — header and tiles agree («لا مستخدمين», zero tiles)`);
  }
  const outside = catchBlock.replace(firstPage[0], "");
  assert.match(outside, /setError\(/, "a failed load-more still surfaces the error");
  for (const name of ["setUsers(", "setStatusCounts(", "setTotal(", "setSelected("]) {
    assert.ok(!outside.includes(name), `a failed load-more keeps what was valid: no ${name} outside the first-page branch`);
  }
});
