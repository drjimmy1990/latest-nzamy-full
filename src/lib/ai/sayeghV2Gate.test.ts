/**
 * sayeghV2Gate.test.ts — batch l23 «sayegh» (owner file 1 Dec 2026, §٦ س١٢):
 * «تفعيل واجهة الصائغ القانوني v2 … لحساب المالك super_admin فقط (staff_only) …
 * دون فتحها للجمهور/المحامين».
 *
 *   G1  the run path (startRunWith): while sayegh-v2 is not «live», among the
 *       staff ONLY the super_admin runs it — operations, auditor, partner_ops,
 *       an admin with no platform_staff row and an unreadable role are refused
 *       423 tool_off before any money function or n8n call; once «live» it is a
 *       tool like the others (every admin, exempt). Matrix: 5 roles × 3 modes.
 *   G2  the lawyers' side is not in this build: sayegh_v2_enabled ON with the
 *       owner's texts loaded and a credit asked still answers a lawyer 423 —
 *       SAYEGH_V2_LAWYER_PATH_BUILT false, and FREE_MEMO_AUTO_PATH_BUILT false
 *       with it (the two move together).
 *   G3  tool-status (the screen) and the /ext quote give the same answer.
 *   G4  the other tools are untouched: an operations admin still runs
 *       legal-drafter in staff mode (owner ١٥٦).
 *
 * NEGATIVE CONTROLS (each run once by hand, seen red, restored):
 *   NC1 runCore.ts without the `sayeghV2StaffRefusedWith` block → G1 fails
 *       («operations / staff: 202»).
 *   NC2 sayeghV2NeedsSuperAdmin returning false for mode "off" (`mode !== "live"`
 *       → `mode === "staff"`) → G1 fails on the «off» column.
 *   NC3 SAYEGH_V2_LAWYER_PATH_BUILT = true → G2 fails (the lawyer's credit run is 202).
 *   NC4 toolStatus.ts without its sayegh line → G3 fails («usable: true» for operations).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/sayeghV2Gate.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fakeDb, type FakeQuery } from "../payments/fakeDb.test-helper.ts";
import { startRunWith, type RunActor, type StartRunDeps } from "./runCore.ts";
import { toolStatusWith } from "./toolStatus.ts";
import { toolAccessFor } from "./aiToolsConfig.ts";
import { AI_TOOLS, LIB_QUERIES_PATH } from "./tools.ts";
import type { Retrieved } from "./retrieval.ts";
import {
  SAYEGH_V2_LAWYER_PATH_BUILT,
  readStaffRoleSafe,
  sayeghV2NeedsSuperAdmin,
  sayeghV2StaffRefusedWith,
} from "./sayeghV2Platform.ts";
import { FREE_MEMO_AUTO_PATH_BUILT } from "../membership/freeMemo.ts";

const SRC = join(import.meta.dirname, "..", "..");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");

const RUN = "11111111-2222-4333-8444-555555555555";
const ADMIN: RunActor = { userId: "u-admin", userType: "admin", practiceKind: "advocate", displayName: null };
const LAWYER: RunActor = { userId: "u-lawyer", userType: "lawyer", practiceKind: "advocate", displayName: null };
const FACTS = "وقائع القضية كما رواها المحامي بالتفصيل ".repeat(4);
const INPUT = { kind: "appeal", client_role: "plaintiff", facts: FACTS };
const READY = ["draft", "extraction", "adversary", "refine", "najiz"].map((stage) => ({ stage, version: 1, body: `نص المالك لمرحلة ${stage}`, model: null }));
const FOUND: Retrieved = {
  sources: [{ sid: "S1", kind: "article", title: "نظام المرافعات — الأولى", text: "…" }],
  map: { S1: { kind: "article", id: "mur__art-1", title: "نظام المرافعات — الأولى", url: "/laws/mur#mur__art-1" } },
};

type Role = "super_admin" | "operations" | "auditor" | "partner_ops" | "no_row" | "error";

interface DbOpts {
  mode?: "staff" | "off" | "live";
  tool?: string;
  role?: Role;
  flag?: boolean;
}

const keyOf = (q: FakeQuery) => q.filters.find(([k, c]) => k === "eq" && c === "key")?.[2];

function db(o: DbOpts = {}) {
  return fakeDb((q) => {
    if (q.table === "platform_settings") {
      const key = keyOf(q);
      if (key === "ai_tools") return { data: o.mode ? { value: { [o.tool ?? "sayegh-v2"]: { mode: o.mode } } } : null };
      if (key === "sayegh_v2_enabled") return { data: o.flag === undefined ? null : { value: o.flag } };
      return { data: null };
    }
    if (q.table === "platform_staff") {
      if (o.role === "error") return { error: { code: "XX000", message: "down" } };
      if (o.role === "no_row" || o.role === undefined) return { data: null };
      return { data: { staff_role: o.role } };
    }
    if (q.table === "ai_prompts") return { data: READY };
    if (q.op === "rpc" && q.table === "ai_start_run") {
      return { data: [{ run_id: RUN, created: true, status: "running", charged: false, charged_points: 0 }] };
    }
    if (q.op === "rpc" && q.table === "ai_start_run_with_credit") {
      return { data: [{ run_id: RUN, created: true, status: "running", charged: false, charged_points: 0, credit_used: true }] };
    }
    if (q.table === "ai_runs" && q.op === "update") return { data: [{ id: RUN }] };
    return {};
  });
}

function deps(calls: unknown[] = []): StartRunDeps {
  return {
    callbackUrl: "https://app.test/api/v1/ai/callback",
    n8n: async (call) => {
      calls.push(call);
      return call.path === LIB_QUERIES_PATH
        ? { kind: "result", result: { run_id: RUN, status: "succeeded", output: { queries: ["اختصاص محكمة الاستئناف"] } } }
        : { kind: "accepted" };
    },
    libraryAccess: async () => null,
    retrieve: async () => FOUND,
    resolveFiles: async () => ({ ok: true, files: [], pages: 0 }) as never,
  };
}

const rpcs = (log: FakeQuery[]) => log.filter((q) => q.op === "rpc").map((q) => q.table);
const body = (over: Record<string, unknown> = {}) => ({ tool: "sayegh-v2", input: INPUT, idempotencyKey: "key-l23-gate", ...over });

// ── G1 ──────────────────────────────────────────────────────────────────────

test("G1: sayegh-v2 while not live — the super_admin alone among the staff runs it (5 roles × staff / off / live)", async () => {
  const roles: Role[] = ["super_admin", "operations", "auditor", "partner_ops", "no_row", "error"];
  for (const mode of ["staff", "off", "live"] as const) {
    for (const role of roles) {
      const { client, log } = db({ mode, role });
      const calls: unknown[] = [];
      const r = await startRunWith(client as never, deps(calls), ADMIN, body());
      const allowed = role === "super_admin" || mode === "live";
      const name = `${role} / ${mode}`;
      if (allowed) {
        assert.equal(r.status, 202, `${name}: ${r.status}`);
        assert.deepEqual(rpcs(log), ["ai_start_run"], `${name}: started exempt`);
        assert.equal((log.find((q) => q.op === "rpc")!.payload as Record<string, unknown>).p_exempt, true, name);
      } else {
        assert.equal(r.status, 423, `${name}: ${r.status}`);
        assert.equal(r.body.code, "tool_off", name);
        assert.deepEqual(rpcs(log), [], `${name}: nothing started or charged`);
        assert.equal(calls.length, 0, `${name}: n8n never called`);
      }
    }
  }
  // The default mode (no ai_tools row) is the registry's «staff».
  const def = db({ role: "operations" });
  assert.equal((await startRunWith(def.client as never, deps(), ADMIN, body())).status, 423);
  const owner = db({ role: "super_admin" });
  assert.equal((await startRunWith(owner.client as never, deps(), ADMIN, body())).status, 202);
});

test("G1: the role is read only for an admin on sayegh-v2 — a lawyer's run and another tool never ask platform_staff", async () => {
  const lawyer = db({ mode: "live", role: "super_admin" });
  await startRunWith(lawyer.client as never, deps(), LAWYER, body());
  assert.equal(lawyer.log.filter((q) => q.table === "platform_staff").length, 0);
  assert.equal(sayeghV2NeedsSuperAdmin("legal-drafter", "staff", true), false);
  assert.equal(sayeghV2NeedsSuperAdmin("sayegh-v2", "staff", false), false, "a non-admin is toolAvailability's");
  assert.equal(sayeghV2NeedsSuperAdmin("sayegh-v2", "review", true), true, "a stored review is not live");
  assert.equal(sayeghV2NeedsSuperAdmin("sayegh-v2", "live", true), false);
});

test("G1: readStaffRoleSafe — a row, no row, an error and a throw (fail closed)", async () => {
  assert.equal(await readStaffRoleSafe(db({ role: "super_admin" }).client as never, "u"), "super_admin");
  assert.equal(await readStaffRoleSafe(db({ role: "no_row" }).client as never, "u"), null);
  assert.equal(await readStaffRoleSafe(db({ role: "error" }).client as never, "u"), null);
  const throwing = fakeDb(() => {
    throw new Error("down");
  });
  assert.equal(await readStaffRoleSafe(throwing.client as never, "u"), null);
  assert.equal(await sayeghV2StaffRefusedWith(throwing.client as never, "sayegh-v2", "staff", true, "u"), true);
});

// ── G2 ──────────────────────────────────────────────────────────────────────

test("G2: the lawyers' side is not in this build — the flag ON + texts loaded + a credit asked still answers a lawyer 423, uncharged", async () => {
  assert.equal(SAYEGH_V2_LAWYER_PATH_BUILT, false);
  assert.equal(FREE_MEMO_AUTO_PATH_BUILT, false, "the free memo's automatic path and the lawyers' v2 path move together");
  for (const flag of [true, false]) {
    for (const useCredit of [true, false]) {
      const { client, log } = db({ flag });
      const calls: unknown[] = [];
      const r = await startRunWith(client as never, deps(calls), LAWYER, body(useCredit ? { useCredit: true } : {}));
      assert.equal(r.status, 423, `flag ${flag}, credit ${useCredit}`);
      assert.deepEqual(rpcs(log), [], "no credit spent, no points charged");
      assert.equal(calls.length, 0);
    }
  }
  // RED CONTROL: the owner's public opening (ai_tools mode «live») is what lets a lawyer in — charged points.
  const open = db({ mode: "live" });
  const r = await startRunWith(open.client as never, deps(), LAWYER, body());
  assert.equal(r.status, 202);
  assert.deepEqual(rpcs(open.log), ["ai_start_run"]);
});

test("G2: runCore keeps the constant in front of staffCreditRun", () => {
  const core = read("lib/ai/runCore.ts");
  assert.match(core, /const staffCreditRun =\s*SAYEGH_V2_LAWYER_PATH_BUILT &&\s*spec\.id === SAYEGH_V2_TOOL/);
  assert.match(core, /if \(await sayeghV2StaffRefusedWith\(admin, spec\.id, runtime\.mode, isAdmin, actor\.userId\)\) \{\s*return \{ status: 423/);
});

// ── G3 ──────────────────────────────────────────────────────────────────────

function statusClients(userType: string, role: Role, mode: "staff" | "off" | "live", tool = "sayegh-v2") {
  const rls = fakeDb((q: FakeQuery) => {
    if (q.table === "profiles") return { data: { user_type: userType } };
    if (q.table === "lawyer_profiles") return { data: { practice_kind: "advocate" } };
    return {};
  });
  const admin = db({ mode, role, tool });
  return { rls: rls.client, admin: admin.client };
}

test("G3: tool-status says what the run path does — super_admin usable, the other staff not, until live", async () => {
  const spec = AI_TOOLS["sayegh-v2"];
  for (const mode of ["staff", "off", "live"] as const) {
    for (const role of ["super_admin", "operations", "auditor", "partner_ops", "no_row", "error"] as Role[]) {
      const { rls, admin } = statusClients("admin", role, mode);
      const answer = await toolStatusWith(rls as never, admin as never, "u-admin", spec);
      // marketing role unlock: an admin whose role cannot be read is no staff on the run path
      // (staffAwareUserTypeOf → '', refused by the tool's role list), so not even «live» opens it.
      const usable = role === "super_admin" || (mode === "live" && role !== "error");
      // owner 2026-12-08 note 1: a refusal carries its reason — the unread role is no type ("role"),
      // the other staff meet the switched-off / super_admin-only tool ("tool_off")
      assert.deepEqual(answer, usable ? { usable } : { usable, reason: role === "error" ? "role" : "tool_off" }, `${role} / ${mode}`);
    }
  }
  // a lawyer: staff → not usable; live → usable (the licence check is not asked here)
  for (const [mode, usable] of [["staff", false], ["live", true]] as const) {
    const { rls, admin } = statusClients("lawyer", "no_row", mode);
    assert.deepEqual(await toolStatusWith(rls as never, admin as never, "u-lawyer", spec), usable ? { usable } : { usable, reason: "tool_off" }, `lawyer / ${mode}`);
  }
});

test("G3: the pure toolAccessFor (R5) knows the same rule", () => {
  const spec = AI_TOOLS["sayegh-v2"];
  assert.equal(toolAccessFor(spec, { userType: "admin", practiceKind: null, staffRole: "super_admin" }, { mode: "staff" }), "ok");
  assert.equal(toolAccessFor(spec, { userType: "admin", practiceKind: null, staffRole: "operations" }, { mode: "off" }), "tool_off");
  assert.equal(toolAccessFor(spec, { userType: "admin", practiceKind: null }, { mode: "staff" }), "tool_off", "an unknown role is refused");
  assert.equal(toolAccessFor(spec, { userType: "admin", practiceKind: null }, { mode: "live" }), "ok");
  assert.equal(toolAccessFor(AI_TOOLS["legal-drafter"], { userType: "admin", practiceKind: null }, { mode: "staff" }), "ok", "other tools unchanged");
});

test("G3: the /ext quote asks the same helper before any price", () => {
  const quote = read("app/api/v1/ext/ai/runs/quote/route.ts");
  const gate = quote.indexOf("sayeghV2StaffRefusedWith(admin, spec.id, runtimeCfg.mode, isAdmin, caller.userId)");
  assert.ok(gate > 0, "the quote checks the super_admin rule");
  assert.ok(gate < quote.indexOf("const price = isAdmin ? 0"), "before the price is computed");
});

// ── G4 ──────────────────────────────────────────────────────────────────────

test("G4: other tools are untouched — an operations admin still runs legal-drafter in staff mode (owner ١٥٦)", async () => {
  const { client, log } = db({ mode: "staff", role: "operations", tool: "legal-drafter" });
  const r = await startRunWith(client as never, deps(), ADMIN, {
    tool: "legal-drafter",
    input: { phase: "analysis", kind: "appeal", client_role: "plaintiff", facts: FACTS },
    idempotencyKey: "key-l23-ld",
  });
  assert.notEqual(r.status, 423, `legal-drafter answered ${r.status}`);
  assert.equal(log.filter((q) => q.table === "platform_staff").length, 0, "no role read for another tool");
});

// ── G5 (l26, owner 4 Dec 2026): the super_admin tries the studio from /ai/draft ─
// No flag: the screen asks tool-status (useToolUsable), whose answer is the run
// path's own super_admin rule (G3). sayegh_v2_enabled stays the lawyers' switch.

test("G5: /ai/draft renders SayeghV2Studio only when useToolUsable(\"sayegh-v2\") is usable", () => {
  const page = read("app/ai/draft/page.tsx");
  assert.match(page, /const v2Usable = useToolUsable\("sayegh-v2"\);/);
  assert.match(page, /const v2Shown = sayeghV2StudioShown\(\{ usable: v2Usable, /);
  // the one mount sits inside the v2Shown branch, for a pleading kind outside the consultant block
  assert.equal((page.match(/<SayeghV2Studio\b/g) ?? []).length, 1);
  const branch = page.indexOf("{v2Shown && kind && !consultantBlocked && !freeMemoActive && (");
  assert.ok(branch > 0, "the v2 branch");
  const mount = page.indexOf("<SayeghV2Studio");
  assert.ok(mount > branch && mount - branch < 400, "the studio is mounted inside that branch");
  // hooks above the chooser's early return
  const early = page.indexOf('if (preMode === "pre") {');
  assert.ok(page.indexOf('useToolUsable("sayegh-v2")') < early, "useToolUsable before the early return");
  // no flag read on the screen, the lawyers' path still not built
  const pageCode = page.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  assert.ok(!/sayegh_v2_enabled|readSayeghV2Enabled|SAYEGH_V2_FLAG_KEY/.test(pageCode), "no flag read on the screen (comments aside)");
  assert.equal(SAYEGH_V2_LAWYER_PATH_BUILT, false);
  // a 402 (when the tool is opened to lawyers) brings the wizard back for this tool too
  assert.match(page, /useToolDraft\("sayegh-v2", restoreWizard\);/);
  assert.match(page, /useToolDraft\("legal-drafter", restoreWizard\);/);
});

test("G5: the admin sayegh page is the stage texts only — no test memo, the new title", () => {
  const admin = read("app/dashboard/admin/sayegh/page.tsx");
  assert.ok(!admin.includes("TestMemo"), "TestMemo removed");
  assert.ok(!/useAiRun|\.start\(|useOrderAttachments/.test(admin), "nothing runs from this page");
  assert.match(admin, /<h1[^>]*>الصائغ القانوني v2: نصوص المراحل<\/h1>/);
  assert.match(read("constants/adminNavItems.ts"), /href: "\/dashboard\/admin\/sayegh", label: "الصائغ القانوني v2: نصوص المراحل"/);
  assert.match(read("lib/auth/adminNavAccess.ts"), /«الصائغ القانوني v2: نصوص المراحل»/);
});
