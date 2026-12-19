import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { aiToolLicence, readInternalTeam } from "./aiToolLicence.ts";
import { UNVERIFIED_PROVIDER_CODE, verifiedProviderDecision } from "./verifiedProvider.ts";
import { readVerifiedProviderFacts } from "./verifiedProviderRead.ts";

const SRC = join(import.meta.dirname, "..", "..");

/** The tables behind the decision; `team` is the team_controls row's `enabled` (undefined: no row). */
function db(over: { lawyer?: string | null; team?: unknown; teamError?: boolean; lawyerError?: boolean } = {}) {
  const asked: string[] = [];
  const answer = (table: string) => {
    if (table === "lawyer_profiles") return over.lawyerError ? { data: null, error: { code: "57014" } } : { data: { verification_status: over.lawyer ?? "pending" }, error: null };
    if (table === "team_controls") return over.teamError ? { data: null, error: { code: "57014" } } : { data: over.team === undefined ? null : { enabled: over.team }, error: null };
    return { data: [], error: null };
  };
  const from = (table: string) => {
    asked.push(table);
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in"]) q[m] = () => q;
    q.maybeSingle = async () => answer(table);
    q.then = (ok: (v: unknown) => unknown) => Promise.resolve(answer(table)).then(ok);
    return q;
  };
  return { asked, svc: { from } as never };
}
const quiet = async <T>(run: () => Promise<T>): Promise<T> => {
  const error = console.error;
  console.error = () => {};
  try { return await run(); } finally { console.error = error; }
};

test("an enabled lawyer of the internal team may run the tools that need a licence", async () => {
  assert.deepEqual(await aiToolLicence(db({ team: true }).svc, "u", "lawyer"), { ok: true });
  assert.deepEqual(await aiToolLicence(db({ lawyer: "rejected", team: true }).svc, "u", "lawyer"), { ok: true });
});

test("everybody else is refused exactly as before", async () => {
  for (const [label, over, type] of [
    ["a lawyer outside the team", {}, "lawyer"],
    ["a member switched off in the card", { team: false }, "lawyer"],
    ["a value that is not true", { team: "true" }, "lawyer"],
    ["a suspended licence, team or not", { lawyer: "suspended", team: true }, "lawyer"],
    ["a firm account", { team: true }, "firm"],
    ["an individual", { team: true }, "individual"],
  ] as const) {
    const d = await aiToolLicence(db(over).svc, "u", type);
    assert.equal(d.ok, false, label);
    assert.equal(!d.ok && d.status, 403, label);
    assert.equal(!d.ok && d.code, UNVERIFIED_PROVIDER_CODE, label);
  }
});

test("a failed read never opens anything", async () => {
  await quiet(async () => {
    const team = await aiToolLicence(db({ teamError: true }).svc, "u", "lawyer");
    assert.equal(!team.ok && team.status, 403, "the team could not be read: the ordinary refusal");
    const licence = await aiToolLicence(db({ lawyerError: true, team: true }).svc, "u", "lawyer");
    assert.equal(!licence.ok && licence.status, 503, "the licence could not be read: unavailable, as before");
    assert.equal(await readInternalTeam(db({ teamError: true }).svc, "u"), false);
  });
});

test("a verified lawyer and an admin do not depend on the team at all", async () => {
  const verified = db({ lawyer: "verified", teamError: true });
  assert.deepEqual(await aiToolLicence(verified.svc, "u", "lawyer"), { ok: true });
  assert.equal(verified.asked.includes("team_controls"), false);
  assert.deepEqual(await aiToolLicence(db().svc, "u", "admin"), { ok: true });
});

test("the shared licence decision itself knows nothing of the team: contracts, fee statements and invoices stay closed", async () => {
  const member = db({ team: true });
  const facts = await readVerifiedProviderFacts(member.svc, "u", "lawyer");
  assert.equal(member.asked.includes("team_controls"), false);
  assert.equal(facts !== null && "internalTeam" in facts, false);
  const d = verifiedProviderDecision(facts);
  assert.equal(!d.ok && d.status, 403);
});

test("only the AI-tool doors (and the strip that words it) may ask about the internal team", () => {
  const users: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(name) && !/\.test\.ts$/.test(name) && /["'][^"']*\/aiToolLicence(?:\.ts)?["']/.test(readFileSync(p, "utf8"))) users.push(relative(SRC, p).replaceAll("\\", "/"));
    }
  };
  walk(SRC);
  assert.deepEqual(users.sort(), [
    "app/api/v1/ai/runs/route.ts",
    "app/api/v1/ai/tool-status/route.ts",
    "app/api/v1/ext/ai/runs/quote/route.ts",
    "app/api/v1/ext/ai/runs/route.ts",
    "app/api/v1/lawyer/signup-verification/status/route.ts",
  ]);
});

test("the fact is read, never written: no licence status, no verified_at, no market listing", () => {
  const code = readFileSync(join(SRC, "lib", "auth", "aiToolLicence.ts"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(code, /\.(update|insert|upsert|delete|rpc)\(/);
  assert.doesNotMatch(code, /verified_at|marketplace_visible/);
});
