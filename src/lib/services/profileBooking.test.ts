/**
 * profileBooking.test.ts — l26 task 14 (owner decision 2026-12-04): booking a
 * lawyer from his own shared profile link (/lawyers/[slug]). The server half,
 * with a fake service client (no network):
 *   - the POST's `lawyer=<id>` is honoured only for a lawyer who is verified,
 *     listed (marketplace_visible) and accepting clients — anything else is
 *     ONE 422, «هذا المحامي لا يستقبل طلبات حالياً»;
 *   - the request is assigned to him in service_requests.assigned_to — the
 *     column the phase-3 trigger copies into consultations.lawyer_user_id,
 *     which the lawyer's consultations list reads (Docker proof:
 *     supabase/tests/rls/l26_profile_booking.test.sql);
 *   - the admins are told through library_monitor_notify_admins.
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/services/profileBooking.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  PROFILE_BOOKING_CHECK_FAILED_AR,
  PROFILE_BOOKING_CONSULTATION_ONLY_AR,
  PROFILE_BOOKING_REFUSED_AR,
  PROFILE_BOOKING_VIA,
  assignProfileBooking,
  isProfileBookingLink,
  notifyAdminsOfProfileBooking,
  profileBookingAdminNotice,
  profileBookingHref,
  profileBookingLawyer,
  profileBookingRefusal,
} from "./profileBooking.ts";

const LAWYER = "11111111-1111-4111-8111-111111111111";
const CLIENT = "22222222-2222-4222-8222-222222222222";

type Op = [string, ...unknown[]];
type Query = { table: string; ops: Op[] };
type Rpc = { fn: string; args: unknown };
type Reply = { data: unknown; error: { code?: string; message?: string } | null };

/** A chainable fake of the supabase-js query builder: records every call, answers `reply(table)`. */
function fakeAdmin(reply: (q: Query) => Reply | Promise<Reply>, rpcReply: Reply = { data: null, error: null }) {
  const queries: Query[] = [];
  const rpcs: Rpc[] = [];
  const from = (table: string) => {
    const q: Query = { table, ops: [] };
    queries.push(q);
    const builder: Record<string, unknown> = {};
    for (const m of ["select", "update", "insert", "eq", "neq", "is", "in"]) {
      builder[m] = (...args: unknown[]) => { q.ops.push([m, ...args]); return builder; };
    }
    for (const m of ["maybeSingle", "single"]) {
      builder[m] = async () => { q.ops.push([m]); return reply(q); };
    }
    return builder;
  };
  const rpc = async (fn: string, args: unknown) => { rpcs.push({ fn, args }); return rpcReply; };
  return { client: { from, rpc } as never, queries, rpcs };
}

/** The row the eligibility read returns for a lawyer who takes bookings; override one flag at a time. */
function lawyerRow(lp: Record<string, unknown> = {}, top: Record<string, unknown> = {}) {
  return {
    id: LAWYER,
    user_type: "lawyer",
    lawyer_profiles: {
      verification_status: "verified",
      marketplace_visible: true,
      is_accepting_clients: true,
      practice_kind: "advocate",
      ...lp,
    },
    ...top,
  };
}

const quiet = <T>(fn: () => Promise<T>): Promise<T> => {
  const orig = console.error;
  console.error = () => {};
  return fn().finally(() => { console.error = orig; });
};

// ── only the profile link's buttons name the lawyer ──────────────────────────

test("the profile page's intake link carries the lawyer, the service and the profile marker", () => {
  assert.equal(PROFILE_BOOKING_VIA, "profile");
  assert.equal(profileBookingHref(LAWYER), `/dashboard/client/consultation/new?lawyer=${LAWYER}&via=profile`);
  assert.equal(
    profileBookingHref(LAWYER, "svc-1"),
    `/dashboard/client/consultation/new?lawyer=${LAWYER}&service=svc-1&via=profile`,
  );
  // ids are encoded
  assert.equal(profileBookingHref("a b&c"), "/dashboard/client/consultation/new?lawyer=a+b%26c&via=profile");
});

test("the wizard names the lawyer to the server only from a profile link (not find-lawyer's plain ?lawyer=)", () => {
  assert.equal(isProfileBookingLink(new URLSearchParams(`lawyer=${LAWYER}&via=profile`)), true);
  assert.equal(isProfileBookingLink(new URLSearchParams(`lawyer=${LAWYER}`)), false);
  assert.equal(isProfileBookingLink(new URLSearchParams(`lawyer=${LAWYER}&via=directory`)), false);
  assert.equal(isProfileBookingLink(new URLSearchParams("via=profile")), false, "no lawyer, no profile booking");
  assert.equal(isProfileBookingLink(null), false);
});

// ── which bodies ask for a lawyer at all ─────────────────────────────────────

test("a body without `lawyer` is not a profile booking — the existing request flow is untouched", () => {
  assert.deepEqual(profileBookingLawyer({ title: "x" }), { requested: false });
  assert.deepEqual(profileBookingLawyer({ lawyer: null }), { requested: false });
  assert.deepEqual(profileBookingLawyer({ lawyer: undefined }), { requested: false });
  assert.deepEqual(profileBookingLawyer({ lawyer: LAWYER }), { requested: true, lawyer: LAWYER });
  // anything else present is a request to be checked (and refused), never ignored
  assert.deepEqual(profileBookingLawyer({ lawyer: "" }), { requested: true, lawyer: "" });
  assert.deepEqual(profileBookingLawyer({ lawyer: 7 }), { requested: true, lawyer: 7 });
});

// ── eligibility: verified + marketplace_visible + is_accepting_clients ───────

test("an eligible lawyer passes: verified, listed and accepting clients", async () => {
  const f = fakeAdmin(() => ({ data: lawyerRow(), error: null }));
  const refusal = await profileBookingRefusal(f.client, { lawyer: LAWYER, requestType: "consultation" });
  assert.equal(refusal, null);
  // the read is the service client's, by the lawyer's profiles.id, through the lawyer_profiles row
  assert.equal(f.queries.length, 1);
  assert.equal(f.queries[0].table, "profiles");
  const select = f.queries[0].ops.find((o) => o[0] === "select")?.[1] as string;
  assert.match(select, /lawyer_profiles!inner\(/);
  for (const col of ["verification_status", "marketplace_visible", "is_accepting_clients", "practice_kind"]) {
    assert.ok(select.includes(col), col);
  }
  assert.deepEqual(f.queries[0].ops.find((o) => o[0] === "eq"), ["eq", "id", LAWYER]);
});

for (const [label, lp, top] of [
  ["not verified (pending)", { verification_status: "pending" }, {}],
  ["verification rejected", { verification_status: "rejected" }, {}],
  ["not listed (marketplace_visible false)", { marketplace_visible: false }, {}],
  ["marketplace_visible null", { marketplace_visible: null }, {}],
  ["not accepting clients", { is_accepting_clients: false }, {}],
  ["is_accepting_clients null", { is_accepting_clients: null }, {}],
  ["a legal consultant (not on the public profile gate)", { practice_kind: "consultant" }, {}],
  ["not a lawyer account", {}, { user_type: "individual" }],
  ["a row for another id", {}, { id: CLIENT }],
] as const) {
  test(`422 «${PROFILE_BOOKING_REFUSED_AR}» — ${label}`, async () => {
    const f = fakeAdmin(() => ({ data: lawyerRow(lp, top), error: null }));
    const refusal = await profileBookingRefusal(f.client, { lawyer: LAWYER, requestType: "consultation" });
    assert.deepEqual(refusal, { status: 422, error: "هذا المحامي لا يستقبل طلبات حالياً" });
  });
}

test("422 — no such lawyer (no row), and an embed that came back empty", async () => {
  for (const data of [null, { id: LAWYER, user_type: "lawyer", lawyer_profiles: null }, { id: LAWYER, user_type: "lawyer", lawyer_profiles: [] }]) {
    const f = fakeAdmin(() => ({ data, error: null }));
    assert.deepEqual(
      await profileBookingRefusal(f.client, { lawyer: LAWYER, requestType: "consultation" }),
      { status: 422, error: PROFILE_BOOKING_REFUSED_AR },
    );
  }
});

test("an embed returned as a one-element array is read like an object", async () => {
  const row = lawyerRow();
  const f = fakeAdmin(() => ({ data: { ...row, lawyer_profiles: [row.lawyer_profiles] }, error: null }));
  assert.equal(await profileBookingRefusal(f.client, { lawyer: LAWYER, requestType: "consultation" }), null);
});

test("422 without a database read — the id is not a profiles.id uuid (a slug, empty, a number)", async () => {
  for (const lawyer of ["some-lawyer-slug", "", 7, "not-a-uuid-at-all-0000-000000000000"]) {
    const f = fakeAdmin(() => { throw new Error("must not read"); });
    assert.deepEqual(
      await profileBookingRefusal(f.client, { lawyer, requestType: "consultation" }),
      { status: 422, error: PROFILE_BOOKING_REFUSED_AR },
    );
    assert.equal(f.queries.length, 0);
  }
});

test("400 — only a consultation may be booked this way (no new path to assign cases)", async () => {
  for (const requestType of ["service", "case", "contract"]) {
    const f = fakeAdmin(() => ({ data: lawyerRow(), error: null }));
    assert.deepEqual(
      await profileBookingRefusal(f.client, { lawyer: LAWYER, requestType }),
      { status: 400, error: PROFILE_BOOKING_CONSULTATION_ONLY_AR },
    );
    assert.equal(f.queries.length, 0);
  }
});

test("a failed read fails CLOSED: 503, never a pass", async () => {
  const f = fakeAdmin(() => ({ data: null, error: { code: "PGRST000", message: "down" } }));
  const refusal = await quiet(() => profileBookingRefusal(f.client, { lawyer: LAWYER, requestType: "consultation" }));
  assert.deepEqual(refusal, { status: 503, error: PROFILE_BOOKING_CHECK_FAILED_AR });
  const thrown = fakeAdmin(() => { throw new Error("socket hang up"); });
  assert.deepEqual(
    await quiet(() => profileBookingRefusal(thrown.client, { lawyer: LAWYER, requestType: "consultation" })),
    { status: 503, error: PROFILE_BOOKING_CHECK_FAILED_AR },
  );
});

// ── the assignment ───────────────────────────────────────────────────────────

test("the request is assigned to the lawyer in service_requests.assigned_to — the requester's own, still unassigned row", async () => {
  const assigned = { id: "CON-ABC", assigned_to: LAWYER, requester_user_id: CLIENT, status: "pending_assignment" };
  const f = fakeAdmin(() => ({ data: assigned, error: null }));
  const row = await assignProfileBooking(f.client, {
    requestId: "CON-ABC", lawyerId: LAWYER, requesterId: CLIENT, nowIso: "2026-12-05T10:00:00.000Z",
  });
  assert.deepEqual(row, assigned);
  assert.equal(f.queries.length, 1);
  const q = f.queries[0];
  assert.equal(q.table, "service_requests");
  // assigned_to + updated_at only: the status stays (the client's WhatsApp
  // webhook keys off it, as in marketplace_assign_lawyer)
  assert.deepEqual(q.ops.find((o) => o[0] === "update"), ["update", { assigned_to: LAWYER, updated_at: "2026-12-05T10:00:00.000Z" }]);
  assert.deepEqual(q.ops.filter((o) => o[0] === "eq"), [["eq", "id", "CON-ABC"], ["eq", "requester_user_id", CLIENT]]);
  assert.deepEqual(q.ops.find((o) => o[0] === "is"), ["is", "assigned_to", null]);
});

test("a failed or empty assignment answers null (the request stays in the office queue), never throws", async () => {
  const failed = fakeAdmin(() => ({ data: null, error: { code: "42501", message: "denied" } }));
  assert.equal(await quiet(() => assignProfileBooking(failed.client, { requestId: "R", lawyerId: LAWYER, requesterId: CLIENT, nowIso: "t" })), null);
  const none = fakeAdmin(() => ({ data: null, error: null }));
  assert.equal(await quiet(() => assignProfileBooking(none.client, { requestId: "R", lawyerId: LAWYER, requesterId: CLIENT, nowIso: "t" })), null);
  const thrown = fakeAdmin(() => { throw new Error("socket hang up"); });
  assert.equal(await quiet(() => assignProfileBooking(thrown.client, { requestId: "R", lawyerId: LAWYER, requesterId: CLIENT, nowIso: "t" })), null);
});

// ── the admins' bell ─────────────────────────────────────────────────────────

test("the admins are notified through library_monitor_notify_admins, with the order's reference and the next step", async () => {
  const f = fakeAdmin(() => ({ data: null, error: null }));
  await notifyAdminsOfProfileBooking(f.client, profileBookingAdminNotice("CON-MTJFH6ZF-B5OQ", true));
  assert.equal(f.rpcs.length, 1);
  assert.equal(f.rpcs[0].fn, "library_monitor_notify_admins");
  const args = f.rpcs[0].args as { p_title: string; p_body: string; p_href: string };
  assert.deepEqual(Object.keys(args).sort(), ["p_body", "p_href", "p_title"]);
  assert.equal(args.p_href, "/dashboard/admin/service-orders");
  assert.ok(args.p_body.includes("CON-MTJFH6ZF-B5OQ"));
  assert.match(args.p_body, /أُسند/);
  assert.match(args.p_body, /رابط السداد الرسمي/);
  assert.doesNotMatch(args.p_title + args.p_body, /n8n|P-10/);
});

test("an assignment that failed still reaches the admins, saying it was not assigned", () => {
  const n = profileBookingAdminNotice("CON-X", false);
  assert.match(n.body, /لم يُسنَد/);
  assert.match(n.body, /رابط السداد الرسمي/);
});

test("a failed bell never throws (the booking stands)", async () => {
  const f = fakeAdmin(() => ({ data: null, error: null }), { data: null, error: { code: "42883", message: "missing" } });
  await quiet(() => notifyAdminsOfProfileBooking(f.client, profileBookingAdminNotice("R", true)));
  const thrown = { client: { rpc: async () => { throw new Error("down"); } } as never };
  await quiet(() => notifyAdminsOfProfileBooking(thrown.client, profileBookingAdminNotice("R", true)));
});
