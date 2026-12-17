/**
 * Marketing role unlock (2026-12-07): the one rule every site outside the
 * admin console asks — may this account act as platform staff? A `marketing`
 * account is an admin (profiles.user_type 'admin', so it can sign in to the
 * console and run outreach), but outside the console it is an ordinary
 * signed-in account. Every other role keeps today's reach.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTS_AS_PLATFORM_STAFF, type StaffRole } from "./staffRoles.ts";
import {
  platformStaffStanding,
  platformStaffStandingWith,
  staffAwareUserType,
  type PlatformStaffReads,
} from "./platformStaff.ts";

const ROLES: StaffRole[] = ["super_admin", "operations", "auditor", "partner_ops", "marketing"];

test("ACTS_AS_PLATFORM_STAFF: every role but marketing acts as platform staff outside the console", () => {
  assert.deepEqual(Object.keys(ACTS_AS_PLATFORM_STAFF).sort(), [...ROLES].sort());
  for (const role of ROLES) assert.equal(ACTS_AS_PLATFORM_STAFF[role], role !== "marketing", role);
  assert.ok(Object.isFrozen(ACTS_AS_PLATFORM_STAFF), "the table cannot be changed at runtime");
});

test("platformStaffStanding: only an admin can be staff; marketing never is", () => {
  const base = { tableMissing: false, readFailed: false };
  for (const role of ["super_admin", "operations", "auditor", "partner_ops"]) {
    assert.equal(platformStaffStanding({ isAdmin: true, role, ...base }), "staff", role);
    assert.equal(platformStaffStanding({ isAdmin: false, role, ...base }), "not_staff", `${role} on a non-admin account`);
  }
  assert.equal(platformStaffStanding({ isAdmin: true, role: "marketing", ...base }), "not_staff");
  assert.equal(platformStaffStanding({ isAdmin: false, role: "marketing", ...base }), "not_staff");
});

test("platformStaffStanding: an admin with no row is an auditor (staff), as requireStaff has always read it", () => {
  assert.equal(platformStaffStanding({ isAdmin: true, role: null, tableMissing: false, readFailed: false }), "staff");
  assert.equal(platformStaffStanding({ isAdmin: true, role: "Marketing", tableMissing: false, readFailed: false }), "staff",
    "a value outside the union reads as auditor, like staffDecision");
});

test("platformStaffStanding: table missing keeps today's rule; a failed read is unavailable, never staff", () => {
  assert.equal(platformStaffStanding({ isAdmin: true, role: null, tableMissing: true, readFailed: false }), "staff");
  assert.equal(platformStaffStanding({ isAdmin: true, role: null, tableMissing: false, readFailed: true }), "unavailable");
  assert.equal(platformStaffStanding({ isAdmin: false, role: null, tableMissing: false, readFailed: true }), "not_staff",
    "a non-admin is never staff, whatever the role read did");
});

test("staffAwareUserType: a marketing account outside the console has no account type ('')", () => {
  assert.equal(staffAwareUserType("admin", "staff"), "admin");
  assert.equal(staffAwareUserType("admin", "not_staff"), "");
  assert.equal(staffAwareUserType("admin", "unavailable"), "");
  for (const t of ["lawyer", "firm", "client", "corporate", "individual", ""]) {
    for (const s of ["staff", "not_staff", "unavailable"] as const) assert.equal(staffAwareUserType(t, s), t, `${t}/${s}`);
  }
});

function reads(opts: {
  userType?: string | null;
  typeFailed?: boolean;
  role?: unknown;
  tableMissing?: boolean;
  readFailed?: boolean;
}): PlatformStaffReads & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async userType(id) {
      calls.push(`type:${id}`);
      return opts.typeFailed ? { userType: null, failed: true } : { userType: opts.userType ?? null, failed: false };
    },
    async staffRole(id) {
      calls.push(`role:${id}`);
      return { role: opts.role ?? null, tableMissing: opts.tableMissing === true, readFailed: opts.readFailed === true };
    },
  };
}

test("platformStaffStandingWith: reads the type, then the role only for an admin", async () => {
  const lawyer = reads({ userType: "lawyer" });
  assert.equal(await platformStaffStandingWith(lawyer, "u1"), "not_staff");
  assert.deepEqual(lawyer.calls, ["type:u1"], "no role read for a non-admin");

  const sa = reads({ userType: "admin", role: "super_admin" });
  assert.equal(await platformStaffStandingWith(sa, "u2"), "staff");
  assert.deepEqual(sa.calls, ["type:u2", "role:u2"]);

  assert.equal(await platformStaffStandingWith(reads({ userType: "admin", role: "marketing" }), "u3"), "not_staff");
  assert.equal(await platformStaffStandingWith(reads({ userType: "admin", role: "partner_ops" }), "u3"), "staff");
  assert.equal(await platformStaffStandingWith(reads({ userType: "admin", readFailed: true }), "u3"), "unavailable");
  assert.equal(await platformStaffStandingWith(reads({ userType: "admin", tableMissing: true }), "u3"), "staff");
});

test("platformStaffStandingWith: a known type skips the profile read; a null id or no profile is not staff", async () => {
  const known = reads({ role: "marketing" });
  assert.equal(await platformStaffStandingWith(known, "u4", "admin"), "not_staff");
  assert.deepEqual(known.calls, ["role:u4"], "the caller already read profiles.user_type");

  const knownLawyer = reads({});
  assert.equal(await platformStaffStandingWith(knownLawyer, "u5", "lawyer"), "not_staff");
  assert.deepEqual(knownLawyer.calls, [], "nothing to read for a known non-admin");

  const none = reads({});
  assert.equal(await platformStaffStandingWith(none, null), "not_staff");
  assert.deepEqual(none.calls, []);
  assert.equal(await platformStaffStandingWith(reads({ userType: null }), "u6"), "not_staff");
});

test("platformStaffStandingWith: a failed profile read is unavailable; a throwing read never escapes", async () => {
  assert.equal(await platformStaffStandingWith(reads({ typeFailed: true }), "u7"), "unavailable");
  const throwing: PlatformStaffReads = {
    async userType() { throw new Error("boom"); },
    async staffRole() { throw new Error("boom"); },
  };
  assert.equal(await platformStaffStandingWith(throwing, "u8"), "unavailable");
  assert.equal(await platformStaffStandingWith(throwing, "u8", "admin"), "unavailable");
});

// ── the reads over a client (the server's service client, or a test fake) ────
import { fakeDb, has } from "../payments/fakeDb.test-helper.ts";
import { readStaffRoleWith, staffAwareUserTypeWith, staffReadsFrom } from "./platformStaff.ts";

const U = "00000000-0000-0000-0000-0000000c0001";

function staffDb(opts: { userType?: string | null; role?: string | null; profileError?: string; roleError?: string }) {
  return fakeDb((q) => {
    if (q.table === "profiles") {
      return opts.profileError ? { error: { code: opts.profileError, message: "x" } } : { data: opts.userType ? { user_type: opts.userType } : null };
    }
    if (q.table === "platform_staff") {
      return opts.roleError ? { error: { code: opts.roleError, message: "x" } } : { data: opts.role ? { staff_role: opts.role } : null };
    }
    return { data: null };
  });
}

test("readStaffRoleWith: requireStaff's own read — the row's role, no row, table missing, a failed read", async () => {
  const ok = staffDb({ role: "marketing" });
  assert.deepEqual(await readStaffRoleWith(ok.client, U), { role: "marketing", tableMissing: false, readFailed: false, extra: undefined, revoked: undefined });
  assert.equal(ok.log.length, 1);
  assert.equal(ok.log[0].table, "platform_staff");
  assert.ok(has(ok.log[0], "eq", "user_id", U), "keyed on the user only");
  assert.deepEqual(await readStaffRoleWith(staffDb({}).client, U), { role: null, tableMissing: false, readFailed: false, extra: undefined, revoked: undefined });
  for (const code of ["42P01", "PGRST205"]) {
    assert.deepEqual(await readStaffRoleWith(staffDb({ roleError: code }).client, U), { role: null, tableMissing: true, readFailed: false }, code);
  }
  assert.deepEqual(await readStaffRoleWith(staffDb({ roleError: "57014" }).client, U), { role: null, tableMissing: false, readFailed: true });
  const throwing = { from() { throw new Error("down"); } } as never;
  assert.deepEqual(await readStaffRoleWith(throwing, U), { role: null, tableMissing: false, readFailed: true });
});

test("staffReadsFrom + platformStaffStandingWith: marketing is not staff; every other role keeps its reach", async () => {
  for (const role of ["super_admin", "operations", "auditor", "partner_ops", null]) {
    assert.equal(await platformStaffStandingWith(staffReadsFrom(staffDb({ userType: "admin", role }).client), U), "staff", String(role));
  }
  assert.equal(await platformStaffStandingWith(staffReadsFrom(staffDb({ userType: "admin", role: "marketing" }).client), U), "not_staff");
  assert.equal(await platformStaffStandingWith(staffReadsFrom(staffDb({ userType: "lawyer", role: "super_admin" }).client), U), "not_staff",
    "a leftover row on a non-admin account grants nothing (public.staff_role() ignores it too)");
  assert.equal(await platformStaffStandingWith(staffReadsFrom(staffDb({ profileError: "57014" }).client), U), "unavailable");
  assert.equal(await platformStaffStandingWith(staffReadsFrom(staffDb({ userType: "admin", roleError: "57014" }).client), U), "unavailable");
  assert.equal(await platformStaffStandingWith(staffReadsFrom(staffDb({ userType: "admin", roleError: "42P01" }).client), U), "staff",
    "platform_staff missing: today's rule");
});

test("staffAwareUserTypeWith: the type a gate outside the console sees — '' for marketing and for an unread role", async () => {
  assert.equal(await staffAwareUserTypeWith(staffDb({ role: "marketing" }).client, U, "admin"), "");
  assert.equal(await staffAwareUserTypeWith(staffDb({ role: "operations" }).client, U, "admin"), "admin");
  assert.equal(await staffAwareUserTypeWith(staffDb({}).client, U, "admin"), "admin", "no row: auditor");
  assert.equal(await staffAwareUserTypeWith(staffDb({ roleError: "57014" }).client, U, "admin"), "");
  const lawyer = staffDb({ role: "super_admin" });
  assert.equal(await staffAwareUserTypeWith(lawyer.client, U, "lawyer"), "lawyer");
  assert.equal(lawyer.log.length, 0, "a non-admin type is never looked up");
});

// ── assertRole's decision (src/lib/auth/assertRole.ts) ──────────────────────
import { roleGateOutcome } from "./platformStaff.ts";

test("roleGateOutcome: platform staff passes every role list as 'admin', as before", () => {
  for (const allowed of [undefined, [], ["lawyer", "firm"], ["corporate"], ["admin"]]) {
    assert.deepEqual(roleGateOutcome({ userType: "admin", standing: "staff", allowed }), { ok: true, userType: "admin" }, JSON.stringify(allowed));
  }
});

test("roleGateOutcome: a marketing account is an account with no type ('') — no role list, not even ['admin'], lets it in", () => {
  assert.deepEqual(roleGateOutcome({ userType: "admin", standing: "not_staff" }), { ok: true, userType: "" });
  assert.deepEqual(roleGateOutcome({ userType: "admin", standing: "not_staff", allowed: [] }), { ok: true, userType: "" });
  for (const allowed of [["lawyer", "firm"], ["corporate"], ["firm"], ["admin"], ["lawyer", "admin"]]) {
    assert.deepEqual(roleGateOutcome({ userType: "admin", standing: "not_staff", allowed }), { ok: false, reason: "role" }, JSON.stringify(allowed));
  }
});

test("roleGateOutcome: an admin whose role could not be read is refused as unavailable (a 503), list or no list", () => {
  for (const allowed of [undefined, ["lawyer"], ["admin"]]) {
    assert.deepEqual(roleGateOutcome({ userType: "admin", standing: "unavailable", allowed }), { ok: false, reason: "unavailable" });
  }
});

test("roleGateOutcome: every other account is unchanged", () => {
  assert.deepEqual(roleGateOutcome({ userType: "lawyer", standing: null, allowed: ["lawyer", "firm"] }), { ok: true, userType: "lawyer" });
  assert.deepEqual(roleGateOutcome({ userType: "client", standing: null, allowed: ["lawyer", "firm"] }), { ok: false, reason: "role" });
  assert.deepEqual(roleGateOutcome({ userType: "client", standing: null }), { ok: true, userType: "client" });
  assert.deepEqual(roleGateOutcome({ userType: "", standing: null }), { ok: true, userType: "" }, "no profile type, no list: as before");
  assert.deepEqual(roleGateOutcome({ userType: "", standing: null, allowed: ["lawyer"] }), { ok: false, reason: "role" });
});
