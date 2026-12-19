import test from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FIRM_CHECK_FAILED_AR, PRIVATE_CASE_NOTE_AR, resolveCaseFileFirmId, resolveCaseRowFirmId, resolveCaseTeamFirmId, resolveFirmVisibilityFirmId } from "./_resolveFirmVisibility.ts";

/**
 * Stubs the two-query shape `resolveFirmVisibilityFirmId` issues:
 *   supabase.from("service_requests").select(...).eq("id", caseId).maybeSingle()
 *   supabase.from("firm_members").select(...).eq("user_id", ...).eq("status", "active")[.eq("firm_id", ...)].limit(1).maybeSingle()
 *
 * `firmMembersRow` may be a function of the recorded `eq(...)` calls so a
 * test can assert the resolver filtered by the case's firm (or deliberately
 * did NOT), rather than just canning a fixed response regardless of the
 * query actually built.
 */
interface Call {
  table: string;
  eqCalls: Array<[string, unknown]>;
}

function makeStub(opts: {
  serviceRequests: { data: unknown; error: unknown };
  firmMembers: (eqCalls: Array<[string, unknown]>) => { data: unknown; error: unknown };
  /** the firm the caller owns, if any */
  ownFirm?: { data: unknown; error: unknown };
}) {
  const calls: Call[] = [];

  function chainFor(table: string, resolve: (eqCalls: Array<[string, unknown]>) => { data: unknown; error: unknown }) {
    const eqCalls: Array<[string, unknown]> = [];
    const chain = {
      select() {
        return chain;
      },
      eq(col: string, val: unknown) {
        eqCalls.push([col, val]);
        return chain;
      },
      limit() {
        return chain;
      },
      async maybeSingle() {
        calls.push({ table, eqCalls: [...eqCalls] });
        return resolve(eqCalls);
      },
    };
    return chain;
  }

  const supabase = {
    from(table: string) {
      if (table === "service_requests") {
        return chainFor(table, () => opts.serviceRequests);
      }
      if (table === "firm_members") {
        return chainFor(table, (eqCalls) => opts.firmMembers(eqCalls));
      }
      if (table === "firm_profiles") {
        return chainFor(table, () => opts.ownFirm ?? { data: null, error: null });
      }
      throw new Error(`unexpected table in stub: ${table}`);
    },
  };

  return { supabase: supabase as unknown as SupabaseClient, calls };
}

test("resolveFirmVisibilityFirmId: case belongs to firm A, caller active only in firm B -> refused", async () => {
  const { supabase, calls } = makeStub({
    serviceRequests: { data: { firm_id: "firm-A" }, error: null },
    // caller is only active in firm B, so a query filtered to firm-A finds nothing.
    firmMembers: (eqCalls) => {
      const wantsA = eqCalls.some(([col, val]) => col === "firm_id" && val === "firm-A");
      return wantsA ? { data: null, error: null } : { data: { firm_id: "firm-B" }, error: null };
    },
  });

  const result = await resolveFirmVisibilityFirmId(supabase, "user-1", "case-1");
  assert.ok("error" in result, "expected a refusal, not a firm_id");
  const firmMembersCall = calls.find((c) => c.table === "firm_members");
  assert.ok(firmMembersCall, "firm_members should have been queried");
  assert.ok(
    firmMembersCall!.eqCalls.some(([col, val]) => col === "firm_id" && val === "firm-A"),
    "the membership lookup must be filtered to the case's own firm (A), not left unfiltered",
  );
});

test("resolveFirmVisibilityFirmId: case belongs to firm A, caller active in both A and B -> resolves to A", async () => {
  const { supabase } = makeStub({
    serviceRequests: { data: { firm_id: "firm-A" }, error: null },
    firmMembers: (eqCalls) => {
      const wantsA = eqCalls.some(([col, val]) => col === "firm_id" && val === "firm-A");
      // The caller has an active row in both firms; a query filtered to A finds it.
      return wantsA ? { data: { firm_id: "firm-A" }, error: null } : { data: { firm_id: "firm-B" }, error: null };
    },
  });

  const result = await resolveFirmVisibilityFirmId(supabase, "user-1", "case-1");
  assert.deepEqual(result, { firmId: "firm-A" });
});

test("resolveFirmVisibilityFirmId: case unreadable (RLS hid it / not found) -> refused, never falls back to an unfiltered pick", async () => {
  const { supabase, calls } = makeStub({
    serviceRequests: { data: null, error: null },
    firmMembers: () => {
      throw new Error("firm_members must not be queried when the case itself could not be confirmed");
    },
  });

  const result = await resolveFirmVisibilityFirmId(supabase, "user-1", "case-1");
  assert.ok("error" in result, "expected a refusal");
  assert.equal(calls.some((c) => c.table === "firm_members"), false, "firm_members was queried despite an unreadable case");
});

test("resolveFirmVisibilityFirmId: case unreadable due to a query error -> refused the same way (fail closed, not open)", async () => {
  const { supabase, calls } = makeStub({
    serviceRequests: { data: null, error: { message: "boom", code: "500" } },
    firmMembers: () => {
      throw new Error("firm_members must not be queried when the case lookup errored");
    },
  });

  const result = await resolveFirmVisibilityFirmId(supabase, "user-1", "case-1");
  assert.ok("error" in result, "expected a refusal");
  assert.equal(calls.some((c) => c.table === "firm_members"), false);
});

// Owner v10 (19 Dec 2026), R30 Q17: a case with no firm is not the office's, so
// neither is a note on it. It used to fall back to the writer's own firm.
test("resolveFirmVisibilityFirmId: a case with no firm -> refused, whatever firm the caller is in", async () => {
  const { supabase, calls } = makeStub({
    serviceRequests: { data: { firm_id: null }, error: null },
    firmMembers: () => { throw new Error("no membership is asked for a case with no firm"); },
  });
  assert.deepEqual(await resolveFirmVisibilityFirmId(supabase, "user-1", "case-1"), { error: PRIVATE_CASE_NOTE_AR });
  assert.equal(calls.some((c) => c.table === "firm_members"), false);
});

test("resolveFirmVisibilityFirmId: … except the firm account's own, whose notes stay the office's", async () => {
  const own = makeStub({
    serviceRequests: { data: { firm_id: null }, error: null },
    firmMembers: () => { throw new Error("not reached"); },
    ownFirm: { data: { id: "firm-A" }, error: null },
  });
  assert.deepEqual(await resolveFirmVisibilityFirmId(own.supabase, "user-1", "case-1"), { firmId: "firm-A" });
  const failed = makeStub({
    serviceRequests: { data: { firm_id: null }, error: null },
    firmMembers: () => { throw new Error("not reached"); },
    ownFirm: { data: null, error: { message: "boom", code: "500" } },
  });
  assert.deepEqual(await resolveFirmVisibilityFirmId(failed.supabase, "user-1", "case-1"), { error: FIRM_CHECK_FAILED_AR, status: 500 });
});

test("resolveCaseTeamFirmId: firm case, caller active in that firm -> resolves to the case's firm", async () => {
  const { supabase, calls } = makeStub({
    serviceRequests: { data: { firm_id: "firm-A" }, error: null },
    firmMembers: (eqCalls) => {
      const wantsA = eqCalls.some(([col, val]) => col === "firm_id" && val === "firm-A");
      return wantsA ? { data: { firm_id: "firm-A" }, error: null } : { data: { firm_id: "firm-B" }, error: null };
    },
  });

  const result = await resolveCaseTeamFirmId(supabase, "user-1", "case-1");
  assert.deepEqual(result, { firmId: "firm-A" });
  const firmMembersCall = calls.find((c) => c.table === "firm_members");
  assert.ok(firmMembersCall!.eqCalls.some(([col, val]) => col === "firm_id" && val === "firm-A"));
});

test("resolveCaseTeamFirmId: solo case -> refused, with NO fallback to the caller's own firm", async () => {
  const { supabase, calls } = makeStub({
    serviceRequests: { data: { firm_id: null }, error: null },
    firmMembers: () => {
      throw new Error("firm_members must not be queried for a firm-less case: it has no team");
    },
  });

  const result = await resolveCaseTeamFirmId(supabase, "user-1", "case-1");
  assert.ok("error" in result, "a firm-less case has no team");
  assert.doesNotMatch(result.error, /شاركها/, "nor is it shared with the office");
  assert.equal(calls.some((c) => c.table === "firm_members"), false);
});

test("resolveCaseTeamFirmId: firm case, caller not active in that firm -> refused", async () => {
  const { supabase } = makeStub({
    serviceRequests: { data: { firm_id: "firm-A" }, error: null },
    firmMembers: (eqCalls) => {
      const wantsA = eqCalls.some(([col, val]) => col === "firm_id" && val === "firm-A");
      return wantsA ? { data: null, error: null } : { data: { firm_id: "firm-B" }, error: null };
    },
  });

  const result = await resolveCaseTeamFirmId(supabase, "user-1", "case-1");
  assert.ok("error" in result);
});

test("resolveCaseTeamFirmId: case unreadable -> refused (fail closed)", async () => {
  const { supabase } = makeStub({
    serviceRequests: { data: null, error: { message: "boom", code: "500" } },
    firmMembers: () => {
      throw new Error("firm_members must not be queried when the case lookup errored");
    },
  });

  const result = await resolveCaseTeamFirmId(supabase, "user-1", "case-1");
  assert.ok("error" in result);
});

// ── Profile audit 2026-12-10, Wave 3: A-33 (a failed read is not «not a member») ──

test("A-33: a failed membership read is a 500 failure, not «لست عضوًا»", async () => {
  const { supabase } = makeStub({
    serviceRequests: { data: { firm_id: "firm-A" }, error: null },
    firmMembers: () => ({ data: null, error: { message: "boom", code: "500" } }),
  });
  const firm = await resolveFirmVisibilityFirmId(supabase, "user-1", "case-1");
  assert.ok("error" in firm);
  assert.equal(firm.status, 500);
  assert.equal(firm.error, FIRM_CHECK_FAILED_AR);
  const team = await resolveCaseTeamFirmId(supabase, "user-1", "case-1");
  assert.ok("error" in team);
  assert.equal(team.status, 500);
});

test("A-33: a case read that errored is 500; a case that is simply not there stays a 400 refusal", async () => {
  const errored = makeStub({
    serviceRequests: { data: null, error: { message: "boom", code: "500" } },
    firmMembers: () => { throw new Error("not reached"); },
  });
  const a = await resolveFirmVisibilityFirmId(errored.supabase, "user-1", "case-1");
  assert.ok("error" in a && a.status === 500);
  const hidden = makeStub({
    serviceRequests: { data: null, error: null },
    firmMembers: () => { throw new Error("not reached"); },
  });
  const b = await resolveFirmVisibilityFirmId(hidden.supabase, "user-1", "case-1");
  assert.ok("error" in b && b.status === undefined);
});

// ── A-39: a court row on a case follows the case's firm ──

test("A-39: case in firm A, caller active in A and B → A (filtered by the case's firm)", async () => {
  const { supabase, calls } = makeStub({
    serviceRequests: { data: null, error: null },
    firmMembers: (eq) => (eq.some(([c, v]) => c === "firm_id" && v === "firm-A")
      ? { data: { firm_id: "firm-A" }, error: null }
      : { data: { firm_id: "firm-B" }, error: null }),
  });
  assert.deepEqual(await resolveCaseRowFirmId(supabase, "user-1", "firm-A"), { firmId: "firm-A" });
  assert.ok(calls[0].eqCalls.some(([c, v]) => c === "firm_id" && v === "firm-A"));
});

test("A-39: case in firm A, caller not active in A → the owner's own row (null), never another firm", async () => {
  const { supabase } = makeStub({
    serviceRequests: { data: null, error: null },
    firmMembers: (eq) => (eq.some(([c]) => c === "firm_id") ? { data: null, error: null } : { data: { firm_id: "firm-B" }, error: null }),
  });
  assert.deepEqual(await resolveCaseRowFirmId(supabase, "user-1", "firm-A"), { firmId: null });
});

test("A-39: a personal case never inherits an unrelated membership", async () => {
  const { supabase, calls } = makeStub({
    serviceRequests: { data: null, error: null },
    firmMembers: () => ({ data: { firm_id: "firm-B" }, error: null }),
  });
  assert.deepEqual(await resolveCaseRowFirmId(supabase, "user-1", null), { firmId: null });
  assert.equal(calls.length, 0);
});

// Owner v10 (19 Dec 2026), R30 Q17: the firm account has one space. Its tasks,
// contracts and maps on a platform client's case, which carries no firm, are the office's as before.
test("what hangs on a case with no firm: the firm account's is the office's, anybody else's carries none", async () => {
  const stub = (ownFirm: { data: unknown; error: unknown }) => makeStub({
    serviceRequests: { data: null, error: null },
    firmMembers: (eq) => ({ data: eq.some(([c, v]) => c === "firm_id" && v === "firm-A") ? { firm_id: "firm-A" } : null, error: null }),
    ownFirm,
  });
  const owner = stub({ data: { id: "firm-A" }, error: null });
  assert.deepEqual(await resolveCaseFileFirmId(owner.supabase, "user-1", null), { firmId: "firm-A" });
  const member = stub({ data: null, error: null });
  assert.deepEqual(await resolveCaseFileFirmId(member.supabase, "user-1", null), { firmId: null });
  assert.equal(member.calls.some((c) => c.table === "firm_members"), false, "a membership never files it");
  assert.deepEqual(await resolveCaseFileFirmId(member.supabase, "user-1", "firm-A"), { firmId: "firm-A" });
  assert.deepEqual(await resolveCaseFileFirmId(member.supabase, "user-1", "firm-B"), { firmId: null });
  const failed = stub({ data: null, error: { message: "boom", code: "500" } });
  assert.deepEqual(await resolveCaseFileFirmId(failed.supabase, "user-1", null), { error: FIRM_CHECK_FAILED_AR, status: 500 });
});

test("the task, contract, map and board routes use it, and the firm account may move an office row onto its own case", () => {
  const read = (p: string) => readFileSync(join(process.cwd(), "src/app/api/v1/lawyer", p), "utf8");
  assert.match(read("tasks/_assignees.ts"), /const firm = await resolveCaseFileFirmId\(supabase, userId, row\?\.firm_id \?\? null\);/);
  assert.match(read("tasks/_assignees.ts"), /isPrivate: !!row && !firm\.firmId && !row\.firm_id && row\.requester_user_id === userId/);
  assert.match(read("contracts/route.ts"), /const rowFirm = await resolveCaseFileFirmId\(supabase, user\.id, caseLink\.firmId\);/);
  for (const p of ["case-graph/[caseId]/route.ts", "case-graph/[caseId]/boards/route.ts"]) {
    assert.match(read(p), /const rowFirm = await resolveCaseFileFirmId\(supabase, user\.id, /, p);
  }
  // a contract is asked both ways: the office's onto a private case, and a private one onto the office's
  assert.match(read("contracts/[id]/route.ts"), /if \(\(current\.firm_id \?\? null\) !== caseLink\.firmId\) \{\s*const own = await readOwnFirmId\(supabase, user\.id\);\s*if \("error" in own\) return NextResponse\.json\(\{ error: own\.error \}, \{ status: own\.status \}\);\s*if \(own\.firmId !== \(current\.firm_id \?\? caseLink\.firmId\)\) \{/);
  for (const [p, link] of [["hearings/[id]/route.ts", "linked"]]) {
    assert.match(read(p), new RegExp(`if \\(current\\.firm_id && !${link}\\.firmId\\) \\{\\s*const own = await readOwnFirmId\\(supabase, user\\.id\\);\\s*if \\("error" in own\\) return NextResponse\\.json\\(\\{ error: own\\.error \\}, \\{ status: own\\.status \\}\\);\\s*if \\(own\\.firmId !== current\\.firm_id\\) `), p);
  }
});

test("A-39: a failed membership read refuses the write (500), no firm guessed", async () => {
  const { supabase } = makeStub({
    serviceRequests: { data: null, error: null },
    firmMembers: () => ({ data: null, error: { message: "boom", code: "500" } }),
  });
  assert.deepEqual(await resolveCaseRowFirmId(supabase, "user-1", "firm-A"), { error: FIRM_CHECK_FAILED_AR, status: 500 });
});

test("A-33 / A-39: the stage and deadline writes use the case's firm and say a failed read", () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
  const stages = read("src/app/api/v1/lawyer/case-stages/[caseId]/route.ts");
  const deadlines = read("src/app/api/v1/lawyer/deadlines/route.ts");
  const deadlinePatch = read("src/app/api/v1/lawyer/deadlines/[id]/route.ts");
  for (const src of [stages, deadlines]) {
    assert.ok(!/from\("firm_members"\)[\s\S]{0,120}\.limit\(1\)/.test(src), "no first-membership pick in the route");
    assert.match(src, /resolveCaseRowFirmId\(supabase, user\.id, /);
  }
  assert.equal((stages.match(/resolveCaseRowFirmId\(/g) ?? []).length, 2, "POST and PATCH");
  assert.match(stages, /if \(caseError\) \{[\s\S]{0,400}status: 500/);
  assert.match(deadlines, /if \(caseError\) \{[\s\S]{0,400}status: 500/);
  assert.match(deadlinePatch, /if \(fetchError\) \{[\s\S]{0,300}status: 500/);
  for (const p of ["src/app/api/v1/cases/[id]/notes/route.ts", "src/app/api/v1/cases/[id]/notes/[noteId]/route.ts"]) {
    assert.match(read(p), /\{ status: resolved\.status \?\? 400 \}/, p);
  }
});
