/**
 * toolStatus.test.ts — the answer behind GET /api/v1/ai/tool-status: one boolean,
 * read the way POST /api/v1/ai/runs reads the same caller, and closed on any doubt.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/toolStatus.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fakeDb, type FakeQuery } from "../payments/fakeDb.test-helper.ts";
import { toolStatusWith } from "./toolStatus.ts";
import { AI_TOOLS, type AiToolMode } from "./tools.ts";

const BLOCKED = AI_TOOLS["brief-check"]; // lawyer, firm (owner ٤١٧, 8 Nov); consultantBlocked
const OPEN = AI_TOOLS["case-brief"]; // lawyer, firm (owner ٤١٧, 8 Nov)

function clients(opts: {
  userType?: unknown;
  practiceKind?: unknown;
  mode?: AiToolMode;
  profileError?: boolean;
  settingError?: boolean;
  throws?: boolean;
  tool?: string;
}) {
  const rls = fakeDb((q: FakeQuery) => {
    if (opts.throws) throw new Error("down");
    if (q.table === "profiles") return opts.profileError ? { error: { code: "XX", message: "no" } } : { data: { user_type: opts.userType } };
    if (q.table === "lawyer_profiles") return { data: { practice_kind: opts.practiceKind ?? "advocate" } };
    return {};
  });
  const admin = fakeDb((q: FakeQuery) => {
    if (q.table === "platform_settings") {
      return opts.settingError ? { error: { code: "XX", message: "no" } } : { data: { value: { [opts.tool ?? OPEN.id]: { mode: opts.mode ?? "live" } } } };
    }
    return {};
  });
  return { rls, admin };
}

async function ask(spec: typeof OPEN, opts: Parameters<typeof clients>[0]) {
  const { rls, admin } = clients({ ...opts, tool: spec.id });
  const answer = await toolStatusWith(rls.client as never, admin.client as never, "u-1", spec);
  return { answer, settingReads: admin.log.filter((q) => q.table === "platform_settings").length };
}

test("usable or not, for each kind of caller", async () => {
  assert.deepEqual((await ask(OPEN, { userType: "lawyer", mode: "live" })).answer, { usable: true });
  assert.deepEqual((await ask(OPEN, { userType: "firm", mode: "live" })).answer, { usable: true });
  assert.deepEqual((await ask(OPEN, { userType: "lawyer", mode: "staff" })).answer, { usable: false, reason: "tool_off" });
  assert.deepEqual((await ask(OPEN, { userType: "lawyer", mode: "off" })).answer, { usable: false, reason: "tool_off" });
  assert.deepEqual((await ask(OPEN, { userType: "admin", mode: "staff" })).answer, { usable: true });
  // Owner ١٥٦ (أ): the admin runs a switched-off tool too (exempt, logged).
  assert.deepEqual((await ask(OPEN, { userType: "admin", mode: "off" })).answer, { usable: true });
  assert.deepEqual((await ask(BLOCKED, { userType: "lawyer", practiceKind: "consultant", mode: "live" })).answer, { usable: false, reason: "consultant_blocked" });
  assert.deepEqual((await ask(BLOCKED, { userType: "lawyer", practiceKind: "advocate", mode: "live" })).answer, { usable: true });
});

test("a legacy stored review answers as the run path treats it: staff", async () => {
  assert.deepEqual((await ask(OPEN, { userType: "lawyer", mode: "review" })).answer, { usable: false, reason: "tool_off" });
  assert.deepEqual((await ask(OPEN, { userType: "admin", mode: "review" })).answer, { usable: true });
});

test("a role that cannot use the tool learns nothing: the same answer in every mode, and the setting is never read", async () => {
  for (const mode of ["off", "staff", "live"] as const) {
    // Owner ٤١٧ (8 Nov): an individual is outside the case brief again.
    const { answer, settingReads } = await ask(OPEN, { userType: "individual", mode });
    // owner 2026-12-08 note 1: it says "role" — the same word in every mode, so the mode still leaks nothing
    assert.deepEqual(answer, { usable: false, reason: "role" }, mode);
    assert.equal(settingReads, 0, mode);
  }
  const blocked = await ask(BLOCKED, { userType: "lawyer", practiceKind: "consultant", mode: "live" });
  assert.equal(blocked.settingReads, 0);
});

test("the answer is the boolean and, on a refusal, its reason: no mode, no limit, no price", async () => {
  for (const opts of [{ userType: "lawyer", mode: "live" }, { userType: "admin", mode: "staff" }] as const) {
    assert.deepEqual(Object.keys((await ask(OPEN, opts)).answer), ["usable"]);
  }
  // owner 2026-12-08 note 1: a refusal carries one reason word, nothing else
  assert.deepEqual(Object.keys((await ask(OPEN, { userType: "individual", mode: "live" })).answer), ["usable", "reason"]);
});

test("closed on any doubt: no profile, a failed read, a throw", async () => {
  assert.deepEqual((await ask(OPEN, { userType: undefined })).answer, { usable: false, reason: "role" });
  assert.deepEqual((await ask(OPEN, { userType: "lawyer", profileError: true })).answer, { usable: false, reason: "unavailable" });
  // A failed settings read leaves the registry default, "off" for this tool.
  assert.equal(OPEN.defaultMode, "off");
  assert.deepEqual((await ask(OPEN, { userType: "lawyer", settingError: true })).answer, { usable: false, reason: "tool_off" });
  assert.deepEqual((await ask(OPEN, { userType: "lawyer", throws: true })).answer, { usable: false, reason: "unavailable" });
});

test("the route: signed in, per caller, no-store, and it answers nothing but the helper's boolean", () => {
  const route = readFileSync(join(process.cwd(), "src/app/api/v1/ai/tool-status/route.ts"), "utf8")
    .replace(/\r\n/g, "\n")
    .replace(/\/\*\*[\s\S]*?\*\//g, ""); // the header comment explains prices; the code names none
  assert.match(route, /requireApiUser\(supabase,/);
  assert.ok(route.indexOf("requireApiUser(") < route.indexOf("getAiTool("), "the sign-in check comes first, so a guest cannot probe tool ids");
  assert.match(route, /if \(auth instanceof NextResponse\) return auth;/);
  assert.match(route, /"Cache-Control": "private, no-store"/);
  assert.match(route, /status: 400/);
  assert.match(route, /toolStatusWith\(supabase, admin, auth\.user\.id, spec, \{ licence, officeLocked \}\)/);
  // Owner س٢١٤ (l16): the licence check is the run path's own rule.
  assert.match(route, /verifiedProviderDecision\(await readVerifiedProviderFacts\(admin, userId, userType\)\)/);
  assert.doesNotMatch(route, /export async function (POST|PUT|PATCH|DELETE)/);
  assert.doesNotMatch(route, /\b(price|dailyLimit|daily_limit|defaultMode|\.mode)\b/);
});

// ── owner س٢١٤ (batch l16): the licence before a professional tool ─────────────

test("س٢١٤: an unverified lawyer is told why (reason licence + link); a firm gets no link; a verified one and the admin pass", async () => {
  const refuse = async () => ({ ok: false as const, status: 403 as const, error: "x", code: "provider_not_verified" });
  const pass = async () => ({ ok: true as const });
  const seen: string[] = [];
  const DRAFTING = AI_TOOLS["legal-drafter"]; // licenceRequired
  const run = async (userType: string, licence: typeof refuse | typeof pass, spec = DRAFTING) => {
    const { rls, admin } = clients({ userType, mode: "live", tool: spec.id });
    return toolStatusWith(rls.client as never, admin.client as never, "u-1", spec, {
      licence: async (id, type) => (seen.push(`${id}:${type}`), licence()),
    });
  };
  assert.deepEqual(await run("lawyer", refuse), { usable: false, reason: "licence", verifyHref: "/register/provider/verify" });
  assert.deepEqual(await run("firm", refuse), { usable: false, reason: "licence", verifyHref: null });
  assert.deepEqual(await run("lawyer", pass), { usable: true });
  seen.length = 0;
  assert.deepEqual(await run("admin", refuse), { usable: true });
  assert.equal(seen.length, 0, "an admin is never asked");
  // An analysis tool (the case brief) is never gated.
  assert.deepEqual(await run("lawyer", refuse, OPEN), { usable: true });
  // Owner package v3 (memo review, fix pass H2): the memo review waits for the licence too.
  assert.deepEqual(await run("lawyer", refuse, BLOCKED), { usable: false, reason: "licence", verifyHref: "/register/provider/verify" });
  assert.deepEqual(await run("firm", refuse, BLOCKED), { usable: false, reason: "licence", verifyHref: null });
  assert.deepEqual(await run("firm", pass, BLOCKED), { usable: true });
  // A tool open to individuals too (the library assistant) is never gated.
  const lib = AI_TOOLS["library-assistant"];
  const { rls, admin } = clients({ userType: "lawyer", mode: "live", tool: lib.id });
  let asked = 0;
  await toolStatusWith(rls.client as never, admin.client as never, "u-1", lib, { licence: async () => (asked++, refuse()) });
  assert.equal(asked, 0);
});

test("س٢١٤: a failed licence read (503) or a throw answers not-usable, reason unavailable (never licence)", async () => {
  const DRAFTING = AI_TOOLS["legal-drafter"];
  const { rls, admin } = clients({ userType: "lawyer", mode: "live", tool: DRAFTING.id });
  assert.deepEqual(
    await toolStatusWith(rls.client as never, admin.client as never, "u-1", DRAFTING, { licence: async () => ({ ok: false, status: 503, error: "x" }) }),
    { usable: false, reason: "unavailable" },
  );
  assert.deepEqual(
    await toolStatusWith(rls.client as never, admin.client as never, "u-1", DRAFTING, { licence: async () => { throw new Error("down"); } }),
    { usable: false, reason: "unavailable" },
  );
});

test("marketing role unlock: a marketing admin is no admin here — role-refused, never the staff or switched-off tool", async () => {
  const ask2 = async (spec: typeof OPEN, mode: AiToolMode, role: string | null) => {
    const rls = fakeDb((q: FakeQuery) => (q.table === "profiles" ? { data: { user_type: "admin" } } : {}));
    const admin = fakeDb((q: FakeQuery) => {
      if (q.table === "platform_settings") return { data: { value: { [spec.id]: { mode } } } };
      if (q.table === "platform_staff") return { data: role ? { staff_role: role } : null };
      return {};
    });
    return toolStatusWith(rls.client as never, admin.client as never, "u-1", spec);
  };
  assert.deepEqual(await ask2(OPEN, "live", "marketing"), { usable: false, reason: "role" }, "a lawyer tool: refused by role like any account with no type");
  assert.deepEqual(await ask2(OPEN, "staff", "marketing"), { usable: false, reason: "role" });
  for (const role of ["super_admin", "operations", "auditor", "partner_ops", null]) {
    assert.deepEqual(await ask2(OPEN, "staff", role), { usable: true }, `${role ?? "no row"} keeps today's staff access`);
  }
});

// ── owner 2026-12-08 note 1: a refusal says why, so /laws stops saying «قريباً» for everything ──

test("owner 2026-12-08 note 1: the library assistant, live, for every library role: usable; switched off: tool_off", async () => {
  const lib = AI_TOOLS["library-assistant"];
  for (const userType of ["individual", "lawyer", "firm", "corporate"]) {
    assert.deepEqual((await ask(lib, { userType, mode: "live" })).answer, { usable: true }, userType);
    assert.deepEqual((await ask(lib, { userType, mode: "off" })).answer, { usable: false, reason: "tool_off" }, userType);
  }
  // an account type the library tool is not for (a marketing admin reads as '')
  assert.deepEqual((await ask(lib, { userType: "", mode: "live" })).answer, { usable: false, reason: "role" });
});

test("owner 2026-12-08 note 1: the sayegh-v2 super_admin rule refuses as tool_off", async () => {
  const src = readFileSync(join(process.cwd(), "src/lib/ai/toolStatus.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.match(src, /sayeghV2StaffRefusedWith\([^)]*\)\) return \{ usable: false, reason: "tool_off" \}/);
});

// ── 2026-12-13 (user decision, reversing owner ق٢٦-٥ for AI): the free office ─

test("2026-12-13: a free office is told why (office_plan + the prices link); a paid one, a lawyer, the admin and the advisor tools pass", async () => {
  const run = async (userType: string, gate: "locked" | "allow" | "unavailable", spec = OPEN) => {
    const { rls, admin } = clients({ userType, mode: "live", tool: spec.id });
    return toolStatusWith(rls.client as never, admin.client as never, "u-1", spec, { officeLocked: async () => gate });
  };
  assert.deepEqual(await run("firm", "locked"), { usable: false, reason: "office_plan", linkHref: "/pricing" });
  assert.deepEqual(await run("firm", "allow"), { usable: true });
  assert.deepEqual(await run("firm", "unavailable"), { usable: false, reason: "unavailable" });
  assert.deepEqual(await run("lawyer", "locked"), { usable: true });
  assert.deepEqual(await run("admin", "locked"), { usable: true });
  assert.deepEqual(await run("firm", "locked", AI_TOOLS["quick-answer"]), { usable: true });
  const { rls, admin } = clients({ userType: "firm", mode: "live", tool: OPEN.id });
  assert.deepEqual(
    await toolStatusWith(rls.client as never, admin.client as never, "u-1", OPEN, { officeLocked: async () => { throw new Error("down"); } }),
    { usable: false, reason: "unavailable" },
  );
});
