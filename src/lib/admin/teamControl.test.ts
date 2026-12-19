import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PLACEHOLDER_NAME_AR, members, parseControl, readNewMember } from "./teamControl.ts";

const root = join(import.meta.dirname, "..", "..", "..");
const text = (...parts: string[]) => readFileSync(join(root, ...parts), "utf8").replace(/\r\n/g, "\n");
const input = {
  reason: "تمت المراجعة مع صاحب الحساب",
  confirmed: true,
  op: "member",
  member: "rami",
  address: "rami@nezamy.sa",
  tasks: ["tickets"],
  version: null,
  enabled: true,
};
test("team controls accept only the confirmed identity and allowed tasks", () => {
  assert.ok(parseControl(input));
  for (const changes of [
    { member: "constructor" },
    { address: "other@nezamy.sa" },
    { enabled: "true" },
    { tasks: ["payments.refund"] },
    { tasks: ["resolve"] },
    { tasks: ["staff.manage"] },
    { tasks: ["__proto__"] },
    { reason: "  " },
    { confirmed: false },
    { version: "x" },
    { member: "ashraf", address: "ashraf@nezamy.sa", enabled: false },
  ])
    assert.equal(parseControl({ ...input, ...changes }), null);
});
test("override requires explicit action, evidence and reason; extra fields are discarded", () => {
  for (const op of ["phone", "restore_phone", "plan", "arrears", "license", "email"]) {
    const b = { ...input, op, value: "sample", role: "super_admin" };
    assert.deepEqual(parseControl(b)?.payload, { op, value: "sample" });
    assert.equal(parseControl({ ...b, confirmed: false }), null);
    assert.equal(parseControl({ ...b, reason: "قصير" }), null);
  }
  assert.equal(parseControl({ ...input, op: "constructor", value: "x" }), null);
});
test("every team member has exactly one official mailbox", () => {
  for (const member of ["ashraf", "rami", "fawzan", "bassam", "majed"]) {
    assert.ok(parseControl({ ...input, member, address: member + "@nezamy.sa" }));
    assert.equal(parseControl({ ...input, member, address: "other@nezamy.sa" }), null);
  }
});
test("prepare only a new official identity after checking mailbox ownership", () => {
  const b = { ...input, op: "prepare", mailboxVerified: true, password: "synthetic test input" };
  assert.equal(readNewMember(b)?.address, input.address);
  for (const changes of [
    { member: "majed" },
    { password: "short" },
    { mailboxVerified: false },
    { address: "rami@example.org" },
    { reason: "" },
    { member: "__proto__" },
  ])
    assert.equal(readNewMember({ ...b, ...changes }), null);
});

// ── release 32 (owner v10, 19 Dec 2026): a team account carries its member's name ──

test("a new team account is created and stored under the member's real name", () => {
  const route = text("src", "app", "api", "v1", "admin", "team-controls", "route.ts");
  const prepare = route.slice(route.indexOf('if (body?.op === "prepare")'), route.indexOf("const parsed = parseControl(body);"));
  // full_name is what handle_new_user() reads; display_name alone left «مستخدم جديد» on the profile
  assert.match(prepare, /user_metadata: \{ full_name: members\[account\.member\], display_name: members\[account\.member\], user_type \}/);
  assert.match(prepare, /\.from\("profiles"\)\s*\.update\(\{ display_name: members\[account\.member\] \}\)\s*\.eq\("id", data\.user\.id\)/);
});

test("the data fix names exactly the five members, and only a placeholder of an enabled one", () => {
  const sql = text("supabase", "migrations", "20270121_40_team_member_names.sql").replace(/^\s*--.*$/gm, "");
  const pairs = [...sql.matchAll(/\('([a-z]+)', '([^']+)'\)/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(Object.fromEntries(pairs), { ...members });
  assert.equal(pairs.length, Object.keys(members).length);
  assert.equal([...sql.matchAll(/update\s+public\./g)].length, 1, "one table, one update");
  assert.match(sql, /update\s+public\.profiles/);
  assert.match(sql, /tc\.enabled/);
  assert.ok(sql.includes(`p.display_name = '${PLACEHOLDER_NAME_AR}'`), "a typed name is kept");
});
