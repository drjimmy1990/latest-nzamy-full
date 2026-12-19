/**
 * librarySeatManage.test.ts — release 30 track B: the «مقاعد المكتبة» API core.
 * The session user is always the actor; the database decides every rule.
 *
 * Run: node --test src/lib/payments/librarySeatManage.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { changeSeat, readManagedSeats, readSeatsAsStaff, SEATS_NOT_MANAGER_AR, SEATS_UNAVAILABLE_AR } from "./librarySeatManage.ts";
import { fakeDb, type FakeHandler, type FakeQuery } from "./fakeDb.test-helper.ts";

const ACTOR = "00000000-0000-0000-0000-0000000000a1";
const SEAT = "00000000-0000-0000-0000-0000000000s1".replace("s", "5");
const MEMBER = "00000000-0000-0000-0000-0000000000m1".replace("m", "6");
const OVERVIEW = { entity_kind: "business", entity_id: "e1", held: 2, seats: [], members: [] };

function db(opts: { managed?: unknown; managedErr?: string; assign?: unknown; overviewErr?: string } = {}, over?: FakeHandler) {
  return fakeDb((q) => {
    const r = over?.(q);
    if (r) return r;
    if (q.table === "library_seat_managed_entity") {
      return opts.managedErr ? { error: { code: opts.managedErr } } : { data: opts.managed === undefined ? [{ entity_kind: "business", entity_id: "e1", owner_user_id: ACTOR }] : opts.managed };
    }
    if (q.table === "library_seats_overview") return opts.overviewErr ? { error: { code: opts.overviewErr } } : { data: OVERVIEW };
    if (q.table === "library_seat_assign" || q.table === "library_seat_withdraw") return { data: opts.assign ?? { ok: true } };
    if (q.table === "library_seat_entity_of") return { data: opts.managed === undefined ? [{ entity_kind: "firm", entity_id: "f1" }] : opts.managed };
    return { data: null };
  });
}
const rpcs = (log: FakeQuery[], fn: string) => log.filter((q) => q.table === fn);

test("GET: the manager's entity overview; not a manager → 403; the SQL not run or failing → 503 (never 500)", async () => {
  const ok = db();
  const r = await readManagedSeats(ok.client, ACTOR);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.overview, OVERVIEW);
  assert.deepEqual(rpcs(ok.log, "library_seat_managed_entity")[0].payload, { p_actor: ACTOR });
  assert.deepEqual(rpcs(ok.log, "library_seats_overview")[0].payload, { p_kind: "business", p_entity: "e1" });
  assert.deepEqual(await readManagedSeats(db({ managed: [] }).client, ACTOR), { status: 403, body: { error: SEATS_NOT_MANAGER_AR } });
  for (const code of ["PGRST202", "57014"]) {
    assert.deepEqual(await readManagedSeats(db({ managedErr: code }).client, ACTOR), { status: 503, body: { error: SEATS_UNAVAILABLE_AR } });
    assert.equal((await readManagedSeats(db({ overviewErr: code }).client, ACTOR)).status, 503);
  }
});

test("POST: assign / withdraw with the session user as actor; the database's refusals in Arabic; bad input writes nothing", async () => {
  const a = db();
  const r = await changeSeat(a.client, ACTOR, { action: "assign", seatId: SEAT, holderUserId: MEMBER, actorId: "someone-else" });
  assert.equal(r.status, 200);
  assert.equal(r.body.done, "assign");
  assert.deepEqual(rpcs(a.log, "library_seat_assign")[0].payload, { p_actor: ACTOR, p_seat: SEAT, p_holder: MEMBER });
  const w = db();
  assert.equal((await changeSeat(w.client, ACTOR, { action: "withdraw", seatId: SEAT })).status, 200);
  assert.deepEqual(rpcs(w.log, "library_seat_withdraw")[0].payload, { p_actor: ACTOR, p_seat: SEAT });
  const refusals: Record<string, number> = { not_found: 404, not_manager: 403, closed: 409, not_eligible: 409, already_holds: 409, limit: 409 };
  for (const [code, status] of Object.entries(refusals)) {
    const x = await changeSeat(db({ assign: { ok: false, error: code } }).client, ACTOR, { action: "assign", seatId: SEAT, holderUserId: MEMBER });
    assert.equal(x.status, status, code);
    assert.match(String(x.body.error), /[؀-ۿ]/, code);
  }
  assert.equal((await changeSeat(db({ assign: { ok: false, error: "weird" } }).client, ACTOR, { action: "assign", seatId: SEAT, holderUserId: MEMBER })).status, 503);
  for (const bad of [null, {}, { action: "assign", seatId: SEAT }, { action: "assign", seatId: "x", holderUserId: MEMBER }, { action: "delete", seatId: SEAT }]) {
    const n = db();
    assert.equal((await changeSeat(n.client, ACTOR, bad)).status, 400, JSON.stringify(bad));
    assert.equal(n.log.length, 0);
  }
});

// Owner v10, 19 Dec 2026 (R30 Q13 / OWN18-02): the screen prints the price the checkout will charge
test("GET and POST: the seat price's rate is the server's — a bundle firm's, the ladder's, or none when it cannot be read", async () => {
  const firm = [{ entity_kind: "firm", entity_id: "f1", owner_user_id: ACTOR }];
  const past = new Date(Date.now() - 86_400_000).toISOString();
  const bundle = (live: boolean): FakeHandler => (q) => {
    if (q.table === "library_seats") return { data: [{ order_id: "o1", starts_at: past }] };
    if (q.table === "payment_orders") return { data: [{ id: "o1", status: "paid", live, metadata: {} }] };
    return undefined;
  };
  assert.equal((await readManagedSeats(db({ managed: firm }, bundle(true)).client, ACTOR)).body.seatRate, "firm_bundle");
  assert.equal((await changeSeat(db({ managed: firm }, bundle(true)).client, ACTOR, { action: "withdraw", seatId: SEAT })).body.seatRate, "firm_bundle");
  // a firm with no bundle, a test-mode bundle outside test mode: the ladder
  const none = db({ managed: firm }, (q) => (q.table === "library_seats" ? { data: [] } : undefined));
  assert.equal((await readManagedSeats(none.client, ACTOR)).body.seatRate, "ladder");
  assert.equal((await readManagedSeats(db({ managed: firm }, bundle(false)).client, ACTOR)).body.seatRate, "ladder");
  assert.equal((await readManagedSeats(db({ managed: firm }, bundle(false)).client, ACTOR, { testMode: true })).body.seatRate, "firm_bundle");
  // a company is never asked about a bundle
  const company = db({}, (q) => (q.table === "library_seats" ? { error: { code: "57014" } } : undefined));
  assert.equal((await readManagedSeats(company.client, ACTOR)).body.seatRate, "ladder");
  assert.equal(rpcs(company.log, "library_seats").length, 0);
  // a failed read: the seats still show, with no price
  const failed = await readManagedSeats(db({ managed: firm }, (q) => (q.table === "library_seats" ? { error: { code: "57014" } } : undefined)).client, ACTOR);
  assert.equal(failed.status, 200);
  assert.equal(failed.body.seatRate, null);
});

test("the seat screen: no price without the server's rate; a bundle firm reads 1,990, never the ladder", () => {
  const ui = readFileSync(new URL("../../components/payments/LibrarySeatsManager.tsx", import.meta.url), "utf8");
  assert.match(ui, /librarySeatsQuote\(overview\.held, count, rate \?\? "ladder"\)/);
  assert.match(ui, /\) : rate === null \? \(/);
  assert.match(ui, /LIBRARY_SEATS_PRICE_FAILED_AR/);
  assert.match(ui, /rate === "firm_bundle" \? \[LIBRARY_SEAT_BUNDLE_FIRM_AR\] : rate === "ladder" \? LIBRARY_SEAT_LADDER_AR : \[\]/);
  assert.match(ui, /librarySeatAboveMaxAr\(/);
});

test("staff: an owner's entity seats; no entity → 404; a bad id → 400", async () => {
  const s = db();
  const r = await readSeatsAsStaff(s.client, ACTOR);
  assert.equal(r.status, 200);
  assert.deepEqual(rpcs(s.log, "library_seats_overview")[0].payload, { p_kind: "firm", p_entity: "f1" });
  assert.equal((await readSeatsAsStaff(db({ managed: [] }).client, ACTOR)).status, 404);
  assert.equal((await readSeatsAsStaff(db().client, "nope")).status, 400);
});

test("wiring: the routes take the actor from the session and gate staff with payments.read", () => {
  const route = readFileSync(new URL("../../app/api/v1/library-seats/route.ts", import.meta.url), "utf8");
  assert.match(route, /readManagedSeats\(await createServiceClient\(\), user\.id, await seatPriceCtx\(\)\)/);
  assert.match(route, /changeSeat\(await createServiceClient\(\), user\.id, raw, await seatPriceCtx\(\)\)/);
  assert.match(route, /frozenAccountResponse\(user\)/);
  const staff = readFileSync(new URL("../../app/api/v1/admin/library-seats/route.ts", import.meta.url), "utf8");
  assert.match(staff, /requireStaff\("payments\.read", \{ area: "library" \}\)/);
});

test("wiring: the four seat pages, the sidebars, the route rules and the admin card", () => {
  for (const e of ["firm", "business", "government", "ngo"]) {
    const page = readFileSync(new URL(`../../app/dashboard/${e}/library-seats/page.tsx`, import.meta.url), "utf8");
    assert.match(page, new RegExp(`<LibrarySeatsManager backHref="/dashboard/${e}" />`));
  }
  const nav = readFileSync(new URL("../../constants/navigation.sidebars.business.ts", import.meta.url), "utf8") +
    readFileSync(new URL("../../constants/navigation.sidebars.legal.ts", import.meta.url), "utf8");
  for (const e of ["firm", "business", "government", "ngo"]) assert.ok(nav.includes(`href: "/dashboard/${e}/library-seats"`), e);
  const rules = readFileSync(new URL("../../constants/entityRouteAccess.ts", import.meta.url), "utf8");
  assert.match(rules, /path: "\/dashboard\/firm\/library-seats", match: "prefix", label: "مقاعد المكتبة", allowedRoles: \["managing_partner"\]/);
  assert.match(rules, /path: "\/dashboard\/business\/library-seats", match: "prefix", label: "مقاعد المكتبة", allowedRoles: \["owner"\]/);
  const admin = readFileSync(new URL("../../app/dashboard/admin/users/[id]/page.tsx", import.meta.url), "utf8");
  assert.match(admin, /<LibrarySeatsAdminCard userId=\{U\.id\} isDark=\{isDark\} card=\{card\} \/>/);
  const ui = readFileSync(new URL("../../components/payments/LibrarySeatsManager.tsx", import.meta.url), "utf8");
  // the browser never prices: the buy-more link carries the count only
  assert.match(ui, /href=\{librarySeatsCheckoutHref\(count\)\}/);
  assert.ok(!/gray-(50|100|200)\b/.test(ui), "no gray-50/100/200 (they turn into dark surfaces here)");
  for (const banned of ["تأمين", "تغطية", "تعويض"]) assert.ok(!ui.includes(banned));
});

test("after review: only the entity's own account buys extra seats (a firm's managing partner manages, never buys)", async () => {
  const owner = await readManagedSeats(db().client, ACTOR);
  assert.equal(owner.body.canBuy, true);
  const partner = await readManagedSeats(
    db({ managed: [{ entity_kind: "firm", entity_id: "f1", owner_user_id: "00000000-0000-0000-0000-0000000000f1" }] }).client,
    ACTOR,
  );
  assert.equal(partner.status, 200);
  assert.equal(partner.body.canBuy, false);
});

test("after review: the refusals name the reviewed rules (the firm account, one seat at a time, two changes)", async () => {
  const say = async (code: string) => String((await changeSeat(db({ assign: { ok: false, error: code } }).client, ACTOR, { action: "assign", seatId: SEAT, holderUserId: MEMBER })).body.error);
  assert.match(await say("not_eligible"), /حساب المكتب/);
  assert.match(await say("already_holds"), /المدة نفسها/);
  assert.match(await say("limit"), /مرتان/);
});

test("after review: the screen hides the buy block from a manager who cannot buy, and tags a test-mode seat", () => {
  const ui = readFileSync(new URL("../../components/payments/LibrarySeatsManager.tsx", import.meta.url), "utf8");
  assert.match(ui, /\{!canBuy \? \(/);
  assert.match(ui, /seat\.test \?/);
  assert.match(ui, /تجريبي/);
});
